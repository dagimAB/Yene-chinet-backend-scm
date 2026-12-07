import { Router } from "express";
import {
  getTripById,
  getDriverLocation,
  getMyTrips,
  updateTripStatus,
  getTripPhotos,
  confirmPickup,
  confirmDelivery,
  generatePhotoUploadUrl,
  getTripRoute,
  activateScheduledTrip,
  reportDispute,
} from "../../controllers/trip.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import {
  presignedPhotoRateLimiter,
  tripRouteRateLimiter,
} from "../../middlewares/rateLimiter";
import { validate } from "../../middlewares/validation";
import {
  tripIdParamsSchema,
  tripRouteSchema,
  myTripsQuerySchema,
  updateTripStatusSchema,
  confirmPickupSchema,
  confirmDeliverySchema,
  uploadUrlSchema,
  reportDisputeSchema,
} from "../../validations/trip.validation";

const router = Router();

router.get(
  "/my",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(myTripsQuerySchema),
  getMyTrips,
);

router.get(
  "/:tripId",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(tripIdParamsSchema),
  getTripById,
);

router.get(
  "/:tripId/location",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(tripIdParamsSchema),
  getDriverLocation,
);

router.get(
  "/:tripId/route",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  tripRouteRateLimiter,
  validate(tripRouteSchema),
  getTripRoute,
);

router.patch(
  "/:tripId/status",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(updateTripStatusSchema),
  updateTripStatus,
);

router.get(
  "/:tripId/photos",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(tripIdParamsSchema),
  getTripPhotos,
);

router.patch(
  "/:tripId/activate",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(tripIdParamsSchema),
  activateScheduledTrip,
);

router.post(
  "/:tripId/pickup-confirm",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(confirmPickupSchema),
  confirmPickup,
);

router.post(
  "/:tripId/delivery-confirm",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(confirmDeliverySchema),
  confirmDelivery,
);

router.post(
  "/photos/upload-url",
  authenticate,
  authorizeRoles("driver", "admin"),
  presignedPhotoRateLimiter,
  validate(uploadUrlSchema),
  generatePhotoUploadUrl,
);

router.post(
  "/:tripId/dispute",
  authenticate,
  authorizeRoles("customer", "company", "driver"),
  validate(reportDisputeSchema),
  reportDispute,
);

export default router;
