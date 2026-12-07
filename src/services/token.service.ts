import crypto from "crypto";
import jwt, {
  type Secret,
  type SignOptions,
  type JwtPayload,
} from "jsonwebtoken";
import { Prisma } from "@prisma/client";
import dayjs from "dayjs";
import httpStatus from "http-status";
import config from "../config/config";
import logger from "../config/logger";
import prisma from "../config/prisma";
import CustomError from "../utils/customError";
import { tokenTypes } from "../config/token";
import {
  TokenType,
  AuthTokenRecord,
  TokenMetadata,
  TokenWithMetadata,
  GenerateAuthTokensResult,
  AuthTokenDelegate,
} from "../types";

const authTokenDelegate = ((prisma as unknown as Record<string, unknown>)[
  "authToken"
] ?? null) as AuthTokenDelegate | null;

const getAuthTokenDelegate = (): AuthTokenDelegate => {
  if (!authTokenDelegate) {
    logger.error("AuthToken delegate is not initialized");
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Internal server error",
    );
  }
  return authTokenDelegate;
};

const getJwtSecret = (): Secret => config.jwt.secret;

const getAccessExpirationMinutes = (): number =>
  config.jwt.accessExpirationMinutes;

const getRefreshExpirationDays = (): number => config.jwt.refreshExpirationDays;

const isTransientTokenQueryError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const maybeCode = (error as { code?: unknown }).code;
  const code = typeof maybeCode === "string" ? maybeCode : "";

  return (
    code === "ETIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "P1001"
  );
};

const handleTokenQueryError = (error: any): never => {
  if (error && error.name === "PrismaClientKnownRequestError") {
    if (isTransientTokenQueryError(error)) {
      logger.error({ code: error.code }, "Token query: database connection timeout");
      throw new CustomError(
        httpStatus.SERVICE_UNAVAILABLE,
        "Database connection timed out while validating token. Please retry.",
      );
    }

    const errorCode =
      error &&
      typeof error === "object" &&
      typeof (error as any).code === "string"
        ? ((error as any).code as string)
        : "unknown";

    logger.error({ code: errorCode }, "Token query failed");
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Internal server error",
    );
  }

  if (isTransientTokenQueryError(error)) {
    logger.error({ code: error?.code }, "Token query: transient connection error");
    throw new CustomError(
      httpStatus.SERVICE_UNAVAILABLE,
      "Database connection timed out while validating token. Please retry.",
    );
  }

  throw error;
};

const findTokenRecord = async (
  token: string,
  userId: string,
  type: TokenType,
): Promise<AuthTokenRecord | null> => {
  const query = () =>
    getAuthTokenDelegate().findFirst({
      where: {
        token,
        userId,
        type,
        blacklisted: false,
        expiresAt: {
          gt: new Date(),
        },
      },
    });

  try {
    return await query();
  } catch (error: unknown) {
    if (!isTransientTokenQueryError(error)) {
      throw error;
    }

    // Retry once for short-lived pool/network hiccups.
    return query();
  }
};

export const generateToken = (
  userId: string,
  type: TokenType,
  expires: Date,
  secret: Secret = getJwtSecret(),
): string => {
  const payload: JwtPayload = {
    sub: userId,
    jti: crypto.randomUUID(),
    iat: dayjs().unix(),
    exp: Math.floor(expires.getTime() / 1000),
    type,
  };

  const options: SignOptions = { algorithm: "HS256" };
  return jwt.sign(payload, secret, options);
};

export const saveToken = async (
  token: string,
  userId: string,
  expires: Date,
  type: TokenType,
  blacklisted = false,
): Promise<AuthTokenRecord> => {
  const tokenDoc = await getAuthTokenDelegate().create({
    data: {
      token,
      userId,
      type,
      expiresAt: expires,
      blacklisted,
    },
  });

  return tokenDoc;
};

export const verifyToken = async (
  token: string,
  type: TokenType,
): Promise<AuthTokenRecord> => {
  let payload: JwtPayload;

  try {
    payload = jwt.verify(token, getJwtSecret()) as JwtPayload;
  } catch {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid token");
  }

  if (!payload?.sub || typeof payload.sub !== "string") {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid token payload");
  }

  try {
    const tokenDoc = await findTokenRecord(token, payload.sub, type);

    if (!tokenDoc) {
      throw new CustomError(httpStatus.NOT_FOUND, "Token not found");
    }

    return tokenDoc;
  } catch (error: unknown) {
    handleTokenQueryError(error);
  }

  throw new CustomError(
    httpStatus.INTERNAL_SERVER_ERROR,
    "Unexpected token verification flow",
  );
};

export const generateAuthTokens = async (
  userId: string,
): Promise<GenerateAuthTokensResult> => {
  const accessTokenExpires = dayjs().add(
    getAccessExpirationMinutes(),
    "minute",
  );
  const refreshTokenExpires = dayjs().add(getRefreshExpirationDays(), "day");

  const accessToken = generateToken(
    userId,
    tokenTypes.ACCESS,
    accessTokenExpires.toDate(),
  );
  const refreshToken = generateToken(
    userId,
    tokenTypes.REFRESH,
    refreshTokenExpires.toDate(),
  );

  const savedRefreshToken = await saveToken(
    refreshToken,
    userId,
    refreshTokenExpires.toDate(),
    tokenTypes.REFRESH,
  );

  const savedAccessToken = await saveToken(
    accessToken,
    userId,
    accessTokenExpires.toDate(),
    tokenTypes.ACCESS,
  );

  return {
    access: {
      token: accessToken,
      expires: accessTokenExpires.toDate(),
      metadata: {
        id: savedAccessToken.id,
        type: savedAccessToken.type as TokenType,
        blacklisted: savedAccessToken.blacklisted,
        userId: savedAccessToken.userId,
        createdAt: savedAccessToken.createdAt,
        updatedAt: savedAccessToken.updatedAt,
      },
    },
    refresh: {
      token: refreshToken,
      expires: refreshTokenExpires.toDate(),
      metadata: {
        id: savedRefreshToken.id,
        type: savedRefreshToken.type as TokenType,
        blacklisted: savedRefreshToken.blacklisted,
        userId: savedRefreshToken.userId,
        createdAt: savedRefreshToken.createdAt,
        updatedAt: savedRefreshToken.updatedAt,
      },
    },
  };
};

export const generateVerifyEmailToken = async (
  userId: string,
): Promise<string> => {
  const expires = dayjs().add(1, "day").toDate();

  const verifyEmailToken = generateToken(
    userId,
    tokenTypes.VERIFY_EMAIL,
    expires,
  );

  await saveToken(verifyEmailToken, userId, expires, tokenTypes.VERIFY_EMAIL);

  return verifyEmailToken;
};

export const generateResetPasswordToken = async (
  userId: string,
): Promise<string> => {
  const expires = dayjs().add(5, "minute").toDate();

  const resetPasswordToken = generateToken(
    userId,
    tokenTypes.RESET_PASSWORD,
    expires,
  );

  await saveToken(
    resetPasswordToken,
    userId,
    expires,
    tokenTypes.RESET_PASSWORD,
  );

  return resetPasswordToken;
};

export const revokeToken = async (token: string): Promise<void> => {
  await getAuthTokenDelegate().updateMany({
    where: { token, blacklisted: false },
    data: { blacklisted: true },
  });
};

export const revokeAllUserTokensByType = async (
  userId: string,
  type: TokenType,
): Promise<void> => {
  await getAuthTokenDelegate().updateMany({
    where: { userId, type, blacklisted: false },
    data: { blacklisted: true },
  });
};

export const removeExpiredTokens = async (): Promise<number> => {
  const result = await getAuthTokenDelegate().deleteMany({
    where: {
      expiresAt: {
        lt: new Date(),
      },
    },
  });

  return result.count;
};
