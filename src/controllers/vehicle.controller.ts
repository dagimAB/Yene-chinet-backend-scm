import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as vehicleService from "../services/vehicle.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse } from "../utils/http.helper";

export const createVehicle = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await vehicleService.createVehicle((req as any).user!.id, req.body);

    return res
      .status(httpStatus.CREATED)
      .json(buildSuccessResponse(result, "Vehicle created successfully"));
  },
);

export const listMyVehicles = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await vehicleService.listMyVehicles((req as any).user!.id);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Vehicles fetched successfully"));
  },
);

export const getVehicleById = asyncHandler(
  async (req: Request, res: Response) => {
    const { vehicleId } = req.params as { vehicleId: string };
    const result = await vehicleService.getVehicleById(
      (req as any).user!.id,
      vehicleId,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Vehicle fetched successfully"));
  },
);

export const updateVehicle = asyncHandler(
  async (req: Request, res: Response) => {
    const { vehicleId } = req.params as { vehicleId: string };
    const result = await vehicleService.updateVehicle(
      (req as any).user!.id,
      vehicleId,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Vehicle updated successfully"));
  },
);

export const updateVehicleStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { vehicleId } = req.params as { vehicleId: string };
    const result = await vehicleService.updateVehicleStatus(
      (req as any).user!.id,
      vehicleId,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Vehicle status updated successfully"));
  },
);

export const deleteVehicle = asyncHandler(
  async (req: Request, res: Response) => {
    const { vehicleId } = req.params as { vehicleId: string };
    const result = await vehicleService.deleteVehicle((req as any).user!.id, vehicleId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Vehicle deleted successfully"));
  },
);
