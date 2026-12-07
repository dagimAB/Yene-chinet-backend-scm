import httpStatus from "http-status";
import type { Request, Response } from "express";
import asyncHandler from "../utils/asyncHandler";
import * as adminService from "../services/admin.service";
import { buildSuccessResponse } from "../utils/http.helper";

/* ==========================================================================
   MODULE 1: Foundation & Authentication
   ========================================================================== */

export const login = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.adminLogin(req.body);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Admin login successful"));
});

export const logout = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user?.id;
  const refreshToken = req.body?.refreshToken;
  const result = await adminService.adminLogout(refreshToken, adminUserId);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Admin logged out successfully"));
});

/* ==========================================================================
   MODULE 2: Core User & Organization Management
   ========================================================================== */

export const getUsers = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getUsers(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Users retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getUserById = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getUserById(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "User retrieved successfully"));
});

export const updateUserStatus = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.updateUserStatus(
    id,
    req.body.status,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "User status updated successfully"));
});

export const getCustomers = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getCustomers(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Customers retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getCustomerRequests = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getCustomerRequests(
    id,
    req.query as any,
  );
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Customer requests retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getOrganizations = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getOrganizations(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Organizations retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getOrganizationById = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getOrganizationById(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Organization retrieved successfully"));
});

export const getCompanies = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getCompanies(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Companies retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

/* ==========================================================================
   MODULE 3: Driver & Fleet Operations
   ========================================================================== */

export const getDrivers = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getDrivers(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Drivers retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getDriverById = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getDriverById(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Driver retrieved successfully"));
});

export const updateDriver = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.updateDriver(
    id,
    req.body,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Driver updated successfully"));
});

export const getDriverAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getDriverAnalytics(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Driver analytics retrieved successfully"));
});

/* ==========================================================================
   MODULE 4: KYC & Document Verification
   ========================================================================== */

export const getUserDocuments = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getUserDocuments(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "User documents retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const reviewUserDocument = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.reviewUserDocument(
    id,
    req.body,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "User document reviewed successfully"));
});

export const getVehicleDocuments = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getVehicleDocuments(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Vehicle documents retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const reviewVehicleDocument = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.reviewVehicleDocument(
    id,
    req.body,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Vehicle document reviewed successfully"));
});

/* ==========================================================================
   MODULE 5: Vehicle Management
   ========================================================================== */

export const getVehicles = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getVehicles(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Vehicles retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getVehicleById = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getVehicleById(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Vehicle retrieved successfully"));
});

export const updateVehicleStatus = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.updateVehicleStatus(
    id,
    req.body.status,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Vehicle status updated successfully"));
});

/* ==========================================================================
   MODULE 6: Shipment & Trip Tracking
   ========================================================================== */

export const getFreightRequests = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getFreightRequests(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Freight requests retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getFreightRequestById = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getFreightRequestById(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Freight request retrieved successfully"));
});

export const cancelFreightRequest = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.cancelFreightRequest(
    id,
    req.body?.reason,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Freight request cancelled successfully"));
});

export const getTrips = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getTrips(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Trips retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getTripById = asyncHandler(async (req: Request, res: Response) => {
  const id = (req.params.id as string);
  const result = await adminService.getTripById(id);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Trip retrieved successfully"));
});

/* ==========================================================================
   MODULE 7: Financial Controls & Disputes
   ========================================================================== */

export const getWallets = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getWallets(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Wallets retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getTransactions = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getTransactions(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Transactions retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const adjustWallet = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const userId = (req.params.userId as string);
  const result = await adminService.adjustWallet(
    userId,
    req.body,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Wallet adjusted successfully"));
});

export const getWithdrawals = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getWithdrawals(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Withdrawals retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const reviewWithdrawal = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.reviewWithdrawal(
    id,
    req.body,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Withdrawal reviewed successfully"));
});

export const getPayments = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getPayments(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Payments retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const syncPayment = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.syncPayment(id, adminUserId);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Payment synced successfully"));
});

export const getDisputes = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getDisputes(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Disputes retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const updateDispute = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const id = (req.params.id as string);
  const result = await adminService.updateDispute(
    id,
    req.body,
    adminUserId,
  );
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Dispute updated successfully"));
});

/* ==========================================================================
   MODULE 8: Utilities, Analytics, Notifications & Settings
   ========================================================================== */

export const getMatchLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getMatchLogs(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Match logs retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const sendNotification = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const result = await adminService.sendAdminNotification(req.body, adminUserId);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, result.message));
});

export const getOverviewAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const range = (req.query.range as string) || "all";
  const result = await adminService.getOverviewAnalytics(range);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Overview analytics retrieved successfully"));
});

export const getRevenueAnalytics = asyncHandler(async (req: Request, res: Response) => {
  const range = (req.query.range as string) || "30d";
  const result = await adminService.getRevenueAnalytics(range);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Revenue analytics retrieved successfully"));
});

export const getSettings = asyncHandler(async (_req: Request, res: Response) => {
  const result = await adminService.getSystemSettings();
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "System settings retrieved successfully"));
});

export const updateSettings = asyncHandler(async (req: Request, res: Response) => {
  const adminUserId = (req as any).user.id;
  const result = await adminService.updateSystemSettings(req.body, adminUserId);
  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "System settings updated successfully"));
});

export const exportEntity = asyncHandler(async (req: Request, res: Response) => {
  const entity = req.params.entity as any;
  const format = (req.query.format as any) || "csv";
  const result = await adminService.exportEntityData(entity, format);

  if (format === "csv") {
    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${entity}_export_${Date.now()}.csv"`,
    );
    return res.status(httpStatus.OK).send(result.content);
  }

  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Data exported successfully"));
});

export const getAuditLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await adminService.getAuditLogs(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Audit logs retrieved successfully",
    data: result.data,
    meta: result.meta,
  });
});

export const getLiveFleet = asyncHandler(async (_req: Request, res: Response) => {
  const result = await adminService.getLiveFleet();
  return res.status(httpStatus.OK).json(buildSuccessResponse(result, "Live fleet retrieved successfully"));
});

export const getFleetWebSocketInfo = asyncHandler(async (_req: Request, res: Response) => {
  return res.status(httpStatus.OK).json(
    buildSuccessResponse(
      {
        wsEndpoint: "/admin-ws",
        event: "fleet_update",
        description: "Connect to /admin-ws with Admin JWT to receive live driver telemetry broadcasts",
      },
      "Live fleet tracking socket info",
    ),
  );
});
