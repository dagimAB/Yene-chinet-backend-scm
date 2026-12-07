import type { Request, Response } from "express";
import httpStatus from "http-status";
import * as securityService from "../services/security.service";
import asyncHandler from "../utils/asyncHandler";

export const getOverview = asyncHandler(async (_req: Request, res: Response) => {
  const overview = await securityService.getSecurityOverview();
  return res.status(httpStatus.OK).json({
    success: true,
    data: overview,
  });
});

export const getAuditLogs = asyncHandler(async (req: Request, res: Response) => {
  const result = await securityService.getSecurityAuditLogs(req.query as any);
  return res.status(httpStatus.OK).json({
    success: true,
    data: result.data,
    meta: result.meta,
  });
});

export const exportAuditLogs = asyncHandler(async (_req: Request, res: Response) => {
  const csvData = await securityService.exportAuditLogsCsv();
  res.setHeader("Content-Type", "text/csv");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=yenechinet-audit-logs-${Date.now()}.csv`,
  );
  return res.status(httpStatus.OK).send(csvData);
});

export const getRoleMatrix = asyncHandler(async (_req: Request, res: Response) => {
  const matrix = securityService.getRoleMatrix();
  return res.status(httpStatus.OK).json({
    success: true,
    data: matrix,
  });
});

export const requestRoleChange = asyncHandler(async (req: Request, res: Response) => {
  const adminId = (req as any).user.id;
  const { targetUserId, requestedRole, reason } = req.body;
  const result = await securityService.requestRoleChange(
    adminId,
    targetUserId,
    requestedRole,
    reason,
  );
  return res.status(httpStatus.CREATED).json({
    success: true,
    message: "Role change request submitted. Awaiting secondary administrator approval.",
    data: result,
  });
});

export const getPendingRoleRequests = asyncHandler(async (_req: Request, res: Response) => {
  const requests = await securityService.getPendingRoleRequests();
  return res.status(httpStatus.OK).json({
    success: true,
    data: requests,
  });
});

export const approveRoleChange = asyncHandler(async (req: Request, res: Response) => {
  const approverAdminId = (req as any).user.id;
  const { requestId, approved } = req.body;
  const result = await securityService.approveRoleChange(
    approverAdminId,
    requestId,
    Boolean(approved),
  );
  return res.status(httpStatus.OK).json({
    success: true,
    message: approved
      ? "Role change approved and applied successfully."
      : "Role change request rejected.",
    data: result,
  });
});

export const getLockedAccounts = asyncHandler(async (_req: Request, res: Response) => {
  const locked = await securityService.getLockedAccounts();
  return res.status(httpStatus.OK).json({
    success: true,
    data: locked,
  });
});

export const unlockAccount = asyncHandler(async (req: Request, res: Response) => {
  const adminId = (req as any).user.id;
  const { targetUserId } = req.body;
  const result = await securityService.unlockAccount(adminId, targetUserId);
  return res.status(httpStatus.OK).json({
    success: true,
    data: result,
  });
});

export const generateMfa = asyncHandler(async (req: Request, res: Response) => {
  const userEmail = (req as any).user?.email || "admin@yenechinet.et";
  const mfaData = securityService.generateMfaSecret(userEmail);
  return res.status(httpStatus.OK).json({
    success: true,
    data: mfaData,
  });
});

export const triggerBackup = asyncHandler(async (req: Request, res: Response) => {
  const adminId = (req as any).user.id;
  const backup = await securityService.triggerSystemBackup(adminId);
  return res.status(httpStatus.OK).json({
    success: true,
    message: "Database backup completed, encrypted, and verified with SHA-256 checksum.",
    data: backup,
  });
});

export const testRestore = asyncHandler(async (req: Request, res: Response) => {
  const adminId = (req as any).user.id;
  const result = await securityService.testRestoreBackup(adminId);
  return res.status(httpStatus.OK).json({
    success: true,
    data: result,
  });
});
