import { Router } from "express";
import {
  getPendingPaymentCount,
  initPayment,
  verifyPayment,
  handleWebhook,
  getPaymentByFreightRequest,
  paymentCallback,
} from "../../controllers/payment.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import {
  initPaymentSchema,
  verifyPaymentSchema,
} from "../../validations/payment.validation";

const router = Router();

router.post(
  "/init",
  authenticate,
  authorizeRoles("customer", "company"),
  validate(initPaymentSchema),
  initPayment,
);

router.get(
  "/pending-count",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  getPendingPaymentCount,
);

router.get(
  "/verify",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  validate(verifyPaymentSchema),
  verifyPayment,
);

router.get(
  "/freight-request/:freightRequestId",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  getPaymentByFreightRequest,
);

router.get(
  "/callback",
  paymentCallback,
);

router.post(
  "/webhook",
  handleWebhook,
);

export default router;
