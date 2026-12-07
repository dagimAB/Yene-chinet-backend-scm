export type NodeEnv = "development" | "production" | "test";

export interface CorsConfig {
  origin: string;
  methods: string[];
  allowedHeaders: string[];
  exposedHeaders?: string[];
  credentials: boolean;
  maxAge?: number;
  preflightContinue: boolean;
  optionsSuccessStatus: number;
}

export interface JwtConfig {
  secret: string;
  accessExpirationMinutes: number;
  refreshExpirationDays: number;
  resetPasswordExpirationMinutes: number;
  verifyEmailExpirationMinutes: number;
}

export interface OtpConfig {
  secret: string;
  length: number;
  ttlMinutes: number;
  maxAttempts: number;
  providerName: string;
  messagePrefix?: string;
  messagePostfix?: string;
}

export interface MySmsEthiopiaConfig {
  apiKey: string;
  baseUrl: string;
  senderName: string;
  maxRetries: number;
  retryDelayMs: number;
}

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string[];
}

export interface RuntimeFlags {
  skipDb: boolean;
  skipXssSanitize: boolean;
  bypassOtp: boolean;
  bypassOtpCode: string;
}

export interface AppConfig {
  port: string;
  nodeEnv: NodeEnv;
  databaseUrl: string;

  // redis / bullmq
  redisUrl: string;
  matchingQueuePrefix: string;

  // osrm routing
  osrm: {
    baseUrl: string;
  };

  // Express "trust proxy" setting: false, or an exact hop count.
  trustProxy: number | false;

  // matching engine
  matching: {
    topN: number;
    offerTtlSeconds: number;
    batchSize: number;
    maxBatches: number;

    candidateTtlMinutes: number;
    candidateStaleMinutes: number;
    startRateLimitSeconds: number;
  };
  matchingPhase: 'MVP' | 'V2';

  jwt: JwtConfig;
  otp: OtpConfig;
  mySmsEthiopia: MySmsEthiopiaConfig;
  googleOAuth: GoogleOAuthConfig;
  cors: CorsConfig;
  flags: RuntimeFlags;
  chapa: {
    secretKey: string;
    apiBaseUrl: string;
    timeoutMs: number;
    callbackBaseUrl?: string;
  };

  contracts: {
    storagePath: string;
    baseUrl?: string;
    s3?: {
      endpoint?: string;
      region?: string;
      accessKeyId?: string;
      secretAccessKey?: string;
      bucket?: string;
    };
  };

  // imgbb image hosting (server-side key used by the upload proxy)
  imgbb: {
    apiKey: string;
  };

  // firebase
  firebase: {
    serviceAccountPath: string;
    serviceAccountJson: string;
  };

  // scheduled shipments
  scheduledShipment: {
    enabled: boolean;
    minHours: number;
    emergencyFallbackHeadroomMinutes: number;
  };
}

export * from "./auth.types";
export * from "./driver.types";
export * from "./earnings.types";
export * from "./notification.types";
export * from "./shipment.types";
export * from "./user.types";
export * from "./user-management.types";
export * from "./vehicle.types";
export * from "./token.types";
export * from "./http.types";
export * from "./review.types";
export * from "./trip.types";
export * from "./payment.types";
