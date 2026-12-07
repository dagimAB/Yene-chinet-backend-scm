import { Router } from "express";
import { authenticate, authorizeRoles } from "../../../../middlewares/auth";
import { matchingController, offerController, fleetController, opsController } from "../../controllers/matching";

const router = Router();

router.post("/:shipmentId/start", authenticate, matchingController.start);
router.get("/:shipmentId/status", authenticate, matchingController.status);
router.post("/:shipmentId/cancel", authenticate, matchingController.cancel);
router.get("/:shipmentId/candidates", authenticate, matchingController.candidates);
router.post("/:shipmentId/select-driver", authenticate, matchingController.selectDriver);
router.get("/:shipmentId/eligible-drivers", authenticate, matchingController.eligibleDrivers);
router.post("/:shipmentId/claim", authenticate, authorizeRoles("fleet_owner"), fleetController.claim);
router.post("/:shipmentId/assign", authenticate, authorizeRoles("fleet_owner"), fleetController.assign);
router.get("/ops/metrics", authenticate, authorizeRoles("admin", "fleet_owner"), opsController.metrics);

router.get("/offers", authenticate, offerController.list);
router.get("/offers/:offerId", authenticate, offerController.get);
router.post("/offers/:offerId/accept", authenticate, offerController.accept);
router.post("/offers/:offerId/reject", authenticate, offerController.reject);

export default router;
