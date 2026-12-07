import type { Request, Response } from "express";
import httpStatus from "http-status";
import asyncHandler from "../../../../utils/asyncHandler";
import { buildSuccessResponse } from "../../../../utils/http.helper";
import { matchingService } from "../../services/matching";

export const offerController = {
  list: asyncHandler(async (request: Request, response: Response) => {
    const driverUserId = (request as any).user?.id;
    const status = typeof request.query.status === "string" ? request.query.status : undefined;
    const offers = await matchingService.listOffers({ driverUserId, status });
    response.status(httpStatus.OK).json(buildSuccessResponse({
      items: offers,
      total: offers.length,
      page: 1,
      limit: 50,
      hasMore: false,
    }, "Job invitations"));
  }),

  get: asyncHandler(async (request: Request, response: Response) => {
    const offerId = String(request.params.offerId);
    const userId = (request as any).user?.id;
    const role = (request as any).user?.role;
    const offer = await matchingService.getOffer(offerId, userId, role);
    response.status(httpStatus.OK).json(buildSuccessResponse(offer, "Job invitation"));
  }),

  accept: asyncHandler(async (request: Request, response: Response) => {
    const offerId = String(request.params.offerId);
    const driverUserId = (request as any).user?.id;
    const result = await matchingService.acceptOffer(offerId, driverUserId);
    response.status(httpStatus.OK).json(buildSuccessResponse(result, "Job invitation accepted"));
  }),

  reject: asyncHandler(async (request: Request, response: Response) => {
    const offerId = String(request.params.offerId);
    const driverUserId = (request as any).user?.id;
    await matchingService.rejectOffer(offerId, driverUserId);
    response.status(httpStatus.NO_CONTENT).send();
  }),
};
