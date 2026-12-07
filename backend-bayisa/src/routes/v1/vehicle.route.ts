import { Router } from "express";
import { createVehicle, getVehicleById, listMyVehicles } from "../../controllers/vehicle.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import { createVehicleSchema, getVehicleByIdSchema } from "../../validations/vehicle.validation";

const router = Router();

router.post(
  "/",
  authenticate,
  authorizeRoles("driver", "fleet_owner", "admin"),
  validate(createVehicleSchema),
  createVehicle,
);
router.get(
  "/my",
  authenticate,
  authorizeRoles("driver", "fleet_owner", "admin"),
  listMyVehicles,
);
router.get(
  "/:vehicleId",
  authenticate,
  authorizeRoles("driver", "fleet_owner", "admin"),
  validate(getVehicleByIdSchema),
  getVehicleById,
);
// Edit and delete endpoints removed per policy: only create and fetch allowed

export default router;
