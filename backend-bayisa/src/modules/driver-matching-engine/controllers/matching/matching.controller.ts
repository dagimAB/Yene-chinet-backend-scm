import httpStatus from "http-status";
import type { Request, Response } from "express";
import asyncHandler from "../../../../utils/asyncHandler";
import { buildSuccessResponse } from "../../../../utils/http.helper";
import { matchingService } from "../../services/matching";
import prisma from "../../../../config/prisma";
import CustomError from "../../../../utils/customError";

export const matchingController = {
  start: asyncHandler(async (request: Request, response: Response) => {
    const shipmentId = String(request.params.shipmentId);
    const user = (request as any).user;
    const fr = await prisma.freightRequest.findUnique({ where: { id: shipmentId }, select: { customerUserId: true } });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.customerUserId !== user.id && user.role !== "admin") {
      throw new CustomError(httpStatus.FORBIDDEN, "Not authorized to start matching for this shipment");
    }
    const result = await matchingService.startMatch(shipmentId);
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Matching initiated"));
  }),

  status: asyncHandler(async (request: Request, response: Response) => {
    const shipmentId = String(request.params.shipmentId);
    const user = (request as any).user;
    const fr = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      select: { customerUserId: true },
    });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.customerUserId !== user.id && user.role !== "admin") {
      throw new CustomError(httpStatus.FORBIDDEN, "Not authorized to view matching status");
    }
    const result = await matchingService.status(shipmentId);
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Matching status"));
  }),

  cancel: asyncHandler(async (request: Request, response: Response) => {
    const shipmentId = String(request.params.shipmentId);
    const user = (request as any).user;
    const fr = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      select: { customerUserId: true, status: true },
    });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.customerUserId !== user.id && user.role !== "admin") {
      throw new CustomError(httpStatus.FORBIDDEN, "Not authorized to cancel this shipment");
    }
    // Money/ops safety: a shipment that is already moving/delivered cannot be
    // cancelled (the driver may be paid) — prevents cancel + refund double-payout
    // loss. An already-cancelled request is rejected up front with a clear
    // message instead of falling through into the guarded FR flip.
    if (
      fr.status === "delivered" ||
      fr.status === "in_transit" ||
      fr.status === "cancelled"
    ) {
      throw new CustomError(
        httpStatus.CONFLICT,
        "Cannot cancel a shipment that is already in transit, delivered, or cancelled",
      );
    }
    const result = await matchingService.cancel(shipmentId);
    if (result.refund?.outcome === "refund_pending") {
      // The request is cancelled, but the refund did not complete synchronously.
      // Return success with a notice so the customer sees "cancelled — refund
      // will be returned shortly"; the reconcile job completes the refund.
      return response
        .status(httpStatus.OK)
        .json(
          buildSuccessResponse(
            { ...result, message: "Cancelled — refund will be returned shortly." },
            "Request cancelled; refund pending",
          ),
        );
    }
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Matching cancelled"));
  }),

  candidates: asyncHandler(async (request: Request, response: Response) => {
    const shipmentId = String(request.params.shipmentId);
    const user = (request as any).user;
    const fr = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      select: { customerUserId: true },
    });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.customerUserId !== user.id && user.role !== "admin") {
      throw new CustomError(httpStatus.FORBIDDEN, "Not authorized to view matching candidates");
    }
    const result = await matchingService.candidates(shipmentId);
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Matching candidates"));
  }),

  selectDriver: asyncHandler(async (request: Request, response: Response) => {
    const shipmentId = String(request.params.shipmentId);
    const { driverUserId } = request.body as { driverUserId: string };
    const user = (request as any).user;
    if (!driverUserId) throw new CustomError(httpStatus.BAD_REQUEST, "driverUserId is required");

    const fr = await prisma.freightRequest.findUnique({ where: { id: shipmentId }, select: { customerUserId: true, status: true } });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.customerUserId !== user.id && user.role !== "admin") {
      throw new CustomError(httpStatus.FORBIDDEN, "Not authorized to select driver for this shipment");
    }

    const result = await matchingService.selectDriver(shipmentId, driverUserId);
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Driver selected"));
  }),

  eligibleDrivers: asyncHandler(async (request: Request, response: Response) => {
    const shipmentId = String(request.params.shipmentId);
    const user = (request as any).user;
    const fr = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      select: {
        pickupLocationId: true,
        pickupLocation: true,
        customerUserId: true,
        weightKg: true,
        volumeM3: true,
        truckType: true,
        vehicleCategoryId: true,
      },
    });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.customerUserId !== user.id && user.role !== "admin") {
      throw new CustomError(httpStatus.FORBIDDEN, "Not authorized to view eligible drivers");
    }

    const result = await matchingService.eligibleDrivers(fr.pickupLocation, {
      cargoWeightKilograms: fr.weightKg,
      cargoVolumeM3: fr.volumeM3,
      requiredVehicleType: fr.truckType,
      requiredVehicleCategoryId: fr.vehicleCategoryId,
    });
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Eligible drivers"));
  }),
};
