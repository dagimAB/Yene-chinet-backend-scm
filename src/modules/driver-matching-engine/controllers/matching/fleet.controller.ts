import type { Request, Response } from "express";
import asyncHandler from "../../../../utils/asyncHandler";
import httpStatus from "http-status";
import prisma from "../../../../config/prisma";
import { buildSuccessResponse } from "../../../../utils/http.helper";
import CustomError from "../../../../utils/customError";

export const fleetController = {
  claim: asyncHandler(async (req: Request, res: Response) => {
    const shipmentId = String(req.params.shipmentId);
    const user = (req as any).user;
    if (!user) throw new CustomError(httpStatus.UNAUTHORIZED, "Not authenticated");
    if (user.role !== "fleet_owner") throw new CustomError(httpStatus.FORBIDDEN, "Requires fleet_owner role");

    const organization = await prisma.organization.findFirst({ where: { createdByUserId: user.id }, select: { id: true } });
    if (!organization) throw new CustomError(httpStatus.FORBIDDEN, "Fleet organization not found");

    await prisma.freightRequest.updateMany({ where: { id: shipmentId, status: "pending" }, data: { claimedByOrganizationId: organization.id, status: "matching" } });

    res.status(httpStatus.OK).json(buildSuccessResponse(null, "Job claimed by fleet"));
  }),

  assign: asyncHandler(async (req: Request, res: Response) => {
    const shipmentId = String(req.params.shipmentId);
    const { driverUserId } = req.body as { driverUserId: string };
    const user = (req as any).user;
    if (!user) throw new CustomError(httpStatus.UNAUTHORIZED, "Not authenticated");
    if (user.role !== "fleet_owner") throw new CustomError(httpStatus.FORBIDDEN, "Requires fleet_owner role");

    const organization = await prisma.organization.findFirst({ where: { createdByUserId: user.id }, select: { id: true } });
    if (!organization) throw new CustomError(httpStatus.FORBIDDEN, "Fleet organization not found");

    // Ensure driver belongs to same organization
    const driver = await prisma.driverProfile.findUnique({ where: { userId: driverUserId } });
    if (!driver || driver.organizationId !== organization.id) throw new CustomError(httpStatus.FORBIDDEN, "Driver not in your fleet");
    if (!driver.isEligibleForMatching) throw new CustomError(httpStatus.BAD_REQUEST, "Driver not eligible for assignment");

    const result = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.freightRequest.updateMany({ where: { id: shipmentId, status: { in: ["pending", "matching"] } }, data: { status: "driver_assigned" } });
      if (updated.count === 0) throw new CustomError(httpStatus.CONFLICT, "Shipment not available for assign");

      const driverRecord = await tx.driverProfile.findUnique({ where: { userId: driverUserId }, select: { activeVehicleId: true } });
      if (!driverRecord?.activeVehicleId) throw new CustomError(httpStatus.BAD_REQUEST, "Driver has no active vehicle");

      const trip = await tx.trip.create({ data: { freightRequestId: shipmentId, assignedDriverUserId: driverUserId, assignedVehicleId: driverRecord.activeVehicleId, status: "assigned" } });

      await tx.matchingRun.updateMany({ where: { freightRequestId: shipmentId, status: "running" }, data: { status: "assigned", finishedAt: new Date() } });

      return trip;
    });

    res.status(httpStatus.OK).json(buildSuccessResponse({ tripId: result.id }, "Driver assigned by fleet"));
  }),
};
