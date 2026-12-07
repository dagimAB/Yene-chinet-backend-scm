import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import prisma from "../config/prisma";
import { tokenTypes } from "../config/token";
import { verifyToken } from "../services/token.service";
import CustomError from "../utils/customError";

const extractBearerToken = (authorizationHeader?: string): string => {
  if (!authorizationHeader) {
    throw new CustomError(
      httpStatus.UNAUTHORIZED,
      "Authorization header is required",
    );
  }

  const [scheme, token] = authorizationHeader.trim().split(/\s+/);

  if (scheme !== "Bearer" || !token) {
    throw new CustomError(
      httpStatus.UNAUTHORIZED,
      "Authorization header must use Bearer token",
    );
  }

  return token;
};

export const authenticate = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractBearerToken(req.headers.authorization);
  const tokenRecord = await verifyToken(token, tokenTypes.ACCESS);

  const user = await prisma.user.findFirst({
    where: {
      id: tokenRecord.userId,
      deletedAt: null,
    },
    select: {
      id: true,
      role: true,
    },
  });

  if (!user) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "User not found");
  }

  (req as any).user = {
    id: user.id,
    role: user.role,
  };

  next();
};

export const authorizeRoles =
  (...allowedRoles: string[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    if (!(req as any).user) {
      throw new CustomError(
        httpStatus.UNAUTHORIZED,
        "Authentication is required",
      );
    }

    if (!allowedRoles.includes((req as any).user.role)) {
      throw new CustomError(
        httpStatus.FORBIDDEN,
        "You are not allowed to perform this action",
      );
    }

    next();
  };

export const requireAdminRole = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!(req as any).user) {
    throw new CustomError(
      httpStatus.UNAUTHORIZED,
      "Authentication is required",
    );
  }

  if ((req as any).user.role !== "admin") {
    throw new CustomError(
      httpStatus.FORBIDDEN,
      "Forbidden: Admin privileges required",
    );
  }

  next();
};

