import dotenv from "dotenv";
import path from "path";
import type { AppConfig } from "../types/index";
import envSchema from "../validations/env.validation";

// Load env with explicit precedence: .env.local -> .env
// This keeps behavior predictable across nodemon/ts-node.
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error(
    JSON.stringify({ issues: parsedEnv.error.issues }, null, 2),
    "Invalid environment variables",
  );
  process.exit(1);
}

const env = parsedEnv.data;

if (env.NODE_ENV === "production" && env.OTP_BYPASS_ENABLED) {
  console.error("OTP bypass is NOT allowed in production");
  process.exit(1);
}

const splitCsv = (value?: string): string[] => {
  if (!value || value.trim() === "") return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

const config: AppConfig = {
  // core
  port: env.PORT,
  nodeEnv: env.NODE_ENV,
  databaseUrl: env.DATABASE_URL,

  // redis / bullmq
  redisUrl: env.REDIS_URL,
  matchingQueuePrefix: env.MATCHING_QUEUE_PREFIX,
  matchingPhase: env.MATCHING_PHASE,

  // osrm routing
  osrm: {
    baseUrl: env.OSRM_BASE_URL,
  },

  // Passed straight to app.set("trust proxy", ...). See app.ts for why the
  // default is false rather than a hard-coded hop count.
  trustProxy: env.TRUST_PROXY,

  // matching engine
  matching: {
    topN: env.MATCHING_TOP_N,
    offerTtlSeconds: env.MATCHING_OFFER_TTL_SECONDS,
    batchSize: env.MATCHING_BATCH_SIZE,
    maxBatches: env.MATCHING_MAX_BATCHES,

    // candidate lifecycle + monetization
    candidateTtlMinutes: env.MATCHING_CANDIDATE_TTL_MINUTES,
    candidateStaleMinutes: env.MATCHING_CANDIDATE_STALE_MINUTES,
    startRateLimitSeconds: env.MATCHING_START_RATE_LIMIT_SECONDS,
  },

  // jwt/auth
  jwt: {
    secret: env.JWT_SECRET,
    accessExpirationMinutes: env.JWT_ACCESS_EXPIRATION_MINUTES,
    refreshExpirationDays: env.JWT_REFRESH_EXPIRATION_DAYS,
    resetPasswordExpirationMinutes: env.JWT_RESET_PASSWORD_EXPIRATION_MINUTES,
    verifyEmailExpirationMinutes: env.JWT_VERIFY_EMAIL_EXPIRATION_MINUTES,
  },

  // otp
  otp: {
    secret: env.OTP_SECRET,
    length: env.OTP_LENGTH,
    ttlMinutes: env.OTP_TTL_MINUTES,
    maxAttempts: env.OTP_MAX_ATTEMPTS,
    providerName: env.OTP_PROVIDER_NAME,
    messagePrefix: env.OTP_MESSAGE_PREFIX,
    messagePostfix: env.OTP_MESSAGE_POSTFIX,
  },

  // mysmsehtiopia
  mySmsEthiopia: {
    apiKey: env.MYSMSETHIOPIA_API_KEY,
    baseUrl: env.MYSMSETHIOPIA_BASE_URL,
    senderName: env.MYSMSETHIOPIA_SENDER_NAME,
    maxRetries: env.MYSMS_MAX_RETRIES,
    retryDelayMs: env.MYSMS_RETRY_DELAY_MS,
  },

  // google oauth
  googleOAuth: {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
    scopes: splitCsv(env.GOOGLE_OAUTH_SCOPES),
  },

  // chapa
  chapa: {
    secretKey: env.CHAPA_SECRET_KEY,
    apiBaseUrl: env.CHAPA_API_BASE_URL || "https://api.chapa.co/v1",
    timeoutMs: env.CHAPA_TIMEOUT_MS,
    callbackBaseUrl: env.CHAPA_CALLBACK_BASE_URL,
  },

  // cors
  cors: {
    origin: env.CORS_ORIGIN,
    methods: splitCsv(env.CORS_METHODS),
    allowedHeaders: splitCsv(env.CORS_ALLOWED_HEADERS),
    exposedHeaders: splitCsv(env.CORS_EXPOSED_HEADERS),
    credentials: env.CORS_CREDENTIALS,
    maxAge: env.CORS_MAX_AGE,
    preflightContinue: false,
    optionsSuccessStatus: 204,
  },

  // runtime flags
  flags: {
    skipDb: env.SKIP_DB,
    skipXssSanitize: env.SKIP_XSS_SANITIZE,
    bypassOtp: env.OTP_BYPASS_ENABLED,
    bypassOtpCode: env.OTP_BYPASS_CODE,
  },

  // contracts / pdf storage
  contracts: {
    storagePath: env.CONTRACTS_STORAGE_PATH,
    baseUrl: env.CONTRACTS_BASE_URL,
    s3: {
      endpoint: env.SUPABASE_S3_ENDPOINT,
      region: env.SUPABASE_S3_REGION,
      accessKeyId: env.SUPABASE_S3_ACCESS_KEY_ID,
      secretAccessKey: env.SUPABASE_S3_SECRET_ACCESS_KEY,
      bucket: env.SUPABASE_S3_BUCKET,
    },
  },

  // imgbb image hosting
  imgbb: {
    apiKey: env.IMGBB_API_KEY,
  },

  // firebase
  firebase: {
    serviceAccountPath: env.FIREBASE_SERVICE_ACCOUNT_PATH,
    serviceAccountJson: env.FIREBASE_SERVICE_ACCOUNT_JSON,
  },

  // scheduled shipments
  scheduledShipment: {
    enabled: env.SCHEDULED_SHIPMENT_ENABLED,
    minHours: env.SCHEDULED_MIN_HOURS,
    emergencyFallbackHeadroomMinutes: env.EMERGENCY_FALLBACK_HEADROOM_MINUTES,
  },
};

export default config;
