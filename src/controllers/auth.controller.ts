import httpStatus from "http-status";
import type { Request, Response } from "express";
import asyncHandler from "../utils/asyncHandler";
import * as authService from "../services/auth.service";
import { buildSuccessResponse } from "../utils/http.helper";
import { GoogleAuthUrlInput, GoogleOAuthCodeInput } from "../types";

/**
 * NOTE:
 * Validation is handled by route-level middleware.
 * Controllers assume `req.body` has already been validated/sanitized.
 */

export const register = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.register(req.body);

  return res
    .status(httpStatus.CREATED)
    .json(
      buildSuccessResponse(
        result,
        "User registered successfully. OTP sent for phone verification.",
      ),
    );
});

export const verifyRegistrationOtp = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.verifyRegistrationOtp(req.body);

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(
          result,
          "Phone verification successful. You are now logged in.",
        ),
      );
  },
);

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.login(req.body);

  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Login successful"));
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  await authService.logout(req.body.refreshToken);

  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse({ loggedOut: true }, "Logout successful"));
});

export const refreshTokens = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.refreshAuth(req.body.refreshToken);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Token refresh successful"));
  },
);

export const requestPasswordReset = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.requestPasswordReset(req.body);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, result.message));
  },
);

export const resetPassword = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.resetPassword(req.body);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, result.message));
  },
);

export const getGoogleAuthUrl = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.getGoogleAuthUrl(
      req.query as GoogleAuthUrlInput,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Google OAuth URL generated"));
  },
);

export const googleOAuth = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.googleOAuth(req.body);

  const message = result.requiresPhoneVerification
    ? "Google account authenticated. Phone verification is required."
    : "Google OAuth login successful";

  return res.status(httpStatus.OK).json(buildSuccessResponse(result, message));
});

export const googleOAuthCallback = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.googleOAuthWithCode(req.body);

    const message = result.requiresPhoneVerification
      ? "Google callback processed. Phone verification is required."
      : "Google OAuth callback login successful";

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, message));
  },
);

export const googleOAuthCallbackQuery = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.googleOAuthWithCode(
      req.query as unknown as GoogleOAuthCodeInput,
    );

    const message = result.requiresPhoneVerification
      ? "Google callback processed. Phone verification is required."
      : "Google OAuth callback login successful";

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, message));
  },
);

export const verifyGooglePhoneOtp = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await authService.verifyGooglePhoneOtp(req.body);

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Google phone verification successful"),
      );
  },
);
