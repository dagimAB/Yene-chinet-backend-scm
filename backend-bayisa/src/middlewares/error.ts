import type { NextFunction, Request, Response } from "express";
import config from "../config/config";
import logger from "../config/logger";
import httpStatus from "http-status";
import CustomError from "../utils/customError";

const isTransientPrismaConnectivityError = (code: string): boolean => {
  return (
    code === "ETIMEDOUT" ||
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "P1001"
  );
};

/**
 * Middleware to convert unknown errors into CustomError.
 *
 * NOTE: Prisma client types can be unavailable before `prisma generate` runs.
 * This converter uses Prisma error "shape" (code/meta) instead of importing Prisma types.
 */

type PrismaLikeError = {
  code?: string;
  meta?: unknown;
  message?: string;
  name?: string;
  stack?: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export const errorConverter = (
  err: unknown,
  _req: Request,
  _res: Response,
  next: NextFunction,
) => {
  let error = err;

  if (!(error instanceof CustomError)) {
    let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
    let message: string = "Internal Server Error";

    const e: PrismaLikeError = isObject(err) ? (err as PrismaLikeError) : {};

    if (config.nodeEnv === "development") {
      // eslint-disable-next-line no-console
      console.error("[DEBUG] Full Error:", err);
    }

    // Prisma-like known request errors provide `code` and sometimes `meta`.
    if (typeof e.code === "string") {
      if (isTransientPrismaConnectivityError(e.code)) {
        statusCode = httpStatus.SERVICE_UNAVAILABLE;
        message =
          "Database connection timed out. Verify network access to the database and retry.";
      } else {
        switch (e.code) {
          case "P2002":
            statusCode = httpStatus.CONFLICT;
            message = "A record with this value already exists";
            break;
          case "P2003":
            statusCode = httpStatus.BAD_REQUEST;
            message = "Invalid foreign key reference";
            break;
          case "P2025":
            statusCode = httpStatus.NOT_FOUND;
            message = "Record not found";
            break;
          default:
            statusCode = httpStatus.BAD_REQUEST;
            message = "Database operation failed";
        }
      }
    }
    // Handle Zod validation errors
    else if (isObject(err) && (err as any).name === "ZodError") {
      statusCode = httpStatus.BAD_REQUEST;
      message = "Validation Error";
    } else if (err instanceof Error) {
      message = "An unexpected error occurred";
    }

    const stack =
      err instanceof Error
        ? err.stack
        : isObject(err)
          ? (err as any).stack
          : undefined;
    error = new CustomError(statusCode, message, false, stack || "");
  }

  next(error);
};

/**
 * The final error handling middleware that sends the formatted error response.
 */
export const errorHandler = (
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  let { statusCode, message } = err as any;
  const isOperational = (err as any)?.isOperational;

  if (!statusCode || typeof statusCode !== "number") {
    statusCode = httpStatus.INTERNAL_SERVER_ERROR;
  }
  if (!message || typeof message !== "string") {
    message = (httpStatus as any)[statusCode] as string;
  }

  if (config.nodeEnv === "production" && !isOperational) {
    statusCode = httpStatus.INTERNAL_SERVER_ERROR;
    message = (httpStatus as any)[httpStatus.INTERNAL_SERVER_ERROR] as string;
  }

  const response = {
    success: false,
    code: statusCode,
    message,
    ...(Array.isArray((err as any)?.errors) && { errors: (err as any).errors }),
    ...(config.nodeEnv === "development" && {
      stack: err instanceof Error ? err.stack : undefined,
    }),
  };

  res.locals.errorMessage = message;

  if (config.nodeEnv === "development") {
    logger.error(err);
  }

  res.status(statusCode).send(response);
};
