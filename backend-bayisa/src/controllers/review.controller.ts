import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as reviewService from "../services/review.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse } from "../utils/http.helper";

export const createReview = asyncHandler(async (req: Request, res: Response) => {
  const result = await reviewService.createReview(req.user!.id, req.body);

  return res
    .status(httpStatus.CREATED)
    .json(buildSuccessResponse(result, "Review created successfully"));
});

export const getUserReviewSummary = asyncHandler(
  async (req: Request, res: Response) => {
    const { userId } = req.params as { userId: string };
    const result = await reviewService.getUserReviewSummary(userId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Review summary fetched successfully"));
  },
);

export const getUserReviews = asyncHandler(
  async (req: Request, res: Response) => {
    const { userId } = req.params as { userId: string };
    const result = await reviewService.getUserReviews(userId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Reviews fetched successfully"));
  },
);

export const getTripReviews = asyncHandler(
  async (req: Request, res: Response) => {
    const { tripId } = req.params as { tripId: string };
    const result = await reviewService.getTripReviews(tripId);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(result, "Trip reviews fetched successfully"));
  },
);
