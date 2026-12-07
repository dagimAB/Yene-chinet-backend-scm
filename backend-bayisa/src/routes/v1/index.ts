import { Router } from "express";
import authRoute from "./auth.route";
import driverRoute from "./driver.route";
import notificationRoute from "./notification.route";
import paymentRoute from "./payment.route";
import reviewRoute from "./review.route";
import shipmentRoute from "./shipment.route";
import tripRoute from "./trip.route";
import uploadRoute from "./upload.route";
import userRoute from "./user.route";
import vehicleRoute from "./vehicle.route";
import adminRoute from "./admin.route";
import securityRoute from "./security.route";
import { matchingRoutes } from "../../modules/driver-matching-engine";
import { pricingRoutes } from "../../modules/pricing";

const router = Router();

// Health check endpoint
router.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

router.use("/auth", authRoute);
router.use("/admin", adminRoute);
router.use("/admin/security", securityRoute);
router.use("/drivers", driverRoute);
router.use("/notifications", notificationRoute);
router.use("/payments", paymentRoute);
router.use("/reviews", reviewRoute);
router.use("/shipments", shipmentRoute);
router.use("/trips", tripRoute);
router.use("/uploads", uploadRoute);
router.use("/users", userRoute);
router.use("/vehicles", vehicleRoute);
router.use("/matching", matchingRoutes);
router.use("/pricing", pricingRoutes);

export default router;
