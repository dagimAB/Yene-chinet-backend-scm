import express, { json, urlencoded } from "express";
import type { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import helmet from "helmet";
import path from "path";
import prisma from "./config/prisma";
import config from "./config/config";
import { errorConverter, errorHandler } from "./middlewares/error";
import { verifyToken } from "./services/token.service";
import { tokenTypes } from "./config/token";
import CustomError from "./utils/customError";
import httpStatus from "http-status";
import logger from "./config/logger";
import * as morgan from "./config/morgan";
import corsMiddleware from "./config/cors";
import routes from "./routes";
import docsRoute from "./routes/docs.route";
import { internalMatchingRoutes } from "./modules/driver-matching-engine";
import { globalRateLimiter } from "./middlewares/rateLimiter";

const app = express();

// `trust proxy` controls how Express derives req.ip from X-Forwarded-For, which
// every IP-keyed rate limiter depends on.
//
// - false: ignore X-Forwarded-For entirely. Correct default when nothing sits in
//   front of the app, and safe against header spoofing.
// - a number N: trust exactly N hops, taking the Nth address from the right.
//   Use this ONLY when the deployment is known to sit behind exactly N proxies.
//
// An unconditional value of 1 is unsafe: if the app is ever exposed directly,
// clients can send their own X-Forwarded-For and rotate a fake IP per request to
// defeat every limiter. Hence TRUST_PROXY is explicit and defaults to false.
app.set("trust proxy", config.trustProxy);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "default-src": ["'self'", "cdn.jsdelivr.net", "unpkg.com"],
        "script-src": [
          "'self'",
          "'unsafe-inline'",
          "'unsafe-eval'",
          "cdn.jsdelivr.net",
          "unpkg.com",
        ],
        "style-src": [
          "'self'",
          "'unsafe-inline'",
          "cdn.jsdelivr.net",
          "fonts.googleapis.com",
          "unpkg.com",
        ],
        "font-src": ["'self'", "fonts.gstatic.com", "cdn.jsdelivr.net", "data:"],
        "img-src": ["'self'", "data:", "cdn.jsdelivr.net", "https:"],
        "connect-src": ["'self'", "cdn.jsdelivr.net", "https:", "http:"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);

// CORS middleware handles preflight requests automatically.
app.use(corsMiddleware);

app.use(json({
  verify: (req, _res, buf) => {
    (req as any).rawBody = buf.toString();
  },
}));
app.use(urlencoded({ extended: true }));

app.use(morgan.successHandler);
app.use(morgan.errorHandler);

// Coarse per-IP safety net against request floods; route-specific limits still apply.
app.use(globalRateLimiter);

// Serve contract PDFs — requires authentication (Bearer token or ?token= query param for mobile external opens).
app.use(
  "/contracts",
  async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token =
        extractBearerTokenSafe(req.headers.authorization) ||
        (req.query.token as string | undefined);

      if (!token) {
        throw new CustomError(httpStatus.UNAUTHORIZED, "Authentication required");
      }

      const tokenRecord = await verifyToken(token, tokenTypes.ACCESS);
      const user = await prisma.user.findFirst({
        where: { id: tokenRecord.userId, deletedAt: null },
        select: { id: true, role: true },
      });

      if (!user) {
        throw new CustomError(httpStatus.UNAUTHORIZED, "User not found");
      }

      // Token may arrive via query string — keep it out of referrer headers.
      _res.setHeader("Referrer-Policy", "no-referrer");
      (req as any).user = { id: user.id, role: user.role };
      next();
    } catch (err) {
      if (
        err instanceof CustomError ||
        (err as Error)?.name === "JsonWebTokenError" ||
        (err as Error)?.name === "TokenExpiredError"
      ) {
        _res.status(httpStatus.UNAUTHORIZED).json({
          code: httpStatus.UNAUTHORIZED,
          message: "Authentication required to access this contract",
        });
        return;
      }
      next(err);
    }
  },
  express.static(path.resolve(process.cwd(), "public", "contracts")),
);

const extractBearerTokenSafe = (authorizationHeader?: string): string | null => {
  if (!authorizationHeader) return null;
  const [scheme, token] = authorizationHeader.trim().split(/\s+/);
  if (scheme !== "Bearer" || !token) return null;
  return token;
};

app.get("/", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    message: "Yene-chinet API is running",
    docs: "/docs",
  });
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok" });
});

// Serve interactive Scalar API docs & OpenAPI specification
app.use("/docs", docsRoute);
app.use("/reference", docsRoute);
app.use("/api/docs", docsRoute);
app.use("/api/reference", docsRoute);

// Mount versioned API routes before 404 handler
app.use("/api", routes);

const requireInternalSecret = (req: Request, _res: Response, next: NextFunction) => {
  const secret = req.headers["x-internal-secret"];
  const expectedSecret = process.env.INTERNAL_API_SECRET;

  // Fail closed in every environment — no hard-coded dev fallback.
  if (!expectedSecret) {
    logger.error("INTERNAL_API_SECRET is not configured");
    next(new CustomError(httpStatus.INTERNAL_SERVER_ERROR, "Server misconfiguration: INTERNAL_API_SECRET is missing"));
    return;
  }

  const providedBuf = Buffer.from(typeof secret === "string" ? secret : "");
  const expectedBuf = Buffer.from(expectedSecret);
  const isValid =
    providedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(providedBuf, expectedBuf);

  if (!isValid) {
    next(new CustomError(httpStatus.FORBIDDEN, "Forbidden: Invalid internal secret"));
    return;
  }
  next();
};

// Internal (workers only)
app.use("/internal", requireInternalSecret, internalMatchingRoutes);

app.use((_req: Request, _res: Response, next: NextFunction) => {
  next(new CustomError(httpStatus.NOT_FOUND, "Not Found"));
});

app.use(errorConverter);
app.use(errorHandler);

export default app;
