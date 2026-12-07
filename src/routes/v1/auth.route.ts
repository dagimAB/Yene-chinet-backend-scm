import { Router } from "express";
import {
  register,
  verifyRegistrationOtp,
  login,
  logout,
  refreshTokens,
  requestPasswordReset,
  resetPassword,
  getGoogleAuthUrl,
  googleOAuth,
  googleOAuthCallback,
  googleOAuthCallbackQuery,
  verifyGooglePhoneOtp,
} from "../../controllers/auth.controller";
import { validate } from "../../middlewares/validation";
import {
  otpRateLimiter,
  verifyRateLimiter,
  loginRateLimiter,
  passwordResetRateLimiter,
  refreshTokenRateLimiter,
} from "../../middlewares/rateLimiter";
import {
  registerSchema,
  verifyRegistrationOtpSchema,
  loginSchema,
  logoutSchema,
  refreshTokensSchema,
  requestPasswordResetSchema,
  resetPasswordSchema,
  googleAuthUrlSchema,
  googleOAuthSchema,
  googleOAuthCallbackSchema,
  googleOAuthCallbackQuerySchema,
  verifyGooglePhoneOtpSchema,
} from "../../validations/auth.validation";

const router = Router();

/**
 * @route   POST /v1/auth/register
 * @desc    Register a new user and send OTP for phone verification
 * @access  Public
 */
router.post("/register", otpRateLimiter, validate(registerSchema), register);

/**
 * @route   POST /v1/auth/verify-otp
 * @desc    Verify registration OTP sent to Ethiopian phone number.
 *          On success, issues access + refresh tokens.
 * @access  Public
 */
router.post(
  "/verify-otp",
  verifyRateLimiter,
  validate(verifyRegistrationOtpSchema),
  verifyRegistrationOtp,
);

/**
 * @route   POST /v1/auth/login
 * @desc    Login with phone/email + password and issue access/refresh tokens
 * @access  Public
 */
router.post("/login", loginRateLimiter, validate(loginSchema), login);

/**
 * @route   POST /v1/auth/logout
 * @desc    Logout by invalidating refresh token in DB
 * @access  Public
 */
router.post("/logout", validate(logoutSchema), logout);

/**
 * @route   POST /v1/auth/refresh-tokens
 * @desc    Refresh access/refresh tokens using refresh token
 * @access  Public
 */
router.post("/refresh-tokens", refreshTokenRateLimiter, validate(refreshTokensSchema), refreshTokens);

/**
 * @route   POST /v1/auth/forgot-password
 * @desc    Request password reset using phone/email
 * @access  Public
 */
router.post(
  "/forgot-password",
  passwordResetRateLimiter,
  validate(requestPasswordResetSchema),
  requestPasswordReset,
);

/**
 * @route   POST /v1/auth/reset-password
 * @desc    Reset password using reset token
 * @access  Public
 */
router.post("/reset-password", passwordResetRateLimiter, validate(resetPasswordSchema), resetPassword);

/**
 * @route   GET /v1/auth/google/url
 * @desc    Build Google OAuth consent URL
 * @access  Public
 */
router.get("/google/url", validate(googleAuthUrlSchema), getGoogleAuthUrl);

/**
 * @route   POST /v1/auth/google
 * @desc    Google sign-in/up using ID token; requests phone verification when needed
 * @access  Public
 */
router.post("/google", validate(googleOAuthSchema), googleOAuth);

/**
 * @route   GET /v1/auth/google/callback
 * @desc    Google OAuth callback (query code variant)
 * @access  Public
 */
router.get(
  "/google/callback",
  validate(googleOAuthCallbackQuerySchema),
  googleOAuthCallbackQuery,
);

/**
 * @route   POST /v1/auth/google/callback
 * @desc    Google OAuth callback (body code variant)
 * @access  Public
 */
router.post(
  "/google/callback",
  validate(googleOAuthCallbackSchema),
  googleOAuthCallback,
);

/**
 * @route   POST /v1/auth/google/verify-phone
 * @desc    Verify OTP for phone added during Google OAuth flow.
 *          On success, issues access + refresh tokens.
 * @access  Public
 */
router.post(
  "/google/verify-phone",
  verifyRateLimiter,
  validate(verifyGooglePhoneOtpSchema),
  verifyGooglePhoneOtp,
);

export default router;
