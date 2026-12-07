import axios from "axios";
import crypto from "crypto";
import config from "../config/config";
import logger from "../config/logger";

interface ChapaInitParams {
  amount: number;
  currency: string;
  txRef: string;
  returnUrl: string;
  callbackUrl: string;
  firstName: string;
  lastName: string;
  email: string;
  title?: string;
}

interface ChapaInitResponse {
  status: "success" | "failed";
  message: string;
  data?: {
    checkout_url: string;
  };
}

interface ChapaVerifyData {
  tx_ref: string;
  status: string;
  amount: number;
  currency: string;
  charge: number;
  created_at: string;
  updated_at: string;
  first_name: string;
  last_name: string;
  email: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

interface ChapaVerifyResponse {
  status: "success" | "failed";
  message: string;
  data?: ChapaVerifyData;
}

export const initPayment = async (
  params: ChapaInitParams,
): Promise<ChapaInitResponse> => {
  const payload = {
    amount: params.amount,
    currency: params.currency,
    tx_ref: params.txRef,
    return_url: params.returnUrl,
    callback_url: params.callbackUrl,
    customization: {
      title: params.title ?? "YeneChinet",
    },
    first_name: params.firstName,
    last_name: params.lastName,
    email: params.email,
  };

  try {
    const response = await axios.post<ChapaInitResponse>(
      `${config.chapa.apiBaseUrl}/transaction/initialize`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${config.chapa.secretKey}`,
          "Content-Type": "application/json",
        },
        timeout: config.chapa.timeoutMs,
      },
    );
    return response.data;
  } catch (error: any) {
    if (error.response) {
      logger.error(
        { status: error.response.status, data: error.response.data },
        "Chapa API error",
      );
    }
    throw error;
  }
};

export const verifyPayment = async (
  txRef: string,
): Promise<ChapaVerifyResponse> => {
  const encodedTxRef = encodeURIComponent(txRef);

  const response = await axios.get<ChapaVerifyResponse>(
    `${config.chapa.apiBaseUrl}/transaction/verify/${encodedTxRef}`,
    {
      headers: {
        Authorization: `Bearer ${config.chapa.secretKey}`,
      },
      timeout: config.chapa.timeoutMs,
    },
  );

  return response.data;
};

export interface ChapaRefundParams {
  reason?: string;
  amount?: number;
  reference?: string;
  meta?: Record<string, unknown>;
}

interface ChapaRefundResponse {
  status: "success" | "failed";
  message: string;
  data?: {
    ref_id?: string;
    tx_ref?: string;
    amount?: string;
  };
}

/**
 * Initiates a refund for a previously-paid Chapa transaction.
 *
 * Refunds a full transaction by default; pass `amount` for a partial refund.
 * The `reference` should be a unique idempotency key per business to guard
 * against duplicate refund requests.
 */
export const refundPayment = async (
  txRef: string,
  params: ChapaRefundParams = {},
): Promise<ChapaRefundResponse> => {
  const encodedTxRef = encodeURIComponent(txRef);

  const payload: Record<string, unknown> = {};
  if (params.reason) payload.reason = params.reason;
  if (params.amount != null) payload.amount = String(params.amount);
  if (params.reference) payload.reference = params.reference;
  if (params.meta) payload.meta = params.meta;

  try {
    const response = await axios.post<ChapaRefundResponse>(
      `${config.chapa.apiBaseUrl}/refund/${encodedTxRef}`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${config.chapa.secretKey}`,
          "Content-Type": "application/json",
        },
        timeout: config.chapa.timeoutMs,
      },
    );
    return response.data;
  } catch (error: any) {
    if (error.response) {
      logger.error(
        { status: error.response.status, data: error.response.data },
        "Chapa Refund API error",
      );
    }
    throw error;
  }
};

export const verifyWebhookSignature = (
  body: string,
  signature: string,
): boolean => {
  if (!signature || !body) {
    logger.warn("Chapa webhook signature or body is empty");
    return false;
  }

  try {
    const hash = crypto
      .createHmac("sha256", config.chapa.secretKey)
      .update(body)
      .digest();

    const sigBuf = Buffer.from(signature, "hex");

    // timingSafeEqual throws on length mismatch — catch and return false.
    // No early return: always constant-time for same-length inputs, fails closed otherwise.
    return crypto.timingSafeEqual(hash, sigBuf);
  } catch (error) {
    logger.error({ error }, "Failed to verify Chapa webhook signature");
    return false;
  }
};
