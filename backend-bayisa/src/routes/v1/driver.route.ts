import { Router } from "express";
import { getCurrentDriverProfile, getOnlineDriversCount, getNearbyDrivers, registerDriver, updateCurrentDriver, updateCurrentDriverStatus, getDriverEligibilityStatus } from "../../controllers/driver.controller";
import { getEarningsSummary, getWallet, getTransactions, getWithdrawals, withdrawFunds } from "../../controllers/earnings.controller";
import { authenticate, authorizeRoles } from "../../middlewares/auth";
import { nearbyDriversRateLimiter } from "../../middlewares/rateLimiter";
import { validate } from "../../middlewares/validation";
import { registerDriverSchema, updateDriverSchema, updateDriverStatusSchema } from "../../validations/driver.validation";
import { getWithdrawalsQuerySchema, withdrawSchema } from "../../validations/payment.validation";

const router = Router();

router.post(
  "/register",
  authenticate,
  authorizeRoles("customer", "driver", "admin", "fleet_owner"),
  validate(registerDriverSchema),
  registerDriver,
);

router.get(
  "/me",
  authenticate,
  authorizeRoles("driver", "admin"),
  getCurrentDriverProfile,
);

router.patch(
  "/me",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(updateDriverSchema),
  updateCurrentDriver,
);

router.patch(
  "/me/status",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(updateDriverStatusSchema),
  updateCurrentDriverStatus,
);

router.get(
  "/online-count",
  authenticate,
  authorizeRoles("customer", "company", "admin"),
  getOnlineDriversCount,
);

router.get(
  "/nearby",
  authenticate,
  authorizeRoles("customer", "company", "driver", "admin", "fleet_owner"),
  nearbyDriversRateLimiter,
  getNearbyDrivers,
);

router.get(
  "/me/eligibility",
  authenticate,
  authorizeRoles("driver", "admin"),
  getDriverEligibilityStatus,
);

router.get(
  "/me/earnings/summary",
  authenticate,
  authorizeRoles("driver", "admin"),
  getEarningsSummary,
);

router.get(
  "/me/wallet",
  authenticate,
  authorizeRoles("driver", "admin"),
  getWallet,
);

router.get(
  "/me/transactions",
  authenticate,
  authorizeRoles("driver", "admin"),
  getTransactions,
);

router.get(
  "/me/withdrawals",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(getWithdrawalsQuerySchema),
  getWithdrawals,
);

router.post(
  "/me/withdraw",
  authenticate,
  authorizeRoles("driver", "admin"),
  validate(withdrawSchema),
  withdrawFunds,
);

export default router;
