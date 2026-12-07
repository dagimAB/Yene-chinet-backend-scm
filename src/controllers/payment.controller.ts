import httpStatus from "http-status";
import type { Request, RequestHandler, Response } from "express";
import * as paymentService from "../services/payment.service";
import asyncHandler from "../utils/asyncHandler";
import CustomError from "../utils/customError";
import { buildSuccessResponse } from "../utils/http.helper";

const getAuthenticatedUser = (req: Request) => {
  const user = req.user;
  if (!user) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Not authenticated");
  }
  return user;
};

export const initPayment = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const result = await paymentService.initPayment(user.id, req.body);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Payment initialized successfully"));
  },
);

export const getPendingPaymentCount = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const count = await paymentService.getPendingPaymentCount(user.id);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse({ count }, "Pending payment count fetched"));
  },
);

export const verifyPayment = asyncHandler(
  async (req: Request, res: Response) => {
    const { tx_ref } = req.query as { tx_ref: string };
    const result = await paymentService.verifyPayment(tx_ref, req.user?.id, req.user?.role);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Payment verified successfully"));
  },
);

export const handleWebhook = asyncHandler(
  async (req: Request, res: Response) => {
    const signature = req.headers["x-chapa-signature"] as string;

    await paymentService.handleWebhook(req, signature);

    return res.status(httpStatus.OK).json({ status: "ok" });
  },
);

export const paymentCallback: RequestHandler = (req, res) => {
  const rawTxRef = (req.query.trx_ref || req.query.tx_ref) as string | undefined;
  if (!rawTxRef || typeof rawTxRef !== "string") {
    return res.status(400).send("Missing payment reference");
  }
  // Strict allowlist keeps the value safe to embed; avoids inline-script XSS and CSP issues.
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(rawTxRef)) {
    return res.status(400).send("Invalid payment reference");
  }
  res.redirect(`yenechinet://payment/callback?tx_ref=${encodeURIComponent(rawTxRef)}`);
};

export const getPaymentByFreightRequest = asyncHandler(
  async (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const { freightRequestId } = req.params as { freightRequestId: string };
    const result = await paymentService.getPaymentByFreightRequest(
      freightRequestId,
      user.id,
      user.role,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Payment fetched successfully"));
  },
);
