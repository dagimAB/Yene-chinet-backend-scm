import httpStatus from "http-status";
import crypto from "crypto";
import prisma from "../config/prisma";
import config from "../config/config";
import CustomError from "../utils/customError";
import * as chapaService from "./chapa.service";
import { estimateTotalPrice } from "./shipment.service";
import type { InitPaymentResult, PaymentView } from "../types";
import logger from "../config/logger";

type TransactionClient = typeof prisma;

const PAYMENT_SELECT = {
  id: true,
  tripId: true,
  freightRequestId: true,
  payerUserId: true,
  payeeUserId: true,
  method: true,
  amount: true,
  status: true,
  chapaTxRef: true,
  createdAt: true,
  updatedAt: true,
} as const;

type PaymentSelect = {
  id: string;
  tripId: string | null;
  freightRequestId: string | null;
  payerUserId: string;
  payeeUserId: string;
  method: string;
  amount: number;
  status: string;
  chapaTxRef: string | null;
  createdAt: Date;
  updatedAt: Date;
};

const toPaymentView = (payment: PaymentSelect): PaymentView => ({
  id: payment.id,
  tripId: payment.tripId,
  freightRequestId: payment.freightRequestId,
  payerUserId: payment.payerUserId,
  payeeUserId: payment.payeeUserId,
  method: payment.method,
  amount: payment.amount,
  status: payment.status,
  chapaTxRef: payment.chapaTxRef,
  createdAt: payment.createdAt,
  updatedAt: payment.updatedAt,
});

export const initPayment = async (
  userId: string,
  input: { freightRequestId: string; amount: number; currency: string },
): Promise<InitPaymentResult> => {
  const freightRequest = await prisma.freightRequest.findUnique({
    where: { id: input.freightRequestId },
    select: {
      id: true,
      customerUserId: true,
      estimatedPrice: true,
      totalPrice: true,
      trip: { select: { id: true, assignedDriverUserId: true } },
    },
  });

  if (!freightRequest) {
    throw new CustomError(httpStatus.NOT_FOUND, "Freight request not found");
  }

  if (freightRequest.customerUserId !== userId) {
    throw new CustomError(
      httpStatus.FORBIDDEN,
      "You can only pay for your own shipments",
    );
  }

  if (freightRequest.estimatedPrice == null) {
    throw new CustomError(
      httpStatus.PRECONDITION_FAILED,
      "Estimated price has not been set for this shipment",
    );
  }

  const totalPrice = freightRequest.totalPrice ?? estimateTotalPrice(freightRequest.estimatedPrice);

  // Enforce the exact canonical total so the Chapa charge always matches the
  // persisted `totalPrice` (parity with the review/booking summary). Allow a
  // tiny epsilon to absorb floating-point rounding from the client.
  if (Math.abs(input.amount - totalPrice) > 0.01) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Payment amount must equal the total price of ${totalPrice}`,
    );
  }

  const txRef = `YC-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

  const existingPayment = await prisma.payment.findFirst({
    where: { freightRequestId: input.freightRequestId, status: { not: "failed" } },
  });

  if (existingPayment) {
    if (existingPayment.status === "pending" && existingPayment.chapaTxRef) {
      return {
        checkoutUrl: `https://checkout.chapa.co/payment/${existingPayment.chapaTxRef}`,
        txRef: existingPayment.chapaTxRef,
        paymentId: existingPayment.id,
      };
    }
    throw new CustomError(
      httpStatus.CONFLICT,
      "A completed payment already exists for this shipment",
    );
  }

  const payeeUserId = freightRequest.trip?.assignedDriverUserId ?? userId;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { fullName: true, email: true, phone: true },
  });

  const nameParts = (user?.fullName ?? "Yene Chinet User").split(" ");
  const firstName = nameParts[0] || "Yene";
  const lastName = nameParts.slice(1).join(" ") || "Chinet";

  const baseReturnUrl = (
    config.chapa.callbackBaseUrl || config.contracts.baseUrl || "http://localhost:5000"
  ).replace(/\/contracts$/, "");

  const isLocalhostCallback =
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)([:/]|$)/.test(baseReturnUrl);
  const isPlainHttpCallback = baseReturnUrl.startsWith("http://");

  if (config.nodeEnv === "production" && (isLocalhostCallback || isPlainHttpCallback)) {
    logger.error(
      { baseReturnUrl },
      "Chapa callback base URL is not a publicly reachable HTTPS URL — refusing to init payment",
    );
    throw new CustomError(
      httpStatus.BAD_GATEWAY,
      "Payment provider is currently unavailable. Please try again later.",
    );
  }

  let chapaResponse;
  try {
    chapaResponse = await chapaService.initPayment({
      amount: input.amount,
      currency: input.currency || "ETB",
      txRef,
      returnUrl: `${baseReturnUrl}/api/v1/payments/callback?tx_ref=${txRef}`,
      callbackUrl: `${baseReturnUrl}/api/v1/payments/webhook`,
      firstName,
      lastName,
      email:
        user?.email ||
        `customer_${userId.replace(/-/g, "").slice(0, 20)}@gmail.com`,
    });
  } catch (error: any) {
    logger.error({ error }, "Chapa payment initialization failed");
    throw new CustomError(
      httpStatus.BAD_GATEWAY,
      "Payment provider is currently unavailable. Please try again later.",
    );
  }

  if (chapaResponse.status !== "success" || !chapaResponse.data?.checkout_url) {
    logger.error(
      {
        chapaStatus: chapaResponse.status,
        chapaMessage: chapaResponse.message,
        txRef,
        baseReturnUrl,
      },
      "Chapa init returned non-success",
    );
    throw new CustomError(
      httpStatus.BAD_GATEWAY,
      "Payment provider is currently unavailable. Please try again later.",
    );
  }

  const safeChapaResponse = {
    status: chapaResponse.status,
    message: chapaResponse.message,
    data: chapaResponse.data
      ? {
          checkout_url: chapaResponse.data.checkout_url,
        }
      : null,
  };

  const payment = await prisma.payment.create({
    data: {
      tripId: freightRequest.trip?.id ?? null,
      freightRequestId: input.freightRequestId,
      payerUserId: userId,
      payeeUserId,
      method: "mobile_money",
      amount: input.amount,
      status: "pending",
      chapaTxRef: txRef,
      chapaResponse: safeChapaResponse,
    },
    select: PAYMENT_SELECT,
  });

  return {
    checkoutUrl: chapaResponse.data.checkout_url,
    txRef,
    paymentId: payment.id,
  };
};

export const verifyPayment = async (
  txRef: string,
  userId?: string,
  userRole?: string,
): Promise<{ status: string; payment: PaymentView }> => {
  const payment = await prisma.payment.findUnique({
    where: { chapaTxRef: txRef },
    select: PAYMENT_SELECT,
  });

  if (!payment) {
    throw new CustomError(httpStatus.NOT_FOUND, "Payment not found");
  }

  if (userId && payment.payerUserId !== userId && userRole !== "admin") {
    throw new CustomError(httpStatus.FORBIDDEN, "Access denied");
  }

  if (payment.status !== "pending") {
    return { status: payment.status, payment: toPaymentView(payment) };
  }

  let chapaResult;
  try {
    chapaResult = await chapaService.verifyPayment(txRef);
  } catch (error: any) {
    if (error?.response?.status === 404) {
      const failedPayment = await prisma.payment.update({
        where: { id: payment.id },
        data: { status: "failed" },
        select: PAYMENT_SELECT,
      });
      return { status: "failed", payment: toPaymentView(failedPayment) };
    }
    throw error;
  }

  const chapaStatus = chapaResult.data?.status?.toLowerCase() ?? "";
  const isSuccess = chapaStatus === "success";
  const isFailed = chapaStatus === "failed";

  const safeChapaResponse = chapaResult.data
    ? {
        status: chapaResult.status,
        message: chapaResult.message,
        data: {
          tx_ref: chapaResult.data.tx_ref,
          status: chapaResult.data.status,
          amount: chapaResult.data.amount,
        },
      }
    : null;

  // Only transition to a terminal state when Chapa explicitly reports it.
  // Anything unknown (pending/processing/timeout) stays "pending" so a
  // late webhook/verify can still reconcile — never claim a hard failure
  // for a payment that may have succeeded.
  if (isSuccess) {
    await prisma.payment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: {
        status: "paid",
        chapaResponse: safeChapaResponse,
      },
    });
  } else if (isFailed) {
    await prisma.payment.updateMany({
      where: { id: payment.id, status: "pending" },
      data: {
        status: "failed",
        chapaResponse: safeChapaResponse,
      },
    });
  }

  // Re-fetch to return the correct view
  const updatedPayment = await prisma.payment.findUniqueOrThrow({
    where: { id: payment.id },
    select: PAYMENT_SELECT,
  });

  return { status: updatedPayment.status, payment: toPaymentView(updatedPayment) };
};

export const handleWebhook = async (
  req: any,
  signature: string,
): Promise<void> => {
  const rawBody = req.rawBody ?? "";
  if (!rawBody) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Missing raw body");
  }

  if (!chapaService.verifyWebhookSignature(rawBody, signature)) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid webhook signature");
  }

  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new CustomError(httpStatus.BAD_REQUEST, "Invalid JSON body");
  }

  const txRef = body?.tx_ref;
  if (!txRef) {
    logger.warn({ body }, "Chapa webhook missing tx_ref");
    throw new CustomError(httpStatus.BAD_REQUEST, "Missing tx_ref");
  }

  const payment = await prisma.payment.findUnique({
    where: { chapaTxRef: txRef },
    select: PAYMENT_SELECT,
  });

  if (!payment) {
    logger.warn({ txRef }, "Webhook received for unknown payment");
    return;
  }

  if (payment.status !== "pending") {
    return;
  }

  const chapaStatus = body?.status?.toLowerCase() ?? "failed";
  const isSuccess = chapaStatus === "success";

  // Use updateMany for atomic status transition to prevent race conditions
  await prisma.payment.updateMany({
    where: { id: payment.id, status: "pending" },
    data: {
      status: isSuccess ? "paid" : "failed",
      chapaResponse: body,
    },
  });

  // Pending-payment gap: if the customer cancelled the freight request while
  // this payment was still pending, the money just settled on a cancelled
  // shipment. Auto-refund it so the customer is never charged for something
  // that was cancelled. `refundPayment` claims `paid -> refunding` atomically,
  // so this is safe exactly-once.
  if (isSuccess && payment.freightRequestId) {
    const fr = await prisma.freightRequest.findUnique({
      where: { id: payment.freightRequestId },
      select: { status: true, scheduleType: true },
    });
    if (fr && fr.status === "cancelled") {
      const outcome = await refundPayment(payment.freightRequestId);
      logger.info(
        { freightRequestId: payment.freightRequestId, outcome: outcome.outcome },
        "Auto-refunded payment that settled after shipment was cancelled",
      );
    }
  }
};

export const getPaymentByFreightRequest = async (
  freightRequestId: string,
  userId: string,
  userRole?: string,
): Promise<PaymentView | null> => {
  const payment = await prisma.payment.findFirst({
    where: { freightRequestId },
    select: PAYMENT_SELECT,
  });

  if (payment && payment.payerUserId !== userId && userRole !== "admin") {
    throw new CustomError(httpStatus.FORBIDDEN, "Access denied");
  }

  return payment ? toPaymentView(payment) : null;
};

export const processDeliveryPayment = async (
  tripId: string,
  payeeUserId: string,
  amount: number,
): Promise<void> => {
  // Single canonical pricing model (matches `estimateTotalPrice`):
  //   totalPaid = amount(freight) + VAT(15% freight) + serviceFee(5% freight)
  // The customer pays `totalPrice` up front; the driver earns the freight
  // `amount` in full. The platform's revenue is the already-included
  // `serviceFee`, so no additional commission must be deducted here. Applying
  // a second hidden percentage caused a two-models price-parity bug.
  const driverAmount = amount;

  await prisma.$transaction(async (tx: TransactionClient) => {
    // Payments are created before a trip is assigned, so `payment.tripId` is
    // NULL on every row. The only reliable link between a trip and its payment
    // is `freightRequestId` — resolve it from the trip and match on that.
    const trip = await tx.trip.findUnique({
      where: { id: tripId },
      select: { freightRequestId: true, assignedDriverUserId: true },
    });

    if (!trip?.freightRequestId) return;

    const payment = await tx.payment.findFirst({
      where: { freightRequestId: trip.freightRequestId, status: "paid" },
      orderBy: { createdAt: "desc" },
    });

    if (!payment) return;

    // Payments are created before a driver is assigned, so the recorded
    // payee was wrong (the customer at init time). Correct it to the assigned
    // driver now that the payout path is live.
    if (trip.assignedDriverUserId && payment.payeeUserId !== trip.assignedDriverUserId) {
      await tx.payment.update({
        where: { id: payment.id },
        data: { payeeUserId: trip.assignedDriverUserId },
      });
    }

    const existingCredit = await tx.transaction.findFirst({
      where: {
        tripId,
        type: "credit",
        category: "trip_earning",
      },
    });

    if (existingCredit) return;

    const txRef = payment.chapaTxRef ?? `DEL-${tripId}`;

    let wallet = await tx.walletAccount.findUnique({
      where: { userId: payeeUserId },
    });

    if (!wallet) {
      wallet = await tx.walletAccount.create({
        data: {
          userId: payeeUserId,
          balance: driverAmount,
          currency: "ETB",
        },
      });
    } else {
      wallet = await tx.walletAccount.update({
        where: { userId: payeeUserId },
        data: { balance: { increment: driverAmount } },
      });
    }

    await tx.transaction.create({
      data: {
        walletId: wallet.id,
        tripId,
        amount: driverAmount,
        type: "credit",
        category: "trip_earning",
        description: "Payment received for shipment (freight amount)",
        reference: txRef,
      },
    });
  });
};

export const getPendingPaymentCount = async (userId: string): Promise<number> => {
  return prisma.payment.count({
    where: {
      payerUserId: userId,
      status: "pending",
    },
  });
};

const isChapaTransactionNotFound = (error: any): boolean => {
  const message = error?.response?.data?.message;
  return typeof message === "string" && /transaction not found/i.test(message);
};

export type RefundOutcome =
  | { outcome: "refunded"; paymentId: string }
  | { outcome: "no_payment" }
  | { outcome: "refund_failed"; paymentId: string }
  | { outcome: "refund_pending"; paymentId?: string };

/**
 * Initiates a refund to the payer of a paid freight request.
 *
 * State machine: `paid -> refunding -> refunded`, rolled back to `paid` on
 * failure. The atomic `paid -> refunding` claim is what makes this safe:
 * - exactly one caller wins the claim, so concurrent refunds for the same
 *   payment can never both reach the Chapa call (no double-refund);
 * - `processDeliveryPayment` only pays a driver while `status == "paid"`, so
 *   once the claim lands the driver cannot be paid concurrently (no
 *   refund-and-payout race).
 *
 * A payment stranded in `refunding` (e.g. a crash mid-refund) is recovered by
 * `reconcileRefunds()`.
 *
 * Outcome semantics:
 * - `no_payment`       — no eligible (paid) payment exists; nothing to refund.
 * - `refund_failed`    — the Chapa refund call threw; the claim was rolled back
 *                        so the payment is `paid` again (money not yet
 *                        returned). Callers should NOT finalize cancellation
 *                        and should retry/flag for ops review.
 * - `refunded`         — Chapa refund accepted and payment marked `refunded`.
 */
export const refundPayment = async (
  freightRequestId: string,
  reason = "Shipment cancelled before completion",
): Promise<RefundOutcome> => {
  // Atomic claim. Only the winning caller proceeds; a concurrent duplicate
  // (customer + driver, or a retry) gets count === 0 and does nothing.
  // The freight-request status guard (notIn delivered/in_transit) means we will
  // NOT refund a shipment the driver has already delivered (and been paid for):
  // the driver can only be paid once the FR is `delivered`, so this makes the
  // refund and the driver payout mutually exclusive.
  const claim = await prisma.payment.updateMany({
    where: {
      freightRequestId,
      status: "paid",
      freightRequest: { status: { notIn: ["delivered", "in_transit"] } },
    },
    data: { status: "refunding" },
  });
  if (claim.count === 0) {
    return { outcome: "no_payment" };
  }

  const payment = await prisma.payment.findFirst({
    where: { freightRequestId, status: "refunding" },
    select: { id: true, chapaTxRef: true, amount: true },
  });

  // Defensive: a claim without a retrievable row should not strand a `refunding`
  // status — restore to `paid` and report nothing to refund.
  if (!payment || !payment.chapaTxRef) {
    const id = payment?.id;
    if (id) {
      await prisma.payment.updateMany({
        where: { id, status: "refunding" },
        data: { status: "paid" },
      });
    }
    return { outcome: "no_payment" };
  }

  const refundReference = `REF-${payment.chapaTxRef.slice(0, 20)}`;

  // External HTTP call lives OUTSIDE a DB transaction: holding a DB
  // connection across a network round-trip is an anti-pattern that can stall
  // other writers. Chapa-side idempotency is preserved via the deterministic
  // `refundReference`.
  try {
    await chapaService.refundPayment(payment.chapaTxRef, {
      reason,
      reference: refundReference,
      amount: payment.amount,
    });
  } catch (error: any) {
    if (isChapaTransactionNotFound(error)) {
      await prisma.payment.updateMany({
        where: { id: payment.id, status: "refunding" },
        data: { status: "refunded" },
      });
      logger.info(
        { txRef: payment.chapaTxRef },
        "Chapa reports transaction not found — marked payment refunded",
      );
      return { outcome: "refunded", paymentId: payment.id };
    }

    logger.error(
      { error, txRef: payment.chapaTxRef },
      "Chapa refund initiation failed — rolling back refund claim",
    );
    // Roll back the claim so the payment is `paid` again (money not returned)
    // and the driver-payout gate re-opens only for this still-active shipment.
    await prisma.payment.updateMany({
      where: { id: payment.id, status: "refunding" },
      data: { status: "paid" },
    });
    return { outcome: "refund_failed", paymentId: payment.id };
  }

  // Idempotent exactly-once marking: only flips to `refunded` while still
  // `refunding`, so a concurrent duplicate refund call cannot double-spend.
  const result = await prisma.payment.updateMany({
    where: { id: payment.id, status: "refunding" },
    data: { status: "refunded" },
  });

  return { outcome: result.count > 0 ? "refunded" : "no_payment", paymentId: payment.id };
};

/**
 * Reconciliation job for refund lifecycle edge cases. Intended to be run on a
 * schedule (cron / BullMQ repeatable job). Returns the number of cases handled.
 *
 * Handles two classes of money that could otherwise be stranded:
 * 1. Payments stuck in `refunding` (e.g. the process crashed between the
 *    atomic claim and the final `refunding -> refunded` flip). These are
 *    re-driven: the Chapa refund is attempted again with the same deterministic
 *    `reference` (idempotent), then flipped to `refunded`.
 * 2. `paid` payments whose freight request is `cancelled` (any delivery that
 *    happened outside the webhook auto-refund path) -> refunded now.
 */
export const reconcileRefunds = async (): Promise<number> => {
  let handled = 0;

  const stuckRefunding = await prisma.payment.findMany({
    where: { status: "refunding" },
    select: { id: true, chapaTxRef: true, amount: true },
  });

  for (const payment of stuckRefunding) {
    if (!payment.chapaTxRef) {
      // Nothing to refund at Chapa — restore to `paid` so it isn't stranded.
      await prisma.payment.updateMany({
        where: { id: payment.id, status: "refunding" },
        data: { status: "paid" },
      });
      handled += 1;
      continue;
    }
    try {
      await chapaService.refundPayment(payment.chapaTxRef, {
        reference: `REF-${payment.chapaTxRef.slice(0, 20)}`,
        amount: payment.amount,
      });
      await prisma.payment.updateMany({
        where: { id: payment.id, status: "refunding" },
        data: { status: "refunded" },
      });
      handled += 1;
    } catch (error: any) {
      if (isChapaTransactionNotFound(error)) {
        await prisma.payment.updateMany({
          where: { id: payment.id, status: "refunding" },
          data: { status: "refunded" },
        });
        handled += 1;
        logger.info(
          { txRef: payment.chapaTxRef },
          "Reconciliation: Chapa reports transaction not found — marked payment refunded",
        );
        continue;
      }
      logger.error(
        { error, txRef: payment.chapaTxRef },
        "Reconciliation: retry refund failed for stuck payment (will retry next pass)",
      );
    }
  }

  const paidOnCancelled = await prisma.payment.findMany({
    where: { status: "paid", freightRequest: { status: "cancelled" } },
    select: { freightRequestId: true },
  });

  for (const payment of paidOnCancelled) {
    if (!payment.freightRequestId) continue;
    const outcome = await refundPayment(payment.freightRequestId);
    if (outcome.outcome === "refunded" || outcome.outcome === "no_payment") {
      handled += 1;
    }
  }

  if (handled > 0) {
    logger.info({ handled }, "Refund reconciliation completed");
  }
  return handled;
};
