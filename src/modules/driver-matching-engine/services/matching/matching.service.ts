import prisma from "../../../../config/prisma";
import config from "../../../../config/config";
import logger from "../../../../config/logger";
import type { VehicleType } from "@prisma/client";
import httpStatus from "http-status";
import CustomError from "../../../../utils/customError";
import { calculateDriverPenalty } from "../../../../utils/penalty";
import { matcher } from "../../engine/matcher";
import { evaluateVehicleCompatibility } from "../../engine/vehicle-compatibility";
import { driverFairnessService } from "../fairness";
import { monitoringService } from "../monitoring";
import { notificationService } from "../notification";
import { returnTripService } from "../returnTrip.service";
import { socketEmitters } from "../../sockets/matching.socket";
import { geolocationService } from "../../services/geo";
import { calculateDistanceKilometers } from "../../utils/geo";
import dayjs from "dayjs";
import { matchingQueue, enqueueOfferExpire } from "../../queue/matching.queue";
import type { MatchResult, DriverScoreEvent } from "../../types/events.types";
import * as appNotificationService from "../../../../services/notification.service";
import * as paymentService from "../../../../services/payment.service";
import type { RefundOutcome } from "../../../../services/payment.service";

/* ── Response shape that the Flutter app expects ── */
interface OfferShipmentResponse {
  id: string;
  status: string;
  pickupLocation: string;
  dropoffLocation: string;
  // Full location details (nested objects, matching the shipment API format)
  pickup: {
    label: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    region: string | null;
    country: string | null;
    postalCode: string | null;
    latitude: number;
    longitude: number;
  };
  destination: {
    label: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    region: string | null;
    country: string | null;
    postalCode: string | null;
    latitude: number;
    longitude: number;
  };
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  cargoType: string;
  cargoDescription: string | null;
  weightKg: number | null;
  volumeM3: number | null;
  vehicleType: VehicleType | null;
  vehicleCategory: { id: string; code: string; name: string } | null;
  scheduleType: string | null;
  estimatedPrice: number;
  platformFee: number | null;
  vatAmount: number | null;
  breakdown: unknown;
  currency: string;
  fragile: boolean;
  requiresLiftgate: boolean;
  pickupTime: string | null;
  deliveryTime: string | null;
  customerName: string | null;
  customerPhone: string | null;
  distanceKm: number | null;
  cargoPhotos: string[];
}

interface OfferResponse {
  id: string;
  shipmentId: string;
  driverId: string;
  status: string;
  distanceMeters: number;
  etaSeconds: number;
  createdAt: Date;
  respondedAt: Date | null;
  tripId: string | null;
  shipment: OfferShipmentResponse;
}

/* ── Status normaliser: Prisma enum → Flutter contract ── */
const STATUS_MAP: Record<string, string> = {
  candidate: "pending",
  sent: "pending",
  viewed: "pending",
  accepted: "accepted",
  rejected: "rejected",
  expired: "expired",
  withdrawn: "withdrawn",
};

/* ── Transform a Prisma DriverOffer (with includes) into the contract shape ── */
async function toOfferResponse(offer: any): Promise<OfferResponse> {
  const fr = offer.freightRequest;
  const pkup = fr?.pickupLocation;
  const drop = fr?.dropoffLocation;
  const cust = fr?.customer;

  let tripId: string | null = null;
  if (offer.status === "accepted") {
    const trip = await prisma.trip.findFirst({
      where: { freightRequestId: offer.freightRequestId },
      select: { id: true },
    });
    tripId = trip?.id ?? null;
  }

  const isPreAcceptance = offer.status !== "accepted";
  const roundCoord = (val: number | null | undefined) => {
    if (val == null) return 0;
    return isPreAcceptance ? Math.round(val * 100) / 100 : val;
  };

  // True pickup→dropoff route distance, computed from the shipment's own
  // coordinates. (offer.distanceMeters stays as driver→pickup approach distance.)
  const routeDistanceKm = (() => {
    const lat1 = pkup?.latitude;
    const lng1 = pkup?.longitude;
    const lat2 = drop?.latitude;
    const lng2 = drop?.longitude;
    const missing = (lat?: number, lng?: number) =>
      lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) ||
      (lat === 0 && lng === 0);
    if (missing(lat1, lng1) || missing(lat2, lng2)) {
      return null;
    }
    return Math.round(calculateDistanceKilometers(lat1!, lng1!, lat2!, lng2!) * 10) / 10;
  })();

  return {
    id: offer.id,
    shipmentId: offer.freightRequestId,
    driverId: offer.driverUserId,
    status: STATUS_MAP[offer.status] ?? offer.status,
    distanceMeters: offer.distanceMeters,
    etaSeconds: offer.etaSeconds,
    createdAt: offer.createdAt,
    respondedAt: offer.respondedAt ?? null,
    tripId,
    shipment: {
      id: fr?.id ?? "",
      status: fr?.status ?? "",
      pickupLocation: pkup?.addressLine1 ?? "",
      dropoffLocation: drop?.addressLine1 ?? "",
      // Full nested location objects for rich address display on the driver app
      pickup: {
        label: pkup?.label ?? null,
        addressLine1: pkup?.addressLine1 ?? null,
        addressLine2: pkup?.addressLine2 ?? null,
        city: pkup?.city ?? null,
        region: pkup?.region ?? null,
        country: pkup?.country ?? null,
        postalCode: pkup?.postalCode ?? null,
        latitude: roundCoord(pkup?.latitude),
        longitude: roundCoord(pkup?.longitude),
      },
      destination: {
        label: drop?.label ?? null,
        addressLine1: drop?.addressLine1 ?? null,
        addressLine2: drop?.addressLine2 ?? null,
        city: drop?.city ?? null,
        region: drop?.region ?? null,
        country: drop?.country ?? null,
        postalCode: drop?.postalCode ?? null,
        latitude: roundCoord(drop?.latitude),
        longitude: roundCoord(drop?.longitude),
      },
      pickupLat: roundCoord(pkup?.latitude),
      pickupLng: roundCoord(pkup?.longitude),
      dropoffLat: roundCoord(drop?.latitude),
      dropoffLng: roundCoord(drop?.longitude),
      cargoType: fr?.cargoType ?? "",
      cargoDescription: fr?.cargoDescription ?? null,
      weightKg: fr?.weightKg ?? null,
      volumeM3: fr?.volumeM3 ?? null,
      vehicleType: fr?.truckType ?? offer.vehicle?.vehicleType ?? null,
      vehicleCategory: fr?.vehicleCategory
        ? {
            id: fr.vehicleCategory.id,
            code: fr.vehicleCategory.code,
            name: fr.vehicleCategory.name,
          }
        : null,
      scheduleType: fr?.scheduleType ?? null,
      estimatedPrice: fr?.estimatedPrice ?? 0,
      platformFee: fr?.platformFee ?? null,
      vatAmount: fr?.vatAmount ?? null,
      breakdown: fr?.breakdown ?? null,
      currency: fr?.currency ?? "ETB",
      fragile: fr?.fragile ?? false,
      requiresLiftgate: fr?.requiresLiftgate ?? false,
      pickupTime: fr?.pickupSchedule
        ? (() => {
            const d = new Date(fr.pickupSchedule);
            return isNaN(d.getTime()) ? null : d.toISOString();
          })()
        : null,
      deliveryTime: null,
      customerName: cust?.fullName ?? null,
      customerPhone: cust?.phone ?? null,
      distanceKm: routeDistanceKm,
      cargoPhotos: Array.isArray(fr?.photos)
        ? fr.photos.map((p: any) => (typeof p === "string" ? p : p.imageUrl)).filter(Boolean)
        : Array.isArray(fr?.cargoPhotos)
        ? fr.cargoPhotos
        : [],
    },
  };
}

export class MatchingService {
  async startMatch(shipmentId: string): Promise<MatchResult> {
    return matcher.startMatch(shipmentId);
  }

  async runAttempt(data: any): Promise<void> {
    return matcher.runAttempt(data);
  }

  async handleResponseTimeout(data: any): Promise<void> {
    return matcher.handleResponseTimeout(data);
  }

  async acceptOffer(offerId: string, driverUserId?: string): Promise<{ tripId: string }> {
    let freightRequestId = "";
    let driverId = "";
    let shouldRunPostLockActions = false;

    const result = await prisma.$transaction(async (transaction: any) => {
      const now = new Date();

      const offer = await transaction.driverOffer.findUnique({
        where: { id: offerId },
        include: { freightRequest: true },
      });
      if (!offer) throw new CustomError(httpStatus.NOT_FOUND, "Offer not found");
      if (driverUserId && offer.driverUserId !== driverUserId) {
        throw new CustomError(httpStatus.FORBIDDEN, "Offer does not belong to this driver");
      }

      freightRequestId = offer.freightRequestId;
      driverId = offer.driverUserId;

      if (offer.freightRequest?.status === "cancelled") {
        throw new CustomError(httpStatus.CONFLICT, "This shipment was cancelled by the customer");
      }
      if (offer.status === "withdrawn") {
        throw new CustomError(httpStatus.CONFLICT, "This offer is no longer available");
      }

      const isActiveStatus = ["candidate", "sent", "viewed"].includes(offer.status);
      const isAlreadyAccepted = offer.status === "accepted";
      if (!isActiveStatus && !isAlreadyAccepted) {
        throw new CustomError(httpStatus.CONFLICT, `Offer not active (${offer.status})`);
      }
      if (!isAlreadyAccepted && offer.expiresAt && offer.expiresAt <= now) {
        throw new CustomError(httpStatus.CONFLICT, "Offer expired");
      }

      const existingTrip = await transaction.trip.findUnique({
        where: { freightRequestId: offer.freightRequestId },
        select: { id: true, assignedDriverUserId: true },
      });
      const alreadyAssignedToSameDriver =
        existingTrip?.assignedDriverUserId === offer.driverUserId;

      const tripResult = await matcher.handleAcceptance(
        offer.freightRequestId,
        offer.driverUserId,
        transaction,
      );

      if (alreadyAssignedToSameDriver) {
        // A duplicate offer for a job this driver already owns is retry-safe: return
        // the existing trip without incrementing counters or locking a second price.
        await transaction.driverOffer.updateMany({
          where: {
            id: offerId,
            status: { in: ["candidate", "sent", "viewed"] },
          },
          data: { status: "withdrawn", respondedAt: now },
        });
      } else {
        // Claim the offer only after the shipment/trip claim succeeds. Every write below
        // shares the same transaction, so any conflict rolls the whole acceptance back.
        const accepted = await transaction.driverOffer.updateMany({
          where: {
            id: offerId,
            status: { in: ["candidate", "sent", "viewed"] },
            OR: [
              { expiresAt: null },
              { expiresAt: { gt: now } },
            ],
          },
          data: { status: "accepted", respondedAt: now },
        });

        if (accepted.count === 0) {
          const current = await transaction.driverOffer.findUnique({
            where: { id: offerId },
            select: { status: true, driverUserId: true },
          });
          const isIdempotentRetry =
            current?.status === "accepted" &&
            current.driverUserId === offer.driverUserId;
          if (!isIdempotentRetry) {
            throw new CustomError(
              httpStatus.CONFLICT,
              "Offer is no longer available for acceptance",
            );
          }
        } else {
          await transaction.driverProfile.update({
            where: { userId: offer.driverUserId },
            data: { acceptedJobs: { increment: 1 } },
          });
        }
      }

      // Lock the agreed price upon offer acceptance (Spec §8). Only backfill when no
      // price has been locked yet so retries never overwrite the agreed amount.
      const lockedPrice =
        offer.freightRequest.totalPrice ??
        offer.freightRequest.estimatedPrice ??
        0;

      await transaction.freightRequest.updateMany({
        where: { id: offer.freightRequestId, lockedPrice: null },
        data: {
          lockedPrice,
          lockedAt: now,
          totalPrice: lockedPrice,
        },
      });

      await transaction.driverOffer.updateMany({
        where: {
          freightRequestId: offer.freightRequestId,
          id: { not: offer.id },
          status: { in: ["candidate", "sent", "viewed"] },
        },
        data: { status: "withdrawn", respondedAt: now },
      });

      shouldRunPostLockActions = !existingTrip;
      return tripResult;
    });

    if (shouldRunPostLockActions && freightRequestId && driverId) {
      try {
        await driverFairnessService.recordAccepted(driverId);
        await matcher.postLockActions(freightRequestId, driverId, result.tripId);
      } catch (postErr) {
        logger.error({ postErr, freightRequestId, driverId }, "Failed to execute post-lock actions");
      }
    }

    if (shouldRunPostLockActions && freightRequestId) {
      try {
        const fr = await prisma.freightRequest.findUnique({
          where: { id: freightRequestId },
          select: { customerUserId: true, scheduleType: true },
        });

        if (fr?.customerUserId) {
          const isScheduled = fr.scheduleType === "scheduled";
          await appNotificationService.createNotification(
            fr.customerUserId,
            isScheduled ? "push_title_driver_reserved" : "push_title_offer_accepted",
            isScheduled ? "push_body_driver_reserved" : "push_body_offer_accepted",
            "offer_update",
            { freightRequestId, driverUserId: driverId },
          );
        }

        // Notify driver of the assignment/reservation
        await appNotificationService.createNotification(
          driverId,
          fr?.scheduleType === "scheduled" ? "push_title_scheduled_reserved" : "push_title_job_assigned",
          fr?.scheduleType === "scheduled" ? "push_body_scheduled_reserved" : "push_body_job_assigned",
          "job_offer",
          { freightRequestId, driverUserId: driverId },
        );
      } catch (err) {
        logger.error({ err, freightRequestId }, "Failed to send offer accepted notification");
      }
    }

    return result;
  }

  async rejectOffer(offerId: string, driverUserId?: string): Promise<void> {
    const result = await prisma.driverOffer.updateMany({
      where: {
        id: offerId,
        ...(driverUserId ? { driverUserId } : {}),
        status: { in: ["sent", "viewed"] },
      },
      data: { status: "rejected", respondedAt: new Date() },
    });

    if (result.count === 0) {
      const offer = await prisma.driverOffer.findUnique({ where: { id: offerId } });
      if (!offer) throw new CustomError(httpStatus.NOT_FOUND, "Offer not found");
      if (driverUserId && offer.driverUserId !== driverUserId) {
        throw new CustomError(httpStatus.FORBIDDEN, "Offer does not belong to this driver");
      }
      throw new CustomError(httpStatus.CONFLICT, `Offer not active (${offer.status})`);
    }

    const offer = await prisma.driverOffer.findUnique({ where: { id: offerId } });
    if (offer) {
      await driverFairnessService.recordRejection(offer.driverUserId);

      // Removed the early matching_failed trigger. The matching queue's timeout handler
      // will now properly wait for the configured timeout before advancing to the next attempt.

      logger.info({ driverUserId: offer.driverUserId, shipmentId: offer.freightRequestId }, "Driver rejected offer");
    }
  }

  async expireOffer(offerId: string): Promise<void> {
    const offer = await prisma.driverOffer.findUnique({ where: { id: offerId } });
    if (!offer) return;
    if (offer.status !== "sent" && offer.status !== "viewed") return;
    if (!offer.expiresAt) return;
    if (offer.expiresAt > new Date()) return;

    await prisma.driverOffer.updateMany({
      where: { id: offerId, status: { in: ["sent", "viewed"] } },
      data: { status: "expired", respondedAt: new Date() },
    });

    // If no remaining active offers for this FR, mark matching as failed
    const remainingActive = await prisma.driverOffer.count({
      where: {
        freightRequestId: offer.freightRequestId,
        status: { in: ["sent", "viewed"] },
        id: { not: offerId },
      },
    });
    if (remainingActive === 0) {
      await prisma.freightRequest.updateMany({
        where: { id: offer.freightRequestId, status: "matching" },
        data: { status: "matching_failed" },
      });
    }

    // Push notification is fire-and-forget — errors are logged internally by createNotification.
    void appNotificationService.createNotification(
      offer.driverUserId,
      "push_title_offer_expired",
      "push_body_offer_expired",
      "offer_expired",
      { offerId: offer.id, freightRequestId: offer.freightRequestId },
    );

    socketEmitters.offerExpired(offer.driverUserId, { offerId: offer.id, freightRequestId: offer.freightRequestId });
  }

  async handleTripCompleted(driverUserId: string, customerRating?: number, freightRequestId?: string): Promise<void> {
    logger.info({ driverUserId, customerRating }, "Trip completed");

    // ── Update driver profile (best-effort, non-critical) ──
    try {
      const profile = await prisma.driverProfile.findUnique({
        where: { userId: driverUserId },
        select: { ratingAvg: true, ratingCount: true },
      });

      const ratingUpdate: { ratingAvg: number; ratingCount: number } | undefined =
        customerRating !== undefined
          ? profile
            ? {
                ratingAvg: (profile.ratingAvg * profile.ratingCount + customerRating) / (profile.ratingCount + 1),
                ratingCount: profile.ratingCount + 1,
              }
            : { ratingAvg: customerRating, ratingCount: 1 }
          : undefined;

      await prisma.driverProfile.upsert({
        where: { userId: driverUserId },
        create: {
          userId: driverUserId,
          completedTrips: 1,
          ...(ratingUpdate ?? {}),
        },
        update: {
          completedTrips: { increment: 1 },
          ...(ratingUpdate ?? {}),
        },
      });

      if (customerRating !== undefined && customerRating < 3.0) {
        logger.warn({ driverUserId, rating: customerRating }, "Low rating streak");
      }
    } catch (err) {
      logger.warn({ driverUserId, err }, "Failed to update driver profile");
    }

    // ── Log route history and mark offer fulfilled (data-critical) ──
    // Operations are idempotent (findFirst, upsert, updateMany),
    // so retrying is safe. Retry once after a short delay.
    const MAX_RETRIES = 2;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        let resolvedFreightRequestId = freightRequestId;
        let trip: any = null;

        if (!resolvedFreightRequestId) {
          trip = await prisma.trip.findFirst({
            where: { assignedDriverUserId: driverUserId, status: "delivered" },
            orderBy: { completedAt: "desc" },
            include: { freightRequest: { include: { pickupLocation: true, dropoffLocation: true } } },
          });
          resolvedFreightRequestId = trip?.freightRequestId;
        } else {
          trip = await prisma.trip.findFirst({
            where: { assignedDriverUserId: driverUserId, freightRequestId: resolvedFreightRequestId },
            include: { freightRequest: { include: { pickupLocation: true, dropoffLocation: true } } },
          });
        }

        if (trip && resolvedFreightRequestId) {
          if (trip.freightRequest) {
            const originZone = trip.freightRequest.pickupLocation?.city ?? "unknown";
            const destinationZone = trip.freightRequest.dropoffLocation?.city ?? "unknown";

            if (originZone && destinationZone) {
              await prisma.routeHistory.upsert({
                where: {
                  driverUserId_originZone_destinationZone: {
                    driverUserId,
                    originZone,
                    destinationZone,
                  },
                },
                update: { tripCount: { increment: 1 } },
                create: {
                  driverUserId,
                  originZone,
                  destinationZone,
                  tripCount: 1,
                },
              });
            }
          }

          await prisma.driverOffer.updateMany({
            where: {
              driverUserId,
              freightRequestId: resolvedFreightRequestId,
              status: "accepted",
            },
            data: { status: "fulfilled" },
          });
        }

        break;
      } catch (err) {
        if (attempt < MAX_RETRIES) {
          logger.warn({ driverUserId, err, attempt }, "Route history / offer fulfillment failed, retrying");
          await new Promise((resolve) => setTimeout(resolve, 500));
        } else {
          logger.error({ driverUserId, err, attempt }, "Failed to log route history or mark offer fulfilled — data inconsistency");
        }
      }
    }

    // Suggest return trips to driver (fire-and-forget)
    try {
      void returnTripService.suggestReturnTripsForDriver(driverUserId);
    } catch (err) {
      logger.warn({ driverUserId, err }, "Return trip suggestion failed");
    }
  }

  async handleDriverCancelAfterAccept(driverUserId: string, shipmentId: string): Promise<void> {
    monitoringService.flagForReview(driverUserId, "POST_ACCEPT_CANCEL");

    const fr = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      select: { customerUserId: true, scheduleType: true, estimatedPrice: true, pickupSchedule: true },
    });

    if (fr?.scheduleType === "scheduled" && fr.pickupSchedule) {
      const hoursUntilPickup = (fr.pickupSchedule.getTime() - Date.now()) / 3600_000;
      if (hoursUntilPickup <= 2) {
        const price = typeof fr.estimatedPrice === "number" ? fr.estimatedPrice : 0;
        const penalty = price > 0 ? calculateDriverPenalty(price) : 0;
        if (penalty > 0) {
          await prisma.driverProfile.update({
            where: { userId: driverUserId },
            data: { penaltyBalance: { increment: penalty } },
          });
          logger.info({ driverUserId, penalty, shipmentId }, "Penalty applied for late cancel");
        }
      }
    }

    await prisma.driverProfile.update({
      where: { userId: driverUserId },
      data: {
        cancelledTrips: { increment: 1 },
        cancelledRecently: true,
        cancelledRecentlyAt: new Date(),
      },
    });

    // Notify customer about driver cancellation and rematching
    try {
      if (fr?.customerUserId) {
        await appNotificationService.createNotification(
          fr.customerUserId,
          "Driver Cancelled — Finding Replacement",
          fr.scheduleType === "scheduled" ? "push_body_driver_cancelled_scheduled" : "push_body_driver_cancelled",
          "driver_cancelled",
          { freightRequestId: shipmentId },
        );
      }
    } catch (err) {
      logger.error({ err, shipmentId }, "Failed to notify customer about driver cancellation");
    }

    matcher.startMatch(shipmentId).catch((err) => {
      logger.error({ err, shipmentId }, "Rematch after driver cancel failed");
    });
    logger.info({ driverUserId, shipmentId }, "Rematching after driver cancel");
  }

  async handleInsuranceExpiryCheck(): Promise<void> {
    logger.info("Daily insurance expiry check complete");
  }

  async clearRecentCancellationFlags(): Promise<void> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const result = await prisma.driverProfile.updateMany({
      where: { cancelledRecently: true, cancelledRecentlyAt: { lt: cutoff } },
      data: { cancelledRecently: false, cancelledRecentlyAt: null },
    });
    logger.info({ cleared: result.count }, "Cleared cancelled_recently flags");
  }

  async handleScoreEvent(event: DriverScoreEvent): Promise<void> {
    logger.info({ event }, "Score event handled");
  }

  async cancel(
    freightRequestId: string,
  ): Promise<{ cancelled: boolean; refund?: RefundOutcome }> {
    // Commit the cancellation FIRST, refund second. This guarantees the refund
    // is only ever issued for a shipment that was actually cancelled — the
    // guarded FR flip throws CONFLICT before any money moves when the shipment
    // is already delivered/in_transit/cancelled, so a 409 response can never
    // have triggered a refund. A refund that cannot complete synchronously
    // does NOT block the cancellation: the FR is still `cancelled` and the
    // H-2 `reconcileRefunds()` job refunds `paid` payments on `cancelled` FRs
    // on the next tick, so the customer is never left paid-but-cancelled with
    // no automatic recovery. The outcome is surfaced as `refund_pending`.
    // All state changes happen in one transaction so a crash cannot leave a
    // partial cancellation (e.g. matchingRun cancelled but FR still active).
    const activeOffers = await prisma.driverOffer.findMany({
      where: { freightRequestId, status: { in: ["candidate", "sent", "viewed"] } },
      select: { id: true, driverUserId: true },
    });

    await prisma.$transaction(async (tx: any) => {
      await tx.matchingRun.updateMany({
        where: { freightRequestId, status: { in: ["queued", "running"] } },
        data: { status: "cancelled", finishedAt: new Date() },
      });
      await tx.driverOffer.updateMany({
        where: { freightRequestId, status: { in: ["candidate", "sent", "viewed"] } },
        data: { status: "withdrawn", respondedAt: new Date() },
      });
      // Guarded FR flip: only cancels if the shipment hasn't already moved into
      // `delivered`/`in_transit` (or been cancelled) since the request began.
      // This closes the TOCTOU where a concurrent delivery confirm could otherwise
      // be overwritten `delivered -> cancelled`. Throwing aborts the whole
      // transaction (run/offers/trip updates are rolled back too).
      const frResult = await tx.freightRequest.updateMany({
        where: {
          id: freightRequestId,
          status: { notIn: ["delivered", "in_transit", "cancelled"] },
        },
        data: { status: "cancelled" },
      });
      if (frResult.count === 0) {
        throw new CustomError(
          httpStatus.CONFLICT,
          "Shipment is already in transit or delivered — cannot cancel",
        );
      }
      // Cancel any active trip tied to this shipment so the driver doesn't keep
      // an active trip for a cancelled request (ghost-trip guard).
      await tx.trip.updateMany({
        where: { freightRequestId, status: { notIn: ["delivered", "cancelled"] } },
        data: { status: "cancelled" },
      });
    });

    // Remove pending BullMQ jobs for this shipment
    try {
      const pendingJobs = await matchingQueue.getJobs(["waiting", "delayed", "prioritized"]);
      const shipmentJobs = pendingJobs.filter(
        (j) => j.data?.shipmentId === freightRequestId,
      );
      for (const job of shipmentJobs) {
        await job.remove();
      }
    } catch (err) {
      logger.warn({ freightRequestId, err }, "Failed to remove BullMQ jobs on cancel (non-fatal)");
    }

    for (const offer of activeOffers) {
      try {
        socketEmitters.offerWithdrawn(offer.driverUserId, {
          offerId: offer.id,
          freightRequestId,
        });
      } catch (err) {
        logger.warn({ err, offerId: offer.id }, "Failed to emit offerWithdrawn socket event");
      }
    }

    try {
      await notificationService.clearNotifiedDrivers(freightRequestId);
    } catch (err) {
      logger.warn({ freightRequestId, err }, "Failed to clear notified drivers on cancel");
    }

    // The FR is now definitely cancelled — attempt the refund. `refunded` /
    // `no_payment` proceed; a transport/gateway failure is downgraded to
    // `refund_pending` for the reconcile job rather than blocking.
    let refund: RefundOutcome | undefined;
    try {
      refund = await paymentService.refundPayment(freightRequestId);
    } catch (err) {
      refund = { outcome: "refund_failed", paymentId: "" };
      logger.error(
        { freightRequestId, err },
        "Failed to intercept refund check on cancellation (treating as refund_failed)",
      );
    }

    if (refund.outcome === "refunded") {
      logger.info(
        { freightRequestId, paymentId: refund.paymentId },
        "Refund initiated for cancelled shipment",
      );
    }

    // The FR is now cancelled. If the refund couldn't complete synchronously,
    // report `refund_pending` so the caller can surface "cancelled, refund
    // will follow" — the reconcile job handles the actual refund.
    if (refund.outcome === "refund_failed") {
      logger.warn(
        { freightRequestId, paymentId: refund.paymentId },
        "Shipment cancelled but refund could not be initiated — marked refund_pending for reconciliation",
      );
      return {
        cancelled: true,
        refund: { outcome: "refund_pending", paymentId: refund.paymentId },
      };
    }

    return { cancelled: true, refund };
  }

  async status(freightRequestId: string) {
    const run = await prisma.matchingRun.findFirst({
      where: { freightRequestId },
      orderBy: { createdAt: "desc" },
      include: { offers: { orderBy: { createdAt: "desc" }, take: 10 } },
    });
    if (!run) throw new CustomError(httpStatus.NOT_FOUND, "No matching run found");
    return run;
  }

  async candidates(freightRequestId: string) {
    return prisma.driverOffer.findMany({
      where: { freightRequestId, status: "candidate" },
      orderBy: { score: "desc" },
      take: 50,
    });
  }

  async selectDriver(shipmentId: string, driverUserId: string): Promise<{ offerId: string }> {
    const fr = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      select: {
        status: true,
        weightKg: true,
        volumeM3: true,
        truckType: true,
        vehicleCategoryId: true,
      },
    });
    if (!fr) throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
    if (fr.status !== "pending" && fr.status !== "scheduled") {
      throw new CustomError(httpStatus.CONFLICT, "Shipment is not available for manual selection");
    }

    const driver = await prisma.driverProfile.findUnique({
      where: { userId: driverUserId },
      include: {
        activeVehicle: {
          select: {
            id: true,
            vehicleType: true,
            vehicleCategoryId: true,
            capacityKg: true,
            capacityM3: true,
            status: true,
          },
        },
      },
    });
    if (!driver) throw new CustomError(httpStatus.NOT_FOUND, "Driver not found");
    if (!driver.activeVehicleId || !driver.activeVehicle) {
      throw new CustomError(httpStatus.BAD_REQUEST, "Driver has no active vehicle");
    }
    if (!driver.isEligibleForMatching || driver.activeDispute) {
      throw new CustomError(httpStatus.BAD_REQUEST, "Driver is not eligible for assignment");
    }

    const compatibility = evaluateVehicleCompatibility({
      vehicle: driver.activeVehicle,
      cargoWeightKilograms: fr.weightKg,
      cargoVolumeM3: fr.volumeM3,
      requiredVehicleType: fr.truckType,
      requiredVehicleCategoryId: fr.vehicleCategoryId,
    });
    if (!compatibility.compatible) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `Driver vehicle is not compatible with this shipment (${compatibility.reason})`,
      );
    }

    const activeTrip = await prisma.trip.findFirst({
      where: { assignedDriverUserId: driverUserId, status: { in: ["assigned", "driver_arriving", "cargo_picked", "in_transit"] } },
    });
    if (activeTrip) throw new CustomError(httpStatus.CONFLICT, "Driver is currently on an active trip");

    // Cancel any pending BullMQ matching jobs for this shipment
    try {
      const pendingJobs = await matchingQueue.getJobs(["waiting", "delayed", "prioritized"]);
      for (const job of pendingJobs) {
        if (job.data?.shipmentId === shipmentId) {
          await job.remove();
          logger.info({ shipmentId, jobId: job.id }, "Cancelled pending matching job for manual selection");
        }
      }
    } catch (err) {
      logger.warn({ shipmentId, err }, "Failed to cancel BullMQ jobs (non-fatal)");
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.freightRequest.updateMany({
        where: { id: shipmentId, status: { in: ["pending", "scheduled"] } },
        data: { status: "matching" },
      });
      if (updated.count === 0) {
        throw new CustomError(httpStatus.CONFLICT, "Shipment is already being matched");
      }

      const offer = await tx.driverOffer.create({
        data: {
          freightRequestId: shipmentId,
          driverUserId,
          vehicleId: driver.activeVehicleId!,
          status: "sent",
          score: 1,
          distanceMeters: 0,
          etaSeconds: 0,
          sentAt: new Date(),
          expiresAt: dayjs().add(5, "minute").toDate(),
        },
      });

      void enqueueOfferExpire({ offerId: offer.id }, 5 * 60 * 1000);

      return { offerId: offer.id };
    });

    try {
      socketEmitters.offerNew(driverUserId, {
        shipmentId,
        offerId: result.offerId,
        type: "new_offer",
      });
      await appNotificationService.createNotification(
        driverUserId,
        "New Job Offer",
        "A customer has selected you for a shipment delivery",
        "job_offer",
        { freightRequestId: shipmentId, offerId: result.offerId },
      );
    } catch (err) {
      logger.warn({ err, shipmentId, driverUserId }, "Failed to notify manually selected driver");
    }

    return result;
  }

  async eligibleDrivers(
    pickupLocation: any,
    requirements?: {
      cargoWeightKilograms?: number | null;
      cargoVolumeM3?: number | null;
      requiredVehicleType?: string | null;
      requiredVehicleCategoryId?: string | null;
    },
  ): Promise<any[]> {
    const drivers = await prisma.driverProfile.findMany({
      where: {
        onlineStatus: true,
        approvalStatus: "verified",
        isEligibleForMatching: true,
        activeDispute: false,
        activeVehicleId: { not: null },
        OR: [{ insuranceExpiry: null }, { insuranceExpiry: { gte: new Date() } }],
        activeVehicle: { is: { status: "active" } },
      },
      include: {
        user: { select: { id: true, fullName: true } },
        activeVehicle: {
          select: {
            id: true,
            vehicleType: true,
            vehicleCategoryId: true,
            plateNumber: true,
            model: true,
            capacityKg: true,
            capacityM3: true,
            status: true,
          },
        },
      },
      take: 50,
    });

    const [onlineDriverIds, activeTripDriverIds] = await Promise.all([
      geolocationService.getOnlineDriverUserIds(),
      prisma.trip.findMany({
        where: {
          assignedDriverUserId: { in: drivers.map((d: any) => d.userId) as string[] },
          status: { in: ["assigned", "driver_arriving", "cargo_picked", "in_transit"] },
        },
        select: { assignedDriverUserId: true },
      }),
    ]);
    const busyIds = new Set(activeTripDriverIds.map((t: any) => t.assignedDriverUserId));

    const eligibleOnlineDrivers = drivers.filter(
      (d: any) => onlineDriverIds.has(d.userId) && !busyIds.has(d.userId),
    );

    const locationResults = await Promise.all(
      eligibleOnlineDrivers.map((d: any) => geolocationService.getFreshLocation(d.userId)),
    );

    const results: any[] = [];
    for (let i = 0; i < eligibleOnlineDrivers.length; i++) {
      const driver = eligibleOnlineDrivers[i];
      const location = locationResults[i];

      const pickupLat = typeof pickupLocation?.latitude === "number" ? pickupLocation.latitude : 0;
      const pickupLng = typeof pickupLocation?.longitude === "number" ? pickupLocation.longitude : 0;
      const distanceKm = location
        ? calculateDistanceKilometers(pickupLat, pickupLng, location.latitude, location.longitude)
        : 0;

      const compatibility = evaluateVehicleCompatibility({
        vehicle: driver.activeVehicle,
        cargoWeightKilograms: requirements?.cargoWeightKilograms,
        cargoVolumeM3: requirements?.cargoVolumeM3,
        requiredVehicleType: requirements?.requiredVehicleType,
        requiredVehicleCategoryId: requirements?.requiredVehicleCategoryId,
      });

      results.push({
        driverUserId: driver.userId,
        fullName: driver.user?.fullName ?? "",
        vehicleType: driver.activeVehicle?.vehicleType ?? "",
        plateNumber: driver.activeVehicle?.plateNumber ?? "",
        model: driver.activeVehicle?.model ?? "",
        capacityKg: driver.activeVehicle?.capacityKg ?? 0,
        capacityM3: driver.activeVehicle?.capacityM3 ?? null,
        distanceKm: Math.round(distanceKm * 10) / 10,
        etaMinutes: Math.max(1, Math.round((distanceKm / 30) * 60)),
        ratingAvg: driver.ratingAvg,
        completedTrips: driver.completedTrips,
        autoCompatible: compatibility.compatible,
        autoIncompatibilityReason: compatibility.reason ?? null,
      });
    }

    results.sort((a: any, b: any) => a.distanceKm - b.distanceKm);
    return results;
  }

  async withdrawStaleCandidates(): Promise<{ withdrawn: number }> {
    const cutoff = dayjs().subtract(config.matching.candidateStaleMinutes, "minute").toDate();
    const result = await prisma.driverOffer.updateMany({
      where: { status: "candidate", createdAt: { lt: cutoff } },
      data: { status: "withdrawn", respondedAt: new Date() },
    });
    return { withdrawn: result.count };
  }

  async listOffers(filter?: { driverUserId?: string; status?: string }): Promise<OfferResponse[]> {
    const where: any = {};
    if (filter?.driverUserId) where.driverUserId = filter.driverUserId;
    if (filter?.status) {
      if (filter.status === "pending") {
        where.status = { in: ["candidate", "sent", "viewed"] };
        where.AND = [
          {
            OR: [
              { expiresAt: null },
              { expiresAt: { gt: new Date() } },
            ],
          },
          {
            freightRequest: {
              status: { in: ["matching", "pending", "scheduled"] },
            },
          },
        ];
      } else {
        where.status = filter.status;
      }
    }

    const offers = await prisma.driverOffer.findMany({
      where,
      include: {
        freightRequest: {
          include: {
            pickupLocation: true,
            dropoffLocation: true,
            vehicleCategory: true,
            customer: { select: { id: true, fullName: true, phone: true } },
            photos: true,
          },
        },
        vehicle: { select: { vehicleType: true, plateNumber: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    return Promise.all(offers.map(toOfferResponse));
  }

  async getOffer(offerId: string, userId?: string, role?: string): Promise<OfferResponse> {
    const offer = await prisma.driverOffer.findUnique({
      where: { id: offerId },
      include: {
        freightRequest: {
          include: {
            pickupLocation: true,
            dropoffLocation: true,
            vehicleCategory: true,
            customer: { select: { id: true, fullName: true, phone: true } },
            photos: true,
          },
        },
        vehicle: { select: { vehicleType: true, plateNumber: true } },
      },
    });
    if (!offer) throw new CustomError(httpStatus.NOT_FOUND, "Offer not found");

    if (userId && role !== "admin") {
      const isDriver = offer.driverUserId === userId;
      const isCustomer = offer.freightRequest?.customer?.id === userId;
      if (!isDriver && !isCustomer) {
        throw new CustomError(httpStatus.FORBIDDEN, "Access denied");
      }
    }

    return await toOfferResponse(offer);
  }
}

export const matchingService = new MatchingService();
