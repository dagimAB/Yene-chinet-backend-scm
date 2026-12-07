import httpStatus from "http-status";
import prisma from "../config/prisma";
import type { CreateReviewInput, ReviewView, ReviewSummary } from "../types";
import CustomError from "../utils/customError";
import * as notificationService from "./notification.service";

const REVIEW_SELECT = {
  id: true,
  tripId: true,
  reviewerUserId: true,
  reviewedUserId: true,
  rating: true,
  reviewText: true,
  createdAt: true,
} as const;

type ReviewRecord = any;

const toReviewView = (review: ReviewRecord): ReviewView => ({
  id: review.id,
  tripId: review.tripId,
  reviewerUserId: review.reviewerUserId,
  reviewedUserId: review.reviewedUserId,
  rating: review.rating,
  reviewText: review.reviewText,
  createdAt: review.createdAt,
});

const getCompletedTripOrThrow = async (tripId: string): Promise<any> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: {
      freightRequest: {
        select: { customerUserId: true },
      },
    },
  });

  if (!trip) {
    throw new CustomError(httpStatus.NOT_FOUND, "Trip not found");
  }

  if (trip.status !== "delivered") {
    throw new CustomError(httpStatus.BAD_REQUEST, "Can only review completed trips");
  }

  return trip;
};

export const createReview = async (
  reviewerUserId: string,
  payload: CreateReviewInput,
): Promise<ReviewView> => {
  const trip = await getCompletedTripOrThrow(payload.tripId);

  const isCustomer = trip.freightRequest.customerUserId === reviewerUserId;
  const isDriver = trip.assignedDriverUserId === reviewerUserId;

  if (!isCustomer && !isDriver) {
    throw new CustomError(httpStatus.FORBIDDEN, "You are not part of this trip");
  }

  const reviewedUserId = isCustomer
    ? trip.assignedDriverUserId
    : trip.freightRequest.customerUserId;

  const existing = await prisma.review.findUnique({
    where: {
      tripId_reviewerUserId: {
        tripId: payload.tripId,
        reviewerUserId,
      },
    },
    select: { id: true },
  });

  if (existing) {
    throw new CustomError(httpStatus.CONFLICT, "You have already reviewed this trip");
  }

  const review = await prisma.$transaction(async (tx: any) => {
    const created = await tx.review.create({
      data: {
        tripId: payload.tripId,
        reviewerUserId,
        reviewedUserId,
        rating: payload.rating,
        reviewText: payload.reviewText ?? null,
      },
      select: REVIEW_SELECT,
    });

    if (reviewedUserId === trip.assignedDriverUserId) {
      const aggregate = await tx.review.aggregate({
        where: { reviewedUserId },
        _avg: { rating: true },
        _count: { rating: true },
      });

      await tx.driverProfile.update({
        where: { userId: reviewedUserId },
        data: {
          ratingAvg: aggregate._avg.rating ?? 0,
          ratingCount: aggregate._count.rating,
        },
      });
    }

    return created;
  });

  notificationService.createNotification(
    reviewedUserId,
    "push_title_new_review",
    "push_body_new_review",
    "rating",
    { tripId: payload.tripId, rating: String(payload.rating) },
  );

  return toReviewView(review);
};

export const getUserReviewSummary = async (
  userId: string,
): Promise<ReviewSummary> => {
  const aggregate = await prisma.review.aggregate({
    where: { reviewedUserId: userId },
    _avg: { rating: true },
    _count: { rating: true },
  });

  const allReviews = await prisma.review.findMany({
    where: { reviewedUserId: userId },
    select: { rating: true },
  });

  const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of allReviews) {
    distribution[r.rating] = (distribution[r.rating] || 0) + 1;
  }

  return {
    ratingAvg: aggregate._avg.rating ?? 0,
    ratingCount: aggregate._count.rating,
    distribution,
  };
};

export const getUserReviews = async (
  userId: string,
): Promise<any[]> => {
  const reviews = await prisma.review.findMany({
    where: { reviewedUserId: userId },
    select: {
      ...REVIEW_SELECT,
      reviewer: {
        select: {
          id: true,
          fullName: true,
        },
      },
      trip: {
        select: {
          id: true,
          status: true,
          freightRequest: {
            select: { requestNo: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return reviews.map((r: any) => ({
    ...toReviewView(r),
    reviewer: r.reviewer,
    trip: r.trip
      ? {
          id: r.trip.id,
          requestNo: r.trip.freightRequest?.requestNo,
        }
      : null,
  }));
};

export const getTripReviews = async (
  tripId: string,
): Promise<ReviewView[]> => {
  const reviews = await prisma.review.findMany({
    where: { tripId },
    select: {
      ...REVIEW_SELECT,
      reviewer: {
        select: {
          id: true,
          fullName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return reviews.map((r: any) => ({
    ...toReviewView(r),
    reviewer: r.reviewer,
  }));
};
