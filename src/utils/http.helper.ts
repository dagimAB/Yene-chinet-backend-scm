import httpStatus from "http-status";
import { z } from "zod";
import CustomError from "./customError";
import { ApiSuccessResponse, ApiErrorResponse } from "../types";



export const buildSuccessResponse = <T>(
  data: T,
  message = "Success",
): ApiSuccessResponse<T> => ({
  success: true,
  message,
  data,
});

export const buildErrorResponse = (
  message = "Request failed",
  errors?: string[],
): ApiErrorResponse => ({
  success: false,
  message,
  ...(errors?.length ? { errors } : {}),
});

export const parseOrThrow = <T>(
  schema: z.ZodType<T>,
  payload: unknown,
  message = "Validation failed",
): T => {
  const parsed = schema.safeParse(payload);

  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => issue.message);

    throw new CustomError(
      httpStatus.BAD_REQUEST,
      message,
    );
  }

  return parsed.data;
};

export const parseOrResult = <T>(
  schema: z.ZodType<T>,
  payload: unknown,
): { success: true; data: T } | { success: false; errors: string[] } => {
  const parsed = schema.safeParse(payload);

  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.map((issue) => issue.message),
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
};
