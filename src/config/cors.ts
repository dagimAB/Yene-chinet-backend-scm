import cors, { type CorsOptions } from "cors";
import config from "./config";
import logger from "./logger";

type OriginValue = "*" | string | string[];

const splitCsv = (value?: string): string[] => {
  if (!value) return [];
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
};

const allowedOrigins = config.cors.origin;
const allowAll = allowedOrigins === "*";

// Wildcard origin + credentials lets any site make credentialed requests — never in production.
if (allowAll && config.cors.credentials) {
  if (config.nodeEnv === "production") {
    throw new Error(
      "CORS misconfiguration: CORS_ORIGIN='*' cannot be combined with CORS_CREDENTIALS=true in production. Set explicit origins.",
    );
  }
  logger.warn("CORS_ORIGIN='*' with credentials enabled — set explicit origins before deploying");
}
const originList = Array.isArray(allowedOrigins) 
  ? allowedOrigins 
  : (allowedOrigins === "*" ? [] : allowedOrigins.split(",").map(o => o.trim()));

const corsOptions: CorsOptions = {
  credentials: config.cors.credentials,
  methods: config.cors.methods,
  allowedHeaders: config.cors.allowedHeaders,
  exposedHeaders: config.cors.exposedHeaders,
  maxAge: config.cors.maxAge ?? 86400,
  optionsSuccessStatus: config.cors.optionsSuccessStatus,
  preflightContinue: config.cors.preflightContinue,
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (allowAll) return callback(null, true);

    const isAllowed = originList.includes(origin);
    if (isAllowed) return callback(null, true);

    logger.warn(
      {
        origin,
        allowedOrigins,
      },
      "Blocked by CORS policy",
    );

    return callback(new Error("Not allowed by CORS"));
  },
};

const corsMiddleware = cors(corsOptions);
const corsPreflightMiddleware = cors(corsOptions);

export { corsOptions, corsPreflightMiddleware, allowedOrigins };
export default corsMiddleware;
