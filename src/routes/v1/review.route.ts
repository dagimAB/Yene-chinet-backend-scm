import { Router } from "express";
import {
  createReview,
  getUserReviewSummary,
  getUserReviews,
  getTripReviews,
} from "../../controllers/review.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import {
  createReviewSchema,
  userIdParamsSchema,
  tripIdParamsSchema,
} from "../../validations/review.validation";

const router = Router();

router.post(
  "/",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(createReviewSchema),
  createReview,
);

router.get(
  "/user/:userId/summary",
  authenticate,
  validate(userIdParamsSchema),
  getUserReviewSummary,
);

router.get(
  "/user/:userId",
  authenticate,
  validate(userIdParamsSchema),
  getUserReviews,
);

router.get(
  "/trip/:tripId",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin"),
  validate(tripIdParamsSchema),
  getTripReviews,
);

export default router;
