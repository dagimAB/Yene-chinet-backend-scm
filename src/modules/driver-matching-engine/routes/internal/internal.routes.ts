import { Router } from "express";
import { internalMatchingController } from "../../controllers/internal";

const router = Router();

router.get("/matching/health", internalMatchingController.health);
router.get("/matching/metrics", internalMatchingController.metrics);
router.post("/matching/start", internalMatchingController.startMatch);
router.post("/offers/expire", internalMatchingController.expireOffer);
router.post("/events/trip-completed", internalMatchingController.tripCompleted);
router.post("/events/driver-cancelled", internalMatchingController.driverCancelled);
router.post("/events/score", internalMatchingController.scoreEvent);
router.post("/maintenance/insurance-expiry", internalMatchingController.insuranceExpiry);

export default router;
