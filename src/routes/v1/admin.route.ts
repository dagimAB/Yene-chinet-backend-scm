import { Router } from "express";
import * as adminController from "../../controllers/admin.controller";
import * as pricingAdminController from "../../modules/pricing/controllers/pricing.admin.controller";
import * as pricingValidation from "../../validations/pricing.validation";
import { authenticate, requireAdminRole } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import { loginRateLimiter } from "../../middlewares/rateLimiter";
import * as adminValidation from "../../validations/admin.validation";

const router = Router();

/* ==========================================================================
   MODULE 1: Foundation & Authentication (Public auth routes)
   ========================================================================== */
router.post(
  "/auth/login",
  loginRateLimiter,
  validate(adminValidation.adminLoginSchema),
  adminController.login,
);

router.post(
  "/auth/logout",
  authenticate,
  validate(adminValidation.adminLogoutSchema),
  adminController.logout,
);

/* ==========================================================================
   PROTECTED ADMIN ROUTES (Require valid JWT + Admin Role)
   ========================================================================== */
router.use(authenticate, requireAdminRole);

/* Module 2: Core User & Organization Management */
router.get(
  "/users",
  validate(adminValidation.getUsersQuerySchema),
  adminController.getUsers,
);
router.get(
  "/users/:id",
  validate(adminValidation.getUserByIdSchema),
  adminController.getUserById,
);
router.patch(
  "/users/:id/status",
  validate(adminValidation.updateUserStatusSchema),
  adminController.updateUserStatus,
);

router.get(
  "/customers",
  validate(adminValidation.getCustomersQuerySchema),
  adminController.getCustomers,
);
router.get(
  "/customers/:id/requests",
  validate(adminValidation.getCustomerRequestsSchema),
  adminController.getCustomerRequests,
);

router.get(
  "/organizations",
  validate(adminValidation.getOrganizationsQuerySchema),
  adminController.getOrganizations,
);
router.get(
  "/organizations/:id",
  validate(adminValidation.getOrganizationByIdSchema),
  adminController.getOrganizationById,
);

router.get(
  "/companies",
  validate(adminValidation.getCustomersQuerySchema),
  adminController.getCompanies,
);

/* Module 3: Driver & Fleet Operations */
router.get(
  "/drivers",
  validate(adminValidation.getDriversQuerySchema),
  adminController.getDrivers,
);
router.get(
  "/drivers/:id",
  validate(adminValidation.getDriverByIdSchema),
  adminController.getDriverById,
);
router.patch(
  "/drivers/:id",
  validate(adminValidation.updateDriverSchema),
  adminController.updateDriver,
);
router.get(
  "/drivers/:id/analytics",
  validate(adminValidation.getDriverByIdSchema),
  adminController.getDriverAnalytics,
);

/* Module 4: KYC & Document Verification */
router.get(
  "/documents/users",
  validate(adminValidation.getDocumentsQuerySchema),
  adminController.getUserDocuments,
);
router.patch(
  "/documents/users/:id",
  validate(adminValidation.reviewUserDocSchema),
  adminController.reviewUserDocument,
);
router.get(
  "/documents/vehicles",
  validate(adminValidation.getDocumentsQuerySchema),
  adminController.getVehicleDocuments,
);
router.patch(
  "/documents/vehicles/:id",
  validate(adminValidation.reviewVehicleDocSchema),
  adminController.reviewVehicleDocument,
);

/* Module 5: Vehicle Management */
router.get(
  "/vehicles",
  validate(adminValidation.getVehiclesQuerySchema),
  adminController.getVehicles,
);
router.get(
  "/vehicles/:id",
  validate(adminValidation.getVehicleByIdSchema),
  adminController.getVehicleById,
);
router.patch(
  "/vehicles/:id/status",
  validate(adminValidation.updateVehicleStatusSchema),
  adminController.updateVehicleStatus,
);

/* Module 6: Shipment & Trip Tracking */
router.get(
  "/requests",
  validate(adminValidation.getRequestsQuerySchema),
  adminController.getFreightRequests,
);
router.get(
  "/requests/:id",
  validate(adminValidation.getRequestByIdSchema),
  adminController.getFreightRequestById,
);
router.post(
  "/requests/:id/cancel",
  validate(adminValidation.cancelRequestSchema),
  adminController.cancelFreightRequest,
);

router.get(
  "/trips",
  validate(adminValidation.getTripsQuerySchema),
  adminController.getTrips,
);
router.get(
  "/trips/:id",
  validate(adminValidation.getTripByIdSchema),
  adminController.getTripById,
);

/* Module 7: Financial Controls & Disputes */
router.get(
  "/wallets",
  validate(adminValidation.getWalletsQuerySchema),
  adminController.getWallets,
);
router.post(
  "/wallets/:userId/adjust",
  validate(adminValidation.adjustWalletSchema),
  adminController.adjustWallet,
);
router.get(
  "/transactions",
  validate(adminValidation.getTransactionsQuerySchema),
  adminController.getTransactions,
);

router.get(
  "/withdrawals",
  validate(adminValidation.getWithdrawalsQuerySchema),
  adminController.getWithdrawals,
);
router.patch(
  "/withdrawals/:id",
  validate(adminValidation.reviewWithdrawalSchema),
  adminController.reviewWithdrawal,
);

router.get(
  "/payments",
  validate(adminValidation.getPaymentsQuerySchema),
  adminController.getPayments,
);
router.post(
  "/payments/:id/sync",
  validate(adminValidation.syncPaymentSchema),
  adminController.syncPayment,
);

router.get(
  "/disputes",
  validate(adminValidation.getDisputesQuerySchema),
  adminController.getDisputes,
);
router.patch(
  "/disputes/:id",
  validate(adminValidation.updateDisputeSchema),
  adminController.updateDispute,
);

/* Module 8: Utilities, Analytics, Notifications, Settings, Exports & Audits */
router.get(
  "/match-logs",
  validate(adminValidation.getMatchLogsQuerySchema),
  adminController.getMatchLogs,
);
router.post(
  "/notifications/send",
  validate(adminValidation.sendNotificationSchema),
  adminController.sendNotification,
);

router.get("/analytics/overview", adminController.getOverviewAnalytics);
router.get("/analytics/revenue", adminController.getRevenueAnalytics);

router.get("/settings", adminController.getSettings);
router.patch(
  "/settings",
  validate(adminValidation.updateSettingsSchema),
  adminController.updateSettings,
);

router.get(
  "/exports/:entity",
  validate(adminValidation.getExportsQuerySchema),
  adminController.exportEntity,
);

router.get(
  "/audit-logs",
  validate(adminValidation.getAuditLogsQuerySchema),
  adminController.getAuditLogs,
);

router.get("/fleet/live", adminController.getLiveFleet);

router.get("/ws/fleet", adminController.getFleetWebSocketInfo);

router.get("/pricing/catalog", pricingAdminController.getAdminPricingCatalog);

router.get("/pricing/vehicles", pricingAdminController.getVehicleCategories);
router.post("/pricing/vehicles", validate(pricingValidation.adminVehicleCategorySchema), pricingAdminController.upsertVehicleCategory);
router.delete("/pricing/vehicles/:id", pricingAdminController.deleteVehicleCategory);

router.get("/pricing/units", pricingAdminController.getUnits);
router.post("/pricing/units", validate(pricingValidation.adminUnitSchema), pricingAdminController.upsertUnit);
router.delete("/pricing/units/:id", pricingAdminController.deleteUnit);

router.get("/pricing/materials", pricingAdminController.getMaterials);
router.post("/pricing/materials", validate(pricingValidation.adminMaterialCategorySchema), pricingAdminController.upsertMaterialCategory);
router.delete("/pricing/materials/:id", pricingAdminController.deleteMaterialCategory);

router.get("/pricing/rates", pricingAdminController.getItemRates);
router.post("/pricing/rates", validate(pricingValidation.adminItemRateSchema), pricingAdminController.upsertItemRate);
router.delete("/pricing/rates/:id", pricingAdminController.deleteItemRate);

router.get("/pricing/trip-rules", pricingAdminController.getTripRules);
router.post("/pricing/trip-rules", validate(pricingValidation.adminTripRuleSchema), pricingAdminController.upsertTripRule);
router.patch("/pricing/trip-rules", validate(pricingValidation.adminTripRulesBatchSchema), pricingAdminController.updateTripRulesBatch);

router.post("/pricing/preview", validate(pricingValidation.pricingQuoteSchema), pricingAdminController.previewQuote);

router.get("/pricing/versions", pricingAdminController.getPricingVersions);
router.post("/pricing/versions", validate(pricingValidation.adminPricingVersionSchema), pricingAdminController.createPricingVersion);
router.post("/pricing/versions/:id/publish", pricingAdminController.publishPricingVersion);

router.get("/pricing/audit", pricingAdminController.getPricingAudit);
router.get("/pricing/market-performance", pricingAdminController.getMarketPerformance);

export default router;
