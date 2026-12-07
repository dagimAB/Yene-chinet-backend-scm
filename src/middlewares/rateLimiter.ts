import type { Request, Response, NextFunction } from "express";
import httpStatus from "http-status";
import logger from "../config/logger";

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const otpRateLimits = new Map<string, RateLimitEntry>();

const OTP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const OTP_MAX_REQUESTS = 3;

// Every limiter store must be registered here so expired keys get evicted.
const allStores: Map<string, RateLimitEntry>[] = [otpRateLimits];

const cleanupExpiredEntries = (): void => {
  const now = Date.now();
  for (const store of allStores) {
    for (const [key, entry] of store) {
      if (entry.resetAt < now) {
        store.delete(key);
      }
    }
  }
};

setInterval(cleanupExpiredEntries, 60 * 1000).unref();

export const otpRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const clientId = req.ip || "unknown";
  const phone = typeof req.body === "object" && req.body?.phone
    ? String(req.body.phone)
    : "";

  const key = phone ? `${clientId}:${phone}` : clientId;

  const now = Date.now();
  let entry = otpRateLimits.get(key);

  if (!entry || entry.resetAt < now) {
    entry = {
      count: 0,
      resetAt: now + OTP_RATE_LIMIT_WINDOW_MS,
    };
    otpRateLimits.set(key, entry);
  }

  entry.count += 1;

  const remaining = Math.max(0, OTP_MAX_REQUESTS - entry.count);
  const resetAtSeconds = Math.ceil((entry.resetAt - now) / 1000);

  res.setHeader("X-RateLimit-Limit", OTP_MAX_REQUESTS);
  res.setHeader("X-RateLimit-Remaining", remaining);
  res.setHeader("X-RateLimit-Reset", resetAtSeconds);

  if (entry.count > OTP_MAX_REQUESTS) {
    logger.warn(
      { clientId, phone, count: entry.count, windowMs: OTP_RATE_LIMIT_WINDOW_MS },
      "OTP rate limit exceeded",
    );
    return res.status(httpStatus.TOO_MANY_REQUESTS).json({
      error: true,
      code: httpStatus.TOO_MANY_REQUESTS,
      message: "Too many OTP requests. Please try again later.",
    });
  }

  next();
};

export const verifyRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const clientId = req.ip || "unknown";
  const phone = typeof req.body === "object" && req.body?.phone
    ? String(req.body.phone)
    : "";

  // Scope by IP + phone: a phone-only key would let an attacker lock out a
  // victim's OTP verification by spamming their number from anywhere.
  const key = `verify:${clientId}:${phone}`;
  const now = Date.now();

  const VERIFY_RATE_LIMIT_WINDOW_MS = 60 * 1000;
  const VERIFY_MAX_REQUESTS = 3;

  let entry = otpRateLimits.get(key);

  if (!entry || entry.resetAt < now) {
    entry = {
      count: 0,
      resetAt: now + VERIFY_RATE_LIMIT_WINDOW_MS,
    };
    otpRateLimits.set(key, entry);
  }

  entry.count += 1;

  const remaining = Math.max(0, VERIFY_MAX_REQUESTS - entry.count);
  const resetAtSeconds = Math.ceil((entry.resetAt - now) / 1000);

  res.setHeader("X-RateLimit-Limit", VERIFY_MAX_REQUESTS);
  res.setHeader("X-RateLimit-Remaining", remaining);
  res.setHeader("X-RateLimit-Reset", resetAtSeconds);

  if (entry.count > VERIFY_MAX_REQUESTS) {
    logger.warn(
      { clientId, phone, count: entry.count },
      "OTP verification rate limit exceeded",
    );
    return res.status(httpStatus.TOO_MANY_REQUESTS).json({
      error: true,
      code: httpStatus.TOO_MANY_REQUESTS,
      message: "Too many verification attempts. Please try again later.",
    });
  }

  next();
};

// Login attempt limiter: limit wrong credential submissions per identifier (phone/email/IP)
const loginAttempts = new Map<string, RateLimitEntry>();
allStores.push(loginAttempts);
const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_ATTEMPTS = 5;

export const loginRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const clientId = req.ip || "unknown";
  const identifier = typeof req.body === "object"
    ? (req.body?.phone ? String(req.body.phone) : req.body?.email ? String(req.body.email) : "")
    : "";

  const key = identifier ? `${clientId}:${identifier}` : clientId;

  const now = Date.now();
  let entry = loginAttempts.get(key);

  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + LOGIN_ATTEMPT_WINDOW_MS };
    loginAttempts.set(key, entry);
  }

  const remaining = Math.max(0, LOGIN_MAX_ATTEMPTS - entry.count);
  const resetAtSeconds = Math.ceil((entry.resetAt - now) / 1000);

  res.setHeader("X-RateLimit-Limit", LOGIN_MAX_ATTEMPTS);
  res.setHeader("X-RateLimit-Remaining", remaining);
  res.setHeader("X-RateLimit-Reset", resetAtSeconds);

  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    logger.warn({ clientId, identifier, count: entry.count }, "Login attempt rate limit exceeded");
    return res.status(429).json({
      error: true,
      code: 429,
      message: "Too many failed login attempts. Please try again later.",
    });
  }

  // Only failed attempts consume quota, so legitimate repeat logins are never blocked.
  const activeEntry = entry;
  res.on("finish", () => {
    if (res.statusCode >= 400) {
      activeEntry.count += 1;
    }
  });

  next();
};

// Discovery-map (C-11) poll limiter: bounds how often a single authenticated
// user may fetch nearby driver coordinates, deterring fine-grained movement
// surveillance / scraping via rapid polling. Keyed by user id when available.
const nearbyRateLimits = new Map<string, RateLimitEntry>();
allStores.push(nearbyRateLimits);
const NEARBY_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const NEARBY_MAX_REQUESTS = 15;

export const nearbyDriversRateLimiter = (req: Request, res: Response, next: NextFunction) => {
  const userId = (req as any).user?.id ? String((req as any).user.id) : "";
  const key = userId || req.ip || "unknown";

  const now = Date.now();
  let entry = nearbyRateLimits.get(key);

  if (!entry || entry.resetAt < now) {
    entry = { count: 0, resetAt: now + NEARBY_RATE_LIMIT_WINDOW_MS };
    nearbyRateLimits.set(key, entry);
  }

  entry.count += 1;

  const remaining = Math.max(0, NEARBY_MAX_REQUESTS - entry.count);
  const resetAtSeconds = Math.ceil((entry.resetAt - now) / 1000);
  res.setHeader("X-RateLimit-Limit", NEARBY_MAX_REQUESTS);
  res.setHeader("X-RateLimit-Remaining", remaining);
  res.setHeader("X-RateLimit-Reset", resetAtSeconds);

  if (entry.count > NEARBY_MAX_REQUESTS) {
    logger.warn({ userId, count: entry.count }, "Nearby drivers rate limit exceeded");
    return res.status(httpStatus.TOO_MANY_REQUESTS).json({
      error: true,
      code: httpStatus.TOO_MANY_REQUESTS,
      message: "Too many requests. Please try again later.",
    });
  }

  next();
};

const fixedWindowLimiter = (options: {
  store: Map<string, RateLimitEntry>;
  windowMs: number;
  max: number;
  name: string;
  message: string;
  keyGenerator: (req: Request) => string;
  // When set, exceeding `max` bans the key for this duration instead of just one window.
  banDurationMs?: number;
}) => {
  allStores.push(options.store);

  const banStore = new Map<string, RateLimitEntry>();
  allStores.push(banStore);

  return (req: Request, res: Response, next: NextFunction) => {
    const key = options.keyGenerator(req);
    const now = Date.now();

    const ban = banStore.get(key);
    if (ban && ban.resetAt > now) {
      res.setHeader("Retry-After", Math.ceil((ban.resetAt - now) / 1000));
      return res.status(httpStatus.TOO_MANY_REQUESTS).json({
        error: true,
        code: httpStatus.TOO_MANY_REQUESTS,
        message: "Access temporarily blocked due to excessive requests. Try again later.",
      });
    }

    let entry = options.store.get(key);
    if (!entry || entry.resetAt < now) {
      entry = { count: 0, resetAt: now + options.windowMs };
      options.store.set(key, entry);
    }

    entry.count += 1;

    res.setHeader("X-RateLimit-Limit", options.max);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, options.max - entry.count));
    res.setHeader("X-RateLimit-Reset", Math.ceil((entry.resetAt - now) / 1000));

    if (entry.count > options.max) {
      if (options.banDurationMs) {
        banStore.set(key, { count: 1, resetAt: now + options.banDurationMs });
        logger.warn(
          { key, count: entry.count, banHours: options.banDurationMs / 3_600_000 },
          `${options.name} rate limit exceeded — key banned`,
        );
      } else {
        logger.warn({ key, count: entry.count }, `${options.name} rate limit exceeded`);
      }
      return res.status(httpStatus.TOO_MANY_REQUESTS).json({
        error: true,
        code: httpStatus.TOO_MANY_REQUESTS,
        message: options.message,
      });
    }

    next();
  };
};

// Password reset requests trigger SMS sends — keep this tight to cap SMS spend abuse.
export const passwordResetRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 15 * 60 * 1000,
  max: 3,
  name: "Password reset",
  message: "Too many password reset requests. Please try again later.",
  keyGenerator: (req) => {
    const identifier = typeof req.body === "object"
      ? String(req.body?.phone ?? req.body?.email ?? "")
      : "";
    return `pwreset:${req.ip || "unknown"}:${identifier}`;
  },
});

export const refreshTokenRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 15 * 60 * 1000,
  max: 30,
  name: "Token refresh",
  message: "Too many token refresh attempts. Please try again later.",
  keyGenerator: (req) => `refresh:${req.ip || "unknown"}`,
});

// Coarse per-IP flood protection applied to the whole app; volumetric DDoS
// still needs edge protection (CDN / nginx limit_req) in front of Node.
// Exceeding the window budget bans the IP for 24h (in-memory — clears on restart).
export const globalRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 60 * 1000,
  max: 300,
  name: "Global",
  message: "Too many requests. Please slow down.",
  keyGenerator: (req) => `global:${req.ip || "unknown"}`,
  banDurationMs: 24 * 60 * 60 * 1000,
});

// Authenticated image uploads via the ImgBB proxy: bounds how many images an
// account can push so a stolen client key can't be abused as an open proxy.
export const imgbbUploadRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 15 * 60 * 1000,
  max: 20,
  name: "Image upload",
  message: "Too many image uploads. Please try again later.",
  keyGenerator: (req) => {
    const userId = (req as any).user?.id ? String((req as any).user.id) : "";
    return `imgbb:${userId || req.ip || "unknown"}`;
  },
});

// Trip route lookups fan out to an external OSRM instance, so they are bounded
// per user. Map UIs poll this endpoint while a vehicle is moving, hence a
// window that tolerates a normal refresh cadence but stops sustained abuse.
export const tripRouteRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 60 * 1000,
  max: 60,
  name: "Trip route lookup",
  message: "Too many route requests. Please slow down.",
  keyGenerator: (req) => {
    const userId = (req as any).user?.id ? String((req as any).user.id) : "";
    return `triproute:${userId || req.ip || "unknown"}`;
  },
});

// The public pricing catalog is read by both apps before sign-in and is safe
// to cache, but unbounded scraping is still undesirable.
export const pricingCatalogRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 60 * 1000,
  max: 120,
  name: "Pricing catalog",
  message: "Too many catalog requests. Please slow down.",
  keyGenerator: (req) => `pricingcatalog:${req.ip || "unknown"}`,
});

// Public quoting is CPU-bound and unauthenticated, so bound it per IP.
export const pricingQuoteRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 60 * 1000,
  max: 60,
  name: "Pricing quote",
  message: "Too many quote requests. Please slow down.",
  keyGenerator: (req) => `pricingquote:${req.ip || "unknown"}`,
});

// Presigned photo upload URLs bypass the API entirely once issued, so the URL
// minting endpoint itself must be bounded per account or storage can be filled.
export const presignedPhotoRateLimiter = fixedWindowLimiter({
  store: new Map(),
  windowMs: 15 * 60 * 1000,
  max: 30,
  name: "Presigned photo upload",
  message: "Too many upload URLs requested. Please try again later.",
  keyGenerator: (req) => {
    const userId = (req as any).user?.id ? String((req as any).user.id) : "";
    return `presign:${userId || req.ip || "unknown"}`;
  },
});
