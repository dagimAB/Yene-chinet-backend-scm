import { Router } from "express";
import {
  createShipment,
  customerConfirmReceipt,
  getActiveShipmentCount,
  getPriceEstimate,
  getShipmentById,
  listMyShipments,
  submitShipmentRating,
  trackShipment,
} from "../../controllers/shipment.controller";
import { getShipmentContract, getShipmentContractSigned } from "../../controllers/shipment.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import {
  createShipmentSchema,
  customerConfirmSchema,
  estimatePriceSchema,
  listMyShipmentsQuerySchema,
  shipmentIdParamsSchema,
  submitRatingSchema,
} from "../../validations/shipment.validation";

const router = Router();

// ── Non-parameterized routes (must stay above /:shipmentId) ──────────────
// Auth intentionally omitted for guest price estimation.
// The controller does NOT reference req.user.
router.post(
  "/estimate-price",
  validate(estimatePriceSchema),
  getPriceEstimate,
);

router.get(
  "/active-count",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  getActiveShipmentCount,
);

router.post(
  "/",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(createShipmentSchema),
  createShipment,
);

router.get(
  "/my",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(listMyShipmentsQuerySchema),
  listMyShipments,
);

router.get(
  "/:shipmentId",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(shipmentIdParamsSchema),
  getShipmentById,
);

router.get(
  "/:shipmentId/track",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(shipmentIdParamsSchema),
  trackShipment,
);

router.put(
  "/:shipmentId/customer-confirm",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  validate(shipmentIdParamsSchema),
  validate(customerConfirmSchema),
  customerConfirmReceipt,
);

router.post(
  "/:shipmentId/ratings",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  validate(shipmentIdParamsSchema),
  validate(submitRatingSchema),
  submitShipmentRating,
);

router.get(
  "/:shipmentId/contract",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(shipmentIdParamsSchema),
  getShipmentContract,
);

router.get(
  "/:shipmentId/contract/signed",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(shipmentIdParamsSchema),
  getShipmentContractSigned,
);

export default router;
