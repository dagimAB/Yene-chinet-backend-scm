import { z } from "zod";
import { ethiopianPhoneSchema, passwordSchema, optionalEmailSchema, selfRegisterRoleSchema } from "./user.validation";

const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{4,8}$/, "OTP code must be between 4 and 8 digits");

const refreshTokenSchema = z
  .string()
  .trim()
  .min(1, "Refresh token is required");

const googlePromptSchema = z.enum(["none", "consent", "select_account"]);

/**
 * Register a new user (local auth)
 */
export const registerSchema = z.object({
  body: z.object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name is too long"),
    phone: ethiopianPhoneSchema,
    email: optionalEmailSchema,
    password: passwordSchema,
    role: selfRegisterRoleSchema.default("customer"),
    companyName: z.string().trim().min(1).optional(),
    tinNumber: z.string().trim().optional(),
  }),
});

/**
 * Verify OTP for registration phone verification
 */
export const verifyRegistrationOtpSchema = z.object({
  body: z.object({
    phone: ethiopianPhoneSchema,
    code: otpCodeSchema,
    verificationId: z.string().trim().uuid("Invalid verificationId").optional(),
  }),
});

/**
 * Login with either phone or email and password
 */
export const loginSchema = z.object({
  body: z
    .object({
      phone: ethiopianPhoneSchema.optional(),
      email: optionalEmailSchema,
      password: z.string().min(1, "Password is required"),
    })
    .refine((data) => Boolean(data.phone || data.email), {
      message: "Either phone or email is required",
      path: ["phone"],
    }),
});

/**
 * Logout using refresh token
 */
export const logoutSchema = z.object({
  body: z.object({
    refreshToken: refreshTokenSchema,
  }),
});

/**
 * Refresh auth tokens using refresh token
 */
export const refreshTokensSchema = z.object({
  body: z.object({
    refreshToken: refreshTokenSchema,
  }),
});

/**
 * Request password reset by phone or email
 */
export const requestPasswordResetSchema = z.object({
  body: z
    .object({
      phone: ethiopianPhoneSchema.optional(),
      email: optionalEmailSchema,
    })
    .refine((data) => Boolean(data.phone || data.email), {
      message: "Either phone or email is required",
      path: ["phone"],
    }),
});

/**
 * Reset password using reset token
 */
export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().trim().min(1, "Reset token is required"),
    phone: ethiopianPhoneSchema.optional(),
    newPassword: passwordSchema,
  }),
});

/**
 * Google OAuth sign-in/up
 * Accepts Google ID token from client and verifies server-side.
 */
export const googleOAuthSchema = z.object({
  body: z.object({
    idToken: z.string().trim().min(1, "idToken is required"),
    phone: ethiopianPhoneSchema.optional(),
    role: selfRegisterRoleSchema.optional(),
  }),
});

/**
 * Build Google OAuth consent URL
 */
export const googleAuthUrlSchema = z.object({
  query: z.object({
    state: z.string().trim().max(2048, "state is too long").optional(),
    prompt: googlePromptSchema.optional(),
  }),
});

/**
 * Handle Google OAuth callback using authorization code (POST body variant)
 */
export const googleOAuthCallbackSchema = z.object({
  body: z.object({
    code: z.string().trim().min(1, "code is required"),
    phone: ethiopianPhoneSchema.optional(),
    role: selfRegisterRoleSchema.optional(),
  }),
});

/**
 * Handle Google OAuth callback using authorization code (GET query variant)
 */
export const googleOAuthCallbackQuerySchema = z.object({
  query: z.object({
    code: z.string().trim().min(1, "code is required"),
    state: z.string().trim().optional(),
    scope: z.string().trim().optional(),
    prompt: z.string().trim().optional(),
    phone: ethiopianPhoneSchema.optional(),
    role: selfRegisterRoleSchema.optional(),
  }),
});

/**
 * Verify OTP for phone provided during Google OAuth flow
 */
export const verifyGooglePhoneOtpSchema = z.object({
  body: z.object({
    phone: ethiopianPhoneSchema,
    code: otpCodeSchema,
    verificationId: z.string().trim().uuid("Invalid verificationId").optional(),
  }),
});

// Internal types inferred from Zod (no longer exported to avoid redundancy with src/types)
type RegisterInput = z.infer<typeof registerSchema>["body"];
type VerifyRegistrationOtpInput = z.infer<
  typeof verifyRegistrationOtpSchema
>["body"];
type LoginInput = z.infer<typeof loginSchema>["body"];
type LogoutInput = z.infer<typeof logoutSchema>["body"];
type RefreshTokensInput = z.infer<typeof refreshTokensSchema>["body"];
type RequestPasswordResetInput = z.infer<
  typeof requestPasswordResetSchema
>["body"];
type ResetPasswordInput = z.infer<typeof resetPasswordSchema>["body"];
type GoogleOAuthInput = z.infer<typeof googleOAuthSchema>["body"];
type GoogleAuthUrlInput = z.infer<typeof googleAuthUrlSchema>["query"];
type GoogleOAuthCallbackInput = z.infer<
  typeof googleOAuthCallbackSchema
>["body"];
type GoogleOAuthCallbackQueryInput = z.infer<
  typeof googleOAuthCallbackQuerySchema
>["query"];
type VerifyGooglePhoneOtpInput = z.infer<
  typeof verifyGooglePhoneOtpSchema
>["body"];
