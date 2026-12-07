import crypto from "crypto";
import axios from "axios";
import config from "../config/config";
import logger from "../config/logger";

import {
  UserRole,
  OtpPayload,
  TokenPair,
  MySmsEthiopiaSendResponse,
} from "../types";

export const OTP_PURPOSE_REGISTER_PHONE_VERIFY =
  "register_phone_verify" as const;

/* -------------------------------------------------------------------------- */
/*                                 Constants                                  */
/* -------------------------------------------------------------------------- */

const OTP_SECRET = config.otp.secret;

export const OTP_PROVIDER_NAME = config.otp.providerName;

export const OTP_LENGTH = config.otp.length;

export const OTP_TTL_MINUTES = config.otp.ttlMinutes;

export const OTP_MAX_ATTEMPTS = config.otp.maxAttempts;

/**
 * mySMSEthiopia envs (set in .env):
 * - MYSMSETHIOPIA_API_KEY=...
 * - MYSMSETHIOPIA_BASE_URL=https://smsethiopia.et/api
 * - MYSMSETHIOPIA_SENDER_NAME=...
 */
const MYSMSETHIOPIA_API_KEY = config.mySmsEthiopia.apiKey;
const MYSMSETHIOPIA_BASE_URL = config.mySmsEthiopia.baseUrl;
const MYSMSETHIOPIA_SENDER_NAME = config.mySmsEthiopia.senderName;

const DEFAULT_OTP_PREFIX = "Your verification code is: ";
const DEFAULT_OTP_POSTFIX = ". This code expires in 5 minutes.";

const getOtpMessage = (code: string): string => {
  const prefix = config.otp.messagePrefix || DEFAULT_OTP_PREFIX;
  const postfix = config.otp.messagePostfix || DEFAULT_OTP_POSTFIX;
  return `${prefix}${code}${postfix}`;
};

const getRetryConfig = () => ({
  maxRetries: config.mySmsEthiopia.maxRetries,
  initialDelayMs: config.mySmsEthiopia.retryDelayMs,
});

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const calculateDelay = (attempt: number, initialDelayMs: number): number => {
  return initialDelayMs * Math.pow(2, attempt - 1);
};

const withRetry = async <T>(
  fn: () => Promise<T>,
  retries: number,
  initialDelayMs: number,
): Promise<T> => {
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (attempt < retries) {
        const delay = calculateDelay(attempt, initialDelayMs);
        logger.warn(
          {
            attempt,
            retries,
            delayMs: delay,
            error: lastError.message,
          },
          "Yene Chinet API call failed, retrying...",
        );
        await sleep(delay);
      }
    }
  }

  throw lastError || new Error("Max retries exceeded");
};

/* -------------------------------------------------------------------------- */
/*                              Phone / Identity                              */
/* -------------------------------------------------------------------------- */

/**
 * Ethiopian phone formats accepted:
 * - +2519XXXXXXXX
 * - 2519XXXXXXXX
 * - 09XXXXXXXX
 * - 9XXXXXXXX
 */
export const ETHIOPIAN_PHONE_REGEX = /^(?:\+251|251|0)?9\d{8}$/;

export const sanitizeEmail = (email?: string): string | undefined => {
  if (!email) return undefined;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length ? trimmed : undefined;
};



export const normalizeEthiopianPhone = (rawPhone: string): string => {
  const normalized = rawPhone.replace(/[\s-]/g, "");

  if (!ETHIOPIAN_PHONE_REGEX.test(normalized)) {
    throw new Error(
      "Invalid Ethiopian phone number. Use +2519XXXXXXXX or 09XXXXXXXX.",
    );
  }

  if (normalized.startsWith("+251")) return normalized;
  if (normalized.startsWith("251")) return `+${normalized}`;
  if (normalized.startsWith("09")) return `+251${normalized.slice(1)}`;
  if (normalized.startsWith("9")) return `+251${normalized}`;

  return normalized;
};

/* -------------------------------------------------------------------------- */
/*                             OTP local utilities                             */
/* -------------------------------------------------------------------------- */

export const generateOtpCode = (length = OTP_LENGTH): string => {
  const digits = "0123456789";
  let otp = "";

  for (let i = 0; i < length; i++) {
    const index = crypto.randomInt(0, digits.length);
    otp += digits[index];
  }

  return otp;
};

export const hashOtp = (code: string): string => {
  return crypto.createHmac("sha256", OTP_SECRET).update(code).digest("hex");
};

export const nowPlusMinutes = (minutes: number): Date => {
  return new Date(Date.now() + minutes * 60 * 1000);
};

export const maskOtpForLogs = (otp: string): string => {
  if (!otp || otp.length < 2) return "******";
  return `${otp.slice(0, 2)}****`;
};

export const assertStrongPassword = (password: string): void => {
  if (!password || password.length !== 4) {
    throw new CustomError(
      400,
      "PIN must be exactly 4 digits",
    );
  }

  if (!/^\d{4}$/.test(password)) {
    throw new CustomError(
      400,
      "PIN must contain only numbers",
    );
  }
};

/**
 * Re-exports from src/utils/customError.ts indirectly via dependency injection
 * or direct usage if imported.
 */
import httpStatus from "http-status";
import CustomError from "./customError";

export const buildOtpPayload = (args: {
  userId: string;
  phone: string;
  code: string;
  ttlMinutes?: number;
}): OtpPayload => {
  const ttl = args.ttlMinutes ?? config.otp.ttlMinutes;

  return {
    userId: args.userId,
    phone: args.phone,
    codeHash: hashOtp(args.code),
    expiresAt: nowPlusMinutes(ttl),
    attempts: 0,
    purpose: OTP_PURPOSE_REGISTER_PHONE_VERIFY,
  };
};



/* -------------------------------------------------------------------------- */
/*                          mySMSEthiopia API integration                       */
/* -------------------------------------------------------------------------- */

const ensureMySmsToken = (): void => {
  if (!MYSMSETHIOPIA_API_KEY) {
    throw new Error(
      "MYSMSETHIOPIA_API_KEY is missing. Set it in environment variables.",
    );
  }
};

const getProviderName = () => config.otp?.providerName || "mysmsethiopia";

/**
 * Sends OTP using mySMSEthiopia /sms/send endpoint with local OTP generation.
 *
 * Returns:
 * - otp (generated code - should be stored for verification)
 * - messageId
 * - provider response payload
 */
export const sendEthiopianSmsOtp = async (
  phone: string,
  ttlMinutes = OTP_TTL_MINUTES,
): Promise<{
  provider: string;
  otp: string;
  messageId?: string;
  raw: MySmsEthiopiaSendResponse;
}> => {
  ensureMySmsToken();

  const { maxRetries, initialDelayMs } = getRetryConfig();
  const providerName = getProviderName();

  // Bypass requires explicit development mode — an unset/odd NODE_ENV must never enable it.
  const otp = config.flags.bypassOtp && config.nodeEnv === "development"
    ? config.flags.bypassOtpCode
    : generateOtpCode(OTP_LENGTH);
  const to = normalizeEthiopianPhone(phone);
  const message = getOtpMessage(otp);

  if (config.flags.bypassOtp && config.nodeEnv === "development") {
    logger.warn(
      {
        phone: to,
        provider: providerName,
      },
      "[DEV BYPASS] OTP delivery skipped. Using mock code.",
    );

    return {
      provider: providerName,
      otp,
      raw: {
        status: "success",
        sent: true,
        message: "OTP delivery bypassed in development mode.",
      },
    };
  }

  const data = await withRetry(
    async () => {
      let response;
      try {
        response = await axios.post(
          `${MYSMSETHIOPIA_BASE_URL}/sms/send`,
          { msisdn: to.replace("+", ""), text: message },
          {
            headers: {
              "KEY": MYSMSETHIOPIA_API_KEY,
            },
          },
        );
      } catch (err: any) {
        if (err.isAxiosError && err.response?.data) {
           throw new Error(`mySMSEthiopia rejected request: ${JSON.stringify(err.response.data)}`);
        }
        throw err;
      }

      const data = response.data as MySmsEthiopiaSendResponse;

      if (data.status !== "success" && data.sent !== true) {
        logger.error(
          {
            provider: providerName,
            status: response.status,
            body: data,
          },
          "mySMSEthiopia OTP send request failed",
        );
        throw new Error("Failed to send OTP via mySMSEthiopia");
      }

      return data;
    },
    maxRetries,
    initialDelayMs,
  );

  logger.info(
    {
      provider: providerName,
      phone: to,
    },
    "OTP sent via mySMSEthiopia /sms/send",
  );

  return {
    provider: providerName,
    otp,
    raw: data,
  };
};

export const verifyEthiopianSmsOtp = async (params: {
  code: string;
  hashedCode: string;
}): Promise<{
  provider: string;
  verified: true;
}> => {
  const providerName = getProviderName();

  const code = params.code?.trim();
  if (!code) {
    throw new Error("Verification code is required.");
  }

  if (!params.hashedCode) {
    throw new Error("Stored hashed code is required for verification.");
  }

  const hashedInput = hashOtp(code);
  if (hashedInput !== params.hashedCode) {
    logger.warn(
      {
        provider: providerName,
        attempts: 1,
      },
      "Invalid OTP code attempt",
    );
    throw new Error("Invalid or expired OTP code.");
  }

  logger.info(
    {
      provider: providerName,
    },
    "OTP verified successfully (local verification)",
  );

  return {
    provider: providerName,
    verified: true,
  };
};

/**
 * Sends a generic SMS using mySMSEthiopia /sms/send endpoint.
 */
export const sendSms = async (params: {
  to: string;
  message: string;
}): Promise<{
  provider: string;
  messageId?: string;
  raw: MySmsEthiopiaSendResponse;
}> => {
  ensureMySmsToken();

  const { maxRetries, initialDelayMs } = getRetryConfig();
  const providerName = getProviderName();

  const to = normalizeEthiopianPhone(params.to);

  const data = await withRetry(
    async () => {
      const response = await axios.post(
        `${MYSMSETHIOPIA_BASE_URL}/sms/send`,
        { msisdn: to.replace("+", ""), text: params.message },
        {
          headers: {
            "KEY": MYSMSETHIOPIA_API_KEY,
          },
        },
      );

      const data = response.data as MySmsEthiopiaSendResponse;

      if (data.status !== "success" && data.sent !== true) {
        logger.error(
          {
            provider: providerName,
            status: response.status,
            body: data,
          },
          "mySMSEthiopia send request failed",
        );
        throw new Error("Failed to send SMS via mySMSEthiopia");
      }

      return data;
    },
    maxRetries,
    initialDelayMs,
  );

  logger.info(
    {
      provider: providerName,
      phone: to,
    },
    "SMS sent via mySMSEthiopia /sms/send",
  );

  return {
    provider: providerName,
    raw: data,
  };
};

