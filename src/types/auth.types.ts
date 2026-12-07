import { UserRole } from "./user.types";

export type GooglePrompt = "none" | "consent" | "select_account";

export interface OtpPayload {
  userId: string;
  phone: string;
  codeHash: string;
  expiresAt: Date;
  attempts: number;
  purpose: string;
  verificationId?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface MySmsEthiopiaSendResponse {
  status?: "success" | "error";
  message?: string;
  sent?: boolean;
  description?: string;
}

export interface RegisterInput {
  fullName: string;
  phone: string;
  email?: string;
  password: string;
  role?: UserRole;
  companyName?: string;
  tinNumber?: string;
}

export interface LoginInput {
  phone?: string;
  email?: string;
  password: string;
}

export interface RequestPasswordResetInput {
  phone?: string;
  email?: string;
}

export interface ResetPasswordInput {
  token: string;
  phone?: string;
  newPassword: string;
}

export interface GoogleOAuthInput {
  idToken: string;
  phone?: string;
  role?: UserRole;
}

export interface GoogleOAuthCodeInput {
  code: string;
  phone?: string;
  role?: UserRole;
}

export interface GoogleAuthUrlInput {
  state?: string;
  prompt?: GooglePrompt;
}

export interface VerifyRegistrationOtpInput {
  phone: string;
  code: string;
}

export interface VerifyGooglePhoneOtpInput {
  phone: string;
  code: string;
}

export interface RegisterResult {
  user: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    role: UserRole;
    status: string;
    createdAt: Date;
  };
  verification: {
    channel: "sms";
    otpExpiresAt: Date;
    otpLength: number;
    message: string;
    provider: string;
    messageId?: string;
  };
}

export interface AuthTokensResult {
  access: {
    token: string;
    expires: Date;
  };
  refresh: {
    token: string;
    expires: Date;
  };
}

export interface AuthResult {
  user: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    role: UserRole;
    status: string;
    lastLoginAt: Date | null;
  };
  tokens: AuthTokensResult;
}

export interface GoogleOAuthResult {
  requiresPhoneVerification: boolean;
  user: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    role: UserRole;
    status: string;
    createdAt: Date;
  };
  verification?: {
    channel: "sms";
    otpExpiresAt: Date;
    otpLength: number;
    message: string;
    provider: string;
    messageId?: string;
  };
  tokens?: AuthTokensResult;
}

export interface GoogleIdentity {
  googleId: string;
  email: string;
  fullName: string;
}
