import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as tripService from "../services/trip.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse } from "../utils/http.helper";
import CustomError from "../utils/customError";
import type { TripListQuery } from "../types";

export const getTripById = asyncHandler(async (req: Request, res: Response) => {
  const { tripId } = req.params as { tripId: string };
  const result = await tripService.getTripById(req.user!.id, tripId);

  return res
    .status(httpStatus.OK)
    .json(buildSuccessResponse(result, "Trip fetched successfully"));
});

export const updateTripStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.updateTripStatus(
      req.user!.id,
      tripId,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Trip status updated successfully"));
  },
);

export const getTripPhotos = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.getTripPhotos(req.user!.id, tripId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Trip photos fetched successfully"));
  },
);

export const getDriverLocation = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.getDriverLocation(req.user!.id, tripId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Driver location fetched successfully"));
  },
);

export const getTripRoute = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };

    // Bounds are enforced by validate(tripRouteSchema), whose parsed output is
    // now written back to req.query, so these are numbers already. The helper
    // re-checks finiteness as defence in depth: the service must never receive
    // NaN, which would produce a bogus OSRM path.
    const toCoordinate = (raw: unknown): number | undefined => {
      if (raw == null || raw === "") return undefined;
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        throw new CustomError(
          httpStatus.BAD_REQUEST,
          "Route origin coordinates must be finite numbers",
        );
      }
      return value;
    };

    const originLat = toCoordinate(req.query.originLat);
    const originLng = toCoordinate(req.query.originLng);

    const result = await tripService.getTripRoute(
      req.user!.id,
      tripId,
      originLat,
      originLng,
      req.user!.role,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Trip route fetched successfully"));
  },
);

export const getMyTrips = asyncHandler(
  async (req: Request, res: Response) => {
    // Safe to read the parsed query directly: validate(myTripsQuerySchema) has
    // now written back a validated enum array (page/limit coerced to numbers).
    const result = await tripService.getMyTrips(req.user!.id, req.query as TripListQuery);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Trips fetched successfully"));
  },
);

export const confirmPickup = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.confirmPickup(
      req.user!.id,
      tripId,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Pickup confirmed successfully"));
  },
);

export const confirmDelivery = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.confirmDelivery(
      req.user!.id,
      tripId,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Delivery confirmed successfully"));
  },
);

export const activateScheduledTrip = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.activateScheduledTrip(
      req.user!.id,
      tripId,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Scheduled trip activated successfully"));
  },
);

export const generatePhotoUploadUrl = asyncHandler(
  async (req: Request, res: Response) => {
    const result = await tripService.generatePhotoUploadUrl(
      req.user!.id,
      req.body,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Presigned upload URL generated successfully"),
      );
  },
);

export const reportDispute = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await tripService.reportDispute(
      req.user!.id,
      tripId,
      req.body,
    );

    return res
      .status(httpStatus.CREATED)
      .json(buildSuccessResponse(result, "Dispute reported successfully"));
  }
);
