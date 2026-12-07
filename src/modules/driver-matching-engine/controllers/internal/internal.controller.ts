import type { Request, Response } from "express";
import httpStatus from "http-status";
import asyncHandler from "../../../../utils/asyncHandler";
import { buildSuccessResponse } from "../../../../utils/http.helper";
import { matchingService } from "../../services/matching";
import { monitoringService } from "../../services/monitoring";

export const internalMatchingController = {
  startMatch: asyncHandler(async (request: Request, response: Response) => {
    const { shipmentId } = request.body as { shipmentId: string };
    const result = await matchingService.startMatch(shipmentId);
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Match process executed"));
  }),

  expireOffer: asyncHandler(async (request: Request, response: Response) => {
    const { offerId } = request.body as { offerId: string };
    await matchingService.expireOffer(offerId);
    response.status(httpStatus.OK).json(buildSuccessResponse(null, "Offer expired"));
  }),

  tripCompleted: asyncHandler(async (request: Request, response: Response) => {
    const { driverUserId, rating } = request.body as { driverUserId: string; rating?: number };
    await matchingService.handleTripCompleted(driverUserId, rating);
    response.status(httpStatus.OK).json(buildSuccessResponse(null, "Score updated"));
  }),

  driverCancelled: asyncHandler(async (request: Request, response: Response) => {
    const { driverUserId, shipmentId } = request.body as { driverUserId: string; shipmentId: string };
    await matchingService.handleDriverCancelAfterAccept(driverUserId, shipmentId);
    response.status(httpStatus.OK).json(buildSuccessResponse(null, "Cancel penalty applied"));
  }),

  scoreEvent: asyncHandler(async (request: Request, response: Response) => {
    const event = request.body;
    await matchingService.handleScoreEvent(event);
    response.status(httpStatus.OK).json(buildSuccessResponse(null, "Score event processed"));
  }),

  insuranceExpiry: asyncHandler(async (_request: Request, response: Response) => {
    await matchingService.handleInsuranceExpiryCheck();
    response.status(httpStatus.OK).json(buildSuccessResponse(null, "Insurance check complete"));
  }),

  health: asyncHandler(async (_request: Request, response: Response) => {
    const activeMatches = monitoringService.getActiveMatchCount();
    const totalMatches = monitoringService.getTotalMatchCount();
    response.status(httpStatus.OK).json(
      buildSuccessResponse({ status: "healthy", activeMatches, totalMatches }, "Matching engine healthy"),
    );
  }),

  metrics: asyncHandler(async (_request: Request, response: Response) => {
    response.status(httpStatus.OK).json(
      buildSuccessResponse({
        activeMatchCount: monitoringService.getActiveMatchCount(),
        totalMatchCount: monitoringService.getTotalMatchCount(),
      }, "Metrics"),
    );
  }),
};
