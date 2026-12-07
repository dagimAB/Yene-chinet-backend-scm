import { z } from "zod";

const toBoolean = (value: string): boolean =>
  value.toLowerCase() === "true" || value === "1";

const toNumberOrDefault =
  (defaultValue: number) =>
    (value?: string): number => {
      if (!value || value.trim() === "") return defaultValue;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : defaultValue;
    };

const optionalUrlString = z
  .string()
  .optional()
  .default("")
  .refine((value) => {
    if (!value || value.trim() === "") return true;
    try {
      new URL(value);
      return true;
    } catch {
      return false;
    }
  }, "Must be a valid URL");

const envSchema = z.object({
  // Core app
  PORT: z.string().default("5000"),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DIRECT_URL: z.string().optional(),

  // Redis / BullMQ
  REDIS_URL: z.string().min(1, "REDIS_URL is required"),
  MATCHING_QUEUE_PREFIX: z.string().default("matching"),

  // Reverse-proxy trust for req.ip / X-Forwarded-For (see app.ts).
  // false  -> ignore X-Forwarded-For (correct when nothing is in front of us)
  // <int>  -> trust exactly that many hops, e.g. 1 behind a single Render/nginx proxy
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((value) => {
      if (!value || value.trim() === "" || value.trim().toLowerCase() === "false") {
        return false as const;
      }
      if (value.trim().toLowerCase() === "true") {
        // "true" is ambiguous (hop count? blind trust?) — fail closed to false.
        return false as const;
      }
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 10) {
        // Invalid hop count would silently weaken every IP-based rate limiter.
        return false as const;
      }
      return parsed as number | false;
    }),

  // OSRM routing
  OSRM_BASE_URL: z.string().url().default("https://router.project-osrm.org"),
  MATCHING_PHASE: z.enum(["MVP", "V2"]).default("MVP"),

  // Matching engine knobs
  MATCHING_TOP_N: z.string().optional().transform(toNumberOrDefault(8)),
  MATCHING_OFFER_TTL_SECONDS: z
    .string()
    .optional()
    .transform(toNumberOrDefault(90)),
  MATCHING_BATCH_SIZE: z.string().optional().transform(toNumberOrDefault(25)),
  MATCHING_MAX_BATCHES: z.string().optional().transform(toNumberOrDefault(6)),

  // Candidate lifecycle + monetization
  MATCHING_CANDIDATE_TTL_MINUTES: z
    .string()
    .optional()
    .transform(toNumberOrDefault(10)),
  MATCHING_CANDIDATE_STALE_MINUTES: z
    .string()
    .optional()
    .transform(toNumberOrDefault(15)),
  MATCHING_START_RATE_LIMIT_SECONDS: z
    .string()
    .optional()
    .transform(toNumberOrDefault(20)),

  // Runtime flags
  SKIP_DB: z
    .string()
    .optional()
    .transform((value) => (value ? toBoolean(value) : false)),
  SKIP_XSS_SANITIZE: z
    .string()
    .optional()
    .transform((value) => (value ? toBoolean(value) : false)),
  OTP_BYPASS_ENABLED: z
    .string()
    .optional()
    .transform((value) => (value ? toBoolean(value) : false)),
  OTP_BYPASS_CODE: z.string().default(""),

  // Internal (workers only) — fail-closed at request time when absent
  INTERNAL_API_SECRET: z
    .string()
    .optional()
    .default("")
    .refine(
      (value) => value === "" || value.length >= 32,
      "INTERNAL_API_SECRET must be at least 32 characters when set",
    ),

  // JWT
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_ACCESS_EXPIRATION_MINUTES: z
    .string()
    .optional()
    .transform(toNumberOrDefault(15)),
  JWT_REFRESH_EXPIRATION_DAYS: z
    .string()
    .optional()
    .transform(toNumberOrDefault(30)),
  JWT_RESET_PASSWORD_EXPIRATION_MINUTES: z
    .string()
    .optional()
    .transform(toNumberOrDefault(10)),
  JWT_VERIFY_EMAIL_EXPIRATION_MINUTES: z
    .string()
    .optional()
    .transform(toNumberOrDefault(60)),

  // OTP
  OTP_SECRET: z.string().min(32, "OTP_SECRET must be at least 32 characters"),
  OTP_LENGTH: z.string().optional().transform(toNumberOrDefault(6)),
  OTP_TTL_MINUTES: z.string().optional().transform(toNumberOrDefault(5)),
  OTP_MAX_ATTEMPTS: z.string().optional().transform(toNumberOrDefault(3)),
  OTP_PROVIDER_NAME: z.string().default("mysmsethiopia"),
  OTP_MESSAGE_PREFIX: z.string().optional(),
  OTP_MESSAGE_POSTFIX: z.string().optional(),

  // mySMSEthiopia
  MYSMSETHIOPIA_API_KEY: z.string().min(1, "MYSMSETHIOPIA_API_KEY is required"),
  MYSMSETHIOPIA_BASE_URL: z
    .string()
    .url()
    .default("https://smsethiopia.et/api"),
  MYSMSETHIOPIA_SENDER_NAME: z.string().default("mySMSEthiopia"),
  MYSMS_MAX_RETRIES: z.string().optional().transform(toNumberOrDefault(3)),
  MYSMS_RETRY_DELAY_MS: z
    .string()
    .optional()
    .transform(toNumberOrDefault(1000)),

  // Google OAuth
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
  GOOGLE_REDIRECT_URI: optionalUrlString,
  GOOGLE_OAUTH_SCOPES: z.string().default("openid,email,profile"),

  // Chapa
  CHAPA_SECRET_KEY: z.string().min(1, "CHAPA_SECRET_KEY is required"),
  CHAPA_TIMEOUT_MS: z
    .string()
    .optional()
    .transform(toNumberOrDefault(15000)),
  CHAPA_API_BASE_URL: z.string().url().optional(),
  CHAPA_CALLBACK_BASE_URL: z.string().url().optional(),

  // CORS
  CORS_ORIGIN: z.string().default("*"),
  CORS_METHODS: z.string().default("GET,HEAD,PUT,PATCH,POST,DELETE"),
  CORS_ALLOWED_HEADERS: z.string().default("Content-Type,Authorization"),
  CORS_EXPOSED_HEADERS: z.string().optional(),
  CORS_CREDENTIALS: z
    .string()
    .optional()
    .transform((value) => (value ? toBoolean(value) : false)),
  CORS_MAX_AGE: z
    .string()
    .optional()
    .transform((value) => {
      if (!value || value.trim() === "") return undefined;
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : undefined;
    }),
  // Contracts / PDF storage
  CONTRACTS_STORAGE_PATH: z.string().default("public/contracts"),
  CONTRACTS_BASE_URL: optionalUrlString,
  // Supabase S3 (optional) - server-side credentials
  SUPABASE_S3_ENDPOINT: optionalUrlString,
  SUPABASE_S3_REGION: z.string().optional().default(""),
  SUPABASE_S3_ACCESS_KEY_ID: z.string().optional().default(""),
  SUPABASE_S3_SECRET_ACCESS_KEY: z.string().optional().default(""),
  SUPABASE_S3_BUCKET: z.string().optional().default(""),

  // Image hosting (ImgBB) - server-side key used by the upload proxy
  IMGBB_API_KEY: z.string().min(1, "IMGBB_API_KEY is required"),

  // Scheduled shipments
  SCHEDULED_SHIPMENT_ENABLED: z
    .string()
    .optional()
    .transform((value) => (value ? toBoolean(value) : false)),
  SCHEDULED_MIN_HOURS: z
    .string()
    .optional()
    .transform(toNumberOrDefault(3)),
  EMERGENCY_FALLBACK_HEADROOM_MINUTES: z
    .string()
    .optional()
    .transform(toNumberOrDefault(30)),

  // Firebase Cloud Messaging
  FIREBASE_SERVICE_ACCOUNT_PATH: z.string().optional().default(""),
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().optional().default(""),
});

export type Env = z.infer<typeof envSchema>;

export default envSchema;
