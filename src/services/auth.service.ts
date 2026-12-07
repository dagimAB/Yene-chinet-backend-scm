import bcrypt from "bcrypt";
import crypto from "crypto";
import { OAuth2Client } from "google-auth-library";
import httpStatus from "http-status";
import config from "../config/config";
import prisma from "../config/prisma";
import CustomError from "../utils/customError";
import logger from "../config/logger";
import * as tokenService from "./token.service";
import {
  UserRole,
  GooglePrompt,
  RegisterInput,
  LoginInput,
  RequestPasswordResetInput,
  ResetPasswordInput,
  GoogleOAuthInput,
  GoogleOAuthCodeInput,
  GoogleAuthUrlInput,
  VerifyRegistrationOtpInput,
  VerifyGooglePhoneOtpInput,
  RegisterResult,
  AuthTokensResult,
  AuthResult,
  GoogleOAuthResult,
  GoogleIdentity,
  OtpPayload,
} from "../types";
import {
  normalizeEthiopianPhone,
  sanitizeEmail,
  OTP_PROVIDER_NAME,
  sendEthiopianSmsOtp,
  verifyEthiopianSmsOtp,
  assertStrongPassword,
  buildOtpPayload,
  OTP_MAX_ATTEMPTS,
  OTP_LENGTH as DEFAULT_OTP_LENGTH,
} from "../utils/auth.helper";

const OTP_NOTIFICATION_TITLE = "PHONE_VERIFICATION_OTP";

const issueAuthTokens = async (userId: string): Promise<AuthTokensResult> => {
  return tokenService.generateAuthTokens(userId);
};

const getGoogleOAuthClient = (): OAuth2Client => {
  const { clientId, clientSecret, redirectUri } = config.googleOAuth;

  if (!clientId || !clientSecret || !redirectUri) {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Google OAuth is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI.",
    );
  }

  return new OAuth2Client(clientId, clientSecret, redirectUri);
};

const verifyGoogleIdToken = async (
  idToken: string,
): Promise<GoogleIdentity> => {
  const trimmedToken = idToken?.trim();
  if (!trimmedToken) {
    throw new CustomError(httpStatus.BAD_REQUEST, "idToken is required");
  }

  const { clientId } = config.googleOAuth;
  if (!clientId) {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Google OAuth client ID is missing",
    );
  }

  try {
    const client = getGoogleOAuthClient();
    const ticket = await client.verifyIdToken({
      idToken: trimmedToken,
      audience: clientId,
    });
    const payload = ticket.getPayload();

    const googleId = payload?.sub?.trim();
    const email = sanitizeEmail(payload?.email);
    const fullName = payload?.name?.trim() || "Google User";

    if (!googleId) {
      throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid Google token");
    }
    if (!email) {
      throw new CustomError(
        httpStatus.UNAUTHORIZED,
        "Google account email is missing",
      );
    }
    if (payload?.email_verified === false) {
      throw new CustomError(
        httpStatus.UNAUTHORIZED,
        "Google account email is not verified",
      );
    }

    return { googleId, email, fullName };
  } catch (error) {
    if (error instanceof CustomError) throw error;
    logger.warn({ err: error }, "Failed to verify Google ID token");
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid Google ID token");
  }
};

const exchangeGoogleCodeForIdentity = async (
  code: string,
): Promise<GoogleIdentity> => {
  const trimmedCode = code?.trim();
  if (!trimmedCode) {
    throw new CustomError(httpStatus.BAD_REQUEST, "code is required");
  }

  try {
    const client = getGoogleOAuthClient();
    const { tokens } = await client.getToken(trimmedCode);
    const idToken = tokens.id_token?.trim();

    if (!idToken) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Google callback did not return id_token",
      );
    }

    return verifyGoogleIdToken(idToken);
  } catch (error) {
    if (error instanceof CustomError) throw error;
    logger.warn({ err: error }, "Failed to exchange Google OAuth code");
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Invalid or expired Google OAuth code",
    );
  }
};

const safeGetUserByGoogleId = async (googleId: string) => {
  // Project currently has no googleId field in Prisma schema.
  // This fallback uses Notification table to map googleId -> userId.
  const marker = await prisma.notification.findFirst({
    where: {
      title: "GOOGLE_ACCOUNT_LINK",
      body: { contains: `"googleId":"${googleId}"` },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!marker) return null;
  return prisma.user.findUnique({ where: { id: marker.userId } });
};

const saveGoogleLinkMarker = async (userId: string, googleId: string) => {
  await prisma.notification.create({
    data: {
      userId,
      title: "GOOGLE_ACCOUNT_LINK",
      body: JSON.stringify({ googleId }),
      status: "queued",
    },
  });
};

const sendPhoneVerificationOtp = async (args: {
  userId: string;
  phone: string;
}): Promise<{
  messageId?: string;
  otpExpiresAt: Date;
  provider: string;
}> => {
  const challenge = await sendEthiopianSmsOtp(args.phone);
  const otpPayload = buildOtpPayload({
    userId: args.userId,
    phone: args.phone,
    code: challenge.otp,
  });

  await prisma.$transaction(async (tx: any) => {
    await tx.notification.create({
      data: {
        userId: args.userId,
        title: OTP_NOTIFICATION_TITLE,
        body: JSON.stringify(otpPayload),
        status: "sent",
        metadata: {
          messageId: challenge.messageId || null,
          provider: challenge.provider,
          sentAt: new Date().toISOString(),
        },
      },
    });
  });

  return {
    messageId: challenge.messageId,
    otpExpiresAt: otpPayload.expiresAt,
    provider: challenge.provider,
  };
};

const toGoogleUserView = (user: {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  role: string;
  status: string;
  createdAt: Date;
}) => ({
  id: user.id,
  fullName: user.fullName,
  phone: user.phone,
  email: user.email,
  role: user.role as UserRole,
  status: user.status,
  createdAt: user.createdAt,
});

const buildGoogleVerifiedResponse = async (user: {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  role: string;
  status: string;
  createdAt: Date;
}): Promise<GoogleOAuthResult> => {
  const tokens = await issueAuthTokens(user.id);

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      role: true,
      status: true,
      createdAt: true,
    },
  });

  return {
    requiresPhoneVerification: false,
    user: toGoogleUserView(updatedUser),
    tokens,
  };
};

// Privileged roles can only be granted by existing admins, never via self-service signup.
const assertSelfAssignableRole = (role: UserRole): void => {
  if (role === "admin") {
    throw new CustomError(
      httpStatus.FORBIDDEN,
      "This role cannot be self-assigned",
    );
  }
};

const runGoogleAuthFlow = async (args: {
  identity: GoogleIdentity;
  phone?: string;
  role?: UserRole;
}): Promise<GoogleOAuthResult> => {
  const role: UserRole = args.role ?? "customer";
  assertSelfAssignableRole(role);
  let user = await safeGetUserByGoogleId(args.identity.googleId);

  if (!user) {
    user = await prisma.user.findUnique({
      where: { email: args.identity.email },
    });
    if (user) {
      await saveGoogleLinkMarker(user.id, args.identity.googleId);
    }
  }

  if (!user) {
    if (!args.phone) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Phone number is required for first-time Google signup",
      );
    }

    const normalizedPhone = normalizeEthiopianPhone(args.phone);
    const existingByPhone = await prisma.user.findUnique({
      where: { phone: normalizedPhone },
      select: { id: true },
    });

    if (existingByPhone) {
      throw new CustomError(
        httpStatus.CONFLICT,
        "A user with this phone number already exists",
      );
    }

    user = await prisma.user.create({
      data: {
        fullName: args.identity.fullName,
        email: args.identity.email,
        phone: normalizedPhone,
        // Temporary random hash; local password login can be set later.
        passwordHash: await bcrypt.hash(crypto.randomUUID(), 12),
        role,
        status: "pending",
      },
    });
    await saveGoogleLinkMarker(user.id, args.identity.googleId);
  }

  if (user.status === "suspended" || user.status === "rejected") {
    throw new CustomError(
      httpStatus.FORBIDDEN,
      "Account is not allowed to sign in",
    );
  }

  let phone = user.phone;
  if (args.phone) {
    phone = normalizeEthiopianPhone(args.phone);
  }

  if (!phone) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Phone number is required to continue Google authentication",
    );
  }

  if (!user.phone || user.phone !== phone) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { phone, status: "pending" },
    });
  }

  if (user.status === "verified" && user.phone === phone) {
    return buildGoogleVerifiedResponse({
      id: user.id,
      fullName: user.fullName,
      phone: user.phone,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
    });
  }

  const otp = await sendPhoneVerificationOtp({
    userId: user.id,
    phone,
  });

  return {
    requiresPhoneVerification: true,
    user: toGoogleUserView({
      id: user.id,
      fullName: user.fullName,
      phone,
      email: user.email,
      role: user.role,
      status: "pending",
      createdAt: user.createdAt,
    }),
    verification: {
      channel: "sms",
      otpExpiresAt: otp.otpExpiresAt,
      otpLength: DEFAULT_OTP_LENGTH,
      message: "OTP sent to your phone number for verification.",
      provider: OTP_PROVIDER_NAME,
      messageId: otp.messageId,
    },
  };
};

export const register = async (
  input: RegisterInput,
): Promise<RegisterResult> => {
  const fullName = input.fullName?.trim();
  const email = sanitizeEmail(input.email);
  const role: UserRole = input.role ?? "customer";
  assertSelfAssignableRole(role);

  let phone: string;
  try {
    phone = normalizeEthiopianPhone(input.phone);
  } catch {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Invalid phone number format",
    );
  }

  if (!fullName || fullName.length < 2) {
    throw new CustomError(httpStatus.BAD_REQUEST, "fullName is required");
  }

  assertStrongPassword(input.password);

  const [existingByPhone, existingByEmail] = await Promise.all([
    prisma.user.findUnique({ where: { phone }, select: { id: true } }),
    email
      ? prisma.user.findUnique({ where: { email }, select: { id: true } })
      : Promise.resolve(null),
  ]);

  if (existingByPhone) {
    throw new CustomError(
      httpStatus.CONFLICT,
      "A user with this phone number already exists",
    );
  }

  if (existingByEmail) {
    throw new CustomError(
      httpStatus.CONFLICT,
      "A user with this email already exists",
    );
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  const createdUser = await prisma.$transaction(async (tx: any) => {
    const user = await tx.user.create({
      data: {
        fullName,
        phone,
        email,
        passwordHash,
        role,
        status: "pending",
      },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        role: true,
        status: true,
        createdAt: true,
      },
    });

    if (role === "driver") {
      await tx.driverProfile.create({
        data: { userId: user.id },
      });
    }

    if (role === "company") {
      await tx.companyProfile.create({
        data: {
          userId: user.id,
          companyName: input.companyName ?? fullName,
          tinNumber: input.tinNumber,
        },
      });
    }

    return user;
  });

  try {
    const otp = await sendPhoneVerificationOtp({
      userId: createdUser.id,
      phone,
    });

    logger.info(
      {
        userId: createdUser.id,
        provider: otp.provider,
        messageId: otp.messageId,
      },
      "User registered and OTP sent",
    );

    return {
      user: {
        id: createdUser.id,
        fullName: createdUser.fullName,
        phone: createdUser.phone,
        email: createdUser.email,
        role: createdUser.role as UserRole,
        status: createdUser.status,
        createdAt: createdUser.createdAt,
      },
      verification: {
        channel: "sms",
        otpExpiresAt: otp.otpExpiresAt,
        otpLength: DEFAULT_OTP_LENGTH,
        message: "OTP sent to your phone number for verification.",
        provider: OTP_PROVIDER_NAME,
        messageId: otp.messageId,
      },
    };
  } catch (error) {
    await prisma.$transaction(async (tx: any) => {
      if (createdUser.role === "driver") {
        await tx.driverProfile.deleteMany({ where: { userId: createdUser.id } });
      } else if (createdUser.role === "company") {
        await tx.companyProfile.deleteMany({ where: { userId: createdUser.id } });
      } else if (createdUser.role === "customer" || createdUser.role === "user") {
        await tx.customerProfile.deleteMany({ where: { userId: createdUser.id } });
      }
      await tx.user.delete({ where: { id: createdUser.id } });
    }).catch((err: unknown) => {
      logger.error(
        { err, userId: createdUser.id },
        "Failed to rollback user after OTP failure",
      );
    });
    logger.error(
      { err: error, userId: createdUser.id, phone },
      "Failed to send registration OTP, rolled back user",
    );
    throw new CustomError(
      httpStatus.BAD_GATEWAY,
      "Failed to send OTP. Please try again.",
    );
  }
};

export const verifyRegistrationOtp = async (params: {
  phone: string;
  code: string;
}): Promise<AuthResult> => {
  let phone: string;
  try {
    phone = normalizeEthiopianPhone(params.phone);
  } catch {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Invalid phone number format",
    );
  }

  const code = params.code?.trim();
  if (!code) {
    throw new CustomError(httpStatus.BAD_REQUEST, "OTP code is required");
  }

  const user = await prisma.user.findUnique({
    where: { phone },
    select: { id: true, status: true },
  });

  if (!user) throw new CustomError(httpStatus.NOT_FOUND, "User not found");

  const latestOtp = await prisma.notification.findFirst({
    where: { userId: user.id, title: OTP_NOTIFICATION_TITLE },
    orderBy: { createdAt: "desc" },
  });

  if (!latestOtp) {
    throw new CustomError(httpStatus.BAD_REQUEST, "No OTP challenge found");
  }

  let payload: OtpPayload;
  try {
    payload = JSON.parse(latestOtp.body) as OtpPayload;
  } catch {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Corrupted OTP payload",
    );
  }

  try {
    await verifyEthiopianSmsOtp({
      code,
      hashedCode: payload.codeHash,
    });
  } catch (error) {
    if ((payload.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
      throw new CustomError(
        httpStatus.TOO_MANY_REQUESTS,
        "Too many verification attempts. Please request a new code.",
      );
    }
    payload.attempts += 1;
    await prisma.notification.update({
      where: { id: latestOtp.id },
      data: { body: JSON.stringify(payload) },
    });
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Invalid or expired code",
    );
  }

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { status: "verified", lastLoginAt: new Date() },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      role: true,
      status: true,
      lastLoginAt: true,
    },
  });

  await prisma.notification.update({
    where: { id: latestOtp.id },
    data: { status: "read" },
  });

  const tokens = await issueAuthTokens(updatedUser.id);

  logger.info(
    { userId: updatedUser.id, phone },
    "Phone verification successful and tokens issued",
  );

  return {
    user: {
      id: updatedUser.id,
      fullName: updatedUser.fullName,
      phone: updatedUser.phone,
      email: updatedUser.email,
      role: updatedUser.role as UserRole,
      status: updatedUser.status,
      lastLoginAt: updatedUser.lastLoginAt,
    },
    tokens,
  };
};

export const login = async (input: LoginInput): Promise<AuthResult> => {
  const email = sanitizeEmail(input.email);
  const password = input.password;

  if (!password) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Password is required");
  }

  let normalizedPhone: string | undefined = undefined;
  if (input.phone) {
    try {
      normalizedPhone = normalizeEthiopianPhone(input.phone);
    } catch {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Invalid phone number format",
      );
    }
  }

  if (!normalizedPhone && !email) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Provide phone or email to login");
  }

  const user = await prisma.user.findFirst({
    where: normalizedPhone
      ? { phone: normalizedPhone }
      : { email: email ?? undefined },
  });

  if (!user) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid credentials");
  }

  const isPasswordMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordMatch) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid credentials");
  }

  if (user.status !== "verified") {
    throw new CustomError(
      httpStatus.FORBIDDEN,
      "Account is not verified. Please verify your phone first.",
    );
  }

  const tokens = await issueAuthTokens(user.id);

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
      role: true,
      status: true,
      lastLoginAt: true,
    },
  });

  return {
    user: {
      id: updated.id,
      fullName: updated.fullName,
      phone: updated.phone,
      email: updated.email,
      role: updated.role as UserRole,
      status: updated.status,
      lastLoginAt: updated.lastLoginAt,
    },
    tokens,
  };
};

export const logout = async (refreshToken: string): Promise<void> => {
  if (!refreshToken) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Refresh token is required");
  }

  try {
    await tokenService.verifyToken(refreshToken, "refresh");
  } catch {
    // Keep logout idempotent: do not fail hard if token is already invalid.
  }

  await tokenService.revokeToken(refreshToken);
};

export const refreshAuth = async (
  refreshToken: string,
): Promise<AuthTokensResult> => {
  if (!refreshToken) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Refresh token is required");
  }

  const tokenDoc = await tokenService.verifyToken(refreshToken, "refresh");

  const user = await prisma.user.findUnique({
    where: { id: tokenDoc.userId },
  });
  if (!user || user.deletedAt || user.status === "suspended") {
    try {
      await tokenService.revokeToken(refreshToken);
    } catch {
      // best-effort cleanup
    }
    throw new CustomError(
      httpStatus.UNAUTHORIZED,
      "Account is no longer active",
    );
  }

  await tokenService.revokeToken(refreshToken);

  return issueAuthTokens(tokenDoc.userId);
};

export const requestPasswordReset = async (
  input: RequestPasswordResetInput,
): Promise<{ message: string }> => {
  const email = sanitizeEmail(input.email);
  let normalizedPhone: string | undefined = undefined;

  if (input.phone) {
    try {
      normalizedPhone = normalizeEthiopianPhone(input.phone);
    } catch {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Invalid phone number format",
      );
    }
  }

  if (!normalizedPhone && !email) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Provide phone or email");
  }

  const user = await prisma.user.findFirst({
    where: normalizedPhone
      ? { phone: normalizedPhone }
      : { email: email ?? undefined },
    select: { id: true, phone: true, email: true },
  });

  // Do not reveal account existence.
  if (!user) {
    return {
      message: "If account exists, password reset instructions were sent.",
    };
  }

  if (user.phone) {
    await sendPhoneVerificationOtp({
      userId: user.id,
      phone: user.phone,
    });
  } else {
    const resetToken = await tokenService.generateResetPasswordToken(user.id);

    const text = "Use the provided token to reset your password.";
    const body = JSON.stringify({
      kind: "PASSWORD_RESET",
      token: resetToken,
      expiresInMinutes: 5,
    });

    await prisma.notification.create({
      data: {
        userId: user.id,
        title: text,
        body,
        status: "queued",
      },
    });
  }

  return {
    message: "If account exists, password reset instructions were sent.",
  };
};

export const resetPassword = async (
  input: ResetPasswordInput,
): Promise<{ message: string }> => {
  assertStrongPassword(input.newPassword);

  let userId: string;

  if (input.phone || input.token.length <= 8) {
    if (!input.phone) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Phone number is required when resetting password with an OTP code.",
      );
    }

    const phone = normalizeEthiopianPhone(input.phone);
    const user = await prisma.user.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (!user) throw new CustomError(httpStatus.NOT_FOUND, "User not found");

    const latestOtp = await prisma.notification.findFirst({
      where: { userId: user.id, title: OTP_NOTIFICATION_TITLE },
      orderBy: { createdAt: "desc" },
    });

    if (!latestOtp) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "No OTP challenge found for this user.",
      );
    }

    let payload: OtpPayload;
    try {
      payload = JSON.parse(latestOtp.body) as OtpPayload;
    } catch {
      throw new CustomError(
        httpStatus.INTERNAL_SERVER_ERROR,
        "Corrupted OTP payload",
      );
    }

    try {
      await verifyEthiopianSmsOtp({
        code: input.token,
        hashedCode: payload.codeHash,
      });
    } catch (error) {
      if ((payload.attempts ?? 0) >= OTP_MAX_ATTEMPTS) {
        throw new CustomError(
          httpStatus.TOO_MANY_REQUESTS,
          "Too many verification attempts. Please request a new code.",
        );
      }
      payload.attempts += 1;
      await prisma.notification.update({
        where: { id: latestOtp.id },
        data: { body: JSON.stringify(payload) },
      });
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Invalid or expired code",
      );
    }

    await prisma.notification.update({
      where: { id: latestOtp.id },
      data: { status: "read" },
    });

    userId = user.id;
  } else {
    const tokenDoc = await tokenService.verifyToken(
      input.token,
      "resetPassword",
    );
    userId = tokenDoc.userId;
    await tokenService.revokeToken(input.token);
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 12);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });

  await tokenService.revokeToken(input.token);
  await tokenService.revokeAllUserTokensByType(userId, "refresh");

  return { message: "Password reset successful. Please login again." };
};

export const getGoogleAuthUrl = (
  input: GoogleAuthUrlInput = {},
): { url: string; redirectUri: string; scopes: string[] } => {
  const client = getGoogleOAuthClient();
  const scopes =
    config.googleOAuth.scopes.length > 0
      ? config.googleOAuth.scopes
      : ["openid", "email", "profile"];

  const url = client.generateAuthUrl({
    access_type: "offline",
    include_granted_scopes: true,
    scope: scopes,
    state: input.state,
    prompt: input.prompt ?? "consent",
  });

  return {
    url,
    redirectUri: config.googleOAuth.redirectUri,
    scopes,
  };
};

export const googleOAuth = async (
  input: GoogleOAuthInput,
): Promise<GoogleOAuthResult> => {
  const identity = await verifyGoogleIdToken(input.idToken);
  return runGoogleAuthFlow({
    identity,
    phone: input.phone,
    role: input.role,
  });
};

export const googleOAuthWithCode = async (
  input: GoogleOAuthCodeInput,
): Promise<GoogleOAuthResult> => {
  const identity = await exchangeGoogleCodeForIdentity(input.code);
  return runGoogleAuthFlow({
    identity,
    phone: input.phone,
    role: input.role,
  });
};

export const verifyGooglePhoneOtp = async (
  input: VerifyGooglePhoneOtpInput,
): Promise<AuthResult> => {
  return verifyRegistrationOtp({
    phone: input.phone,
    code: input.code,
  });
};

/**
 * Optional helper for debugging/maintenance.
 */
export const cleanupExpiredAuthArtifacts = async (): Promise<{
  expiredTokensDeleted: number;
}> => {
  const expiredTokensDeleted = await tokenService.removeExpiredTokens();
  return { expiredTokensDeleted };
};
