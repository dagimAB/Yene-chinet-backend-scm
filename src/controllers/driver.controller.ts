import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as driverService from "../services/driver.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse } from "../utils/http.helper";
import { geolocationService } from "../modules/driver-matching-engine/services/geo";

const DEFAULT_NEARBY_RADIUS_KM = 10;
const MIN_NEARBY_RADIUS_KM = 1;
const NEARBY_QUANTIZE = 1000;

export const registerDriver = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await driverService.registerDriver(
      (req as any).user!.id,
      req.body,
    );

    return res
      .status(httpStatus.CREATED)
      .json(
        buildSuccessResponse(
          result,
          "Driver registration completed successfully",
        ),
      );
  },
);

export const getCurrentDriverProfile = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await driverService.getCurrentDriverProfile(
      (req as any).user!.id,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Driver details fetched successfully"),
      );
  },
);

export const getOnlineDriversCount = asyncHandler(
  async (req: Request, res: Response) => {
    const count = await driverService.getOnlineDriversCount();

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse({ count }, "Online drivers count fetched"));
  },
);

/**
 * Returns anonymous, nearby **online driver** markers for the discovery map
 * (C-11). Privacy-first: only coordinates + distance are returned — no driver
 * identity, vehicle, or PII. Reads the live Redis GEO index that drivers
 * already update via sockets.
 */
export const getNearbyDrivers = asyncHandler(
  async (req: Request, res: Response) => {
    const latitude = Number(req.query.lat);
    const longitude = Number(req.query.lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json(buildSuccessResponse([], "Invalid location parameters"));
    }

    const radiusRaw = Number(req.query.radiusKm);
    const clampedRadius =
      Number.isFinite(radiusRaw) && radiusRaw > 0
        ? Math.min(Math.max(radiusRaw, MIN_NEARBY_RADIUS_KM), DEFAULT_NEARBY_RADIUS_KM)
        : DEFAULT_NEARBY_RADIUS_KM;
    const limitRaw = Number(req.query.limit);
    const limit =
      Number.isFinite(limitRaw) && limitRaw > 0
        ? Math.min(Math.floor(limitRaw), 100)
        : 60;

    const drivers = await geolocationService.getDriversInRadius(
      latitude,
      longitude,
      clampedRadius,
      limit,
    );

    // Coordinates are quantized to ~0.001° (~111 m grid) so the public map
    // cannot be used to track a specific driver's exact live position over
    // time. Distance is already rounded for the same reason.
    const result = drivers.map((d) => ({
      latitude: Math.round(d.coordinates.latitude * NEARBY_QUANTIZE) / NEARBY_QUANTIZE,
      longitude: Math.round(d.coordinates.longitude * NEARBY_QUANTIZE) / NEARBY_QUANTIZE,
      distanceKm: Number(d.distance.toFixed(2)),
    }));

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(
          result,
          "Nearby drivers fetched successfully",
        ),
      );
  },
);

export const updateCurrentDriver = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await driverService.updateCurrentDriver(
      (req as any).user!.id,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Driver details updated successfully"),
      );
  },
);

export const getDriverEligibilityStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await driverService.getDriverEligibilityStatus(
      (req as any).user!.id,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Driver eligibility status fetched"),
      );
  },
);

export const updateCurrentDriverStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await driverService.updateCurrentDriverStatus(
      (req as any).user!.id,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Driver status updated successfully"));
  },
);
