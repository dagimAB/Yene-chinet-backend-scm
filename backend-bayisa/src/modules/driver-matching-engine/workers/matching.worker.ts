import prisma from "../../../config/prisma";
import { matchingService } from "../services/matching";
import { matcher } from "../engine/matcher";
import { calculateDriverPenalty } from "../../../utils/penalty";
import { sendToDeadLetterQueue, matchingAttemptDeadLetterQueue } from "../queue/dead-letter-queue";
import { matchingQueue, enqueueMatchingAttempt } from "../queue/matching.queue";
import { SEARCH_RADII_KILOMETERS } from "../config/scoring.config";
import type { MatchingAttemptJob, MatchingWaitResponseJob, OfferExpireJob, CandidateCleanupJob, InsuranceExpiryCheckJob, ScheduledMatchJob, ScheduledReminderJob, ScheduleOverdueCheckJob, SurgeDetectionJob, RefundReconciliationJob, CancelledRecentClearJob } from "../queue/matching.queue";
import { reconcileRefunds } from "../../../services/payment.service";
import { surgeService } from "../services/surge.service";
import { socketEmitters, getIO, driverRoom } from "../sockets/matching.socket";
import logger from "../../../config/logger";
import { createNotification } from "../../../services/notification.service";

export const matchingWorkerHandlers = {
  async processMatchingAttempt(data: MatchingAttemptJob): Promise<void> {
    try {
      logger.info({ shipmentId: data.shipmentId, attemptNumber: data.attemptNumber, searchRadiusKilometers: data.searchRadiusKilometers }, "Processing match attempt");
      await matchingService.runAttempt(data);
    } catch (error: any) {
      logger.error({ error, shipmentId: data.shipmentId, attemptNumber: data.attemptNumber }, "Match attempt failed");
      await sendToDeadLetterQueue(matchingAttemptDeadLetterQueue, "matching.attempt", data, error, data.attemptNumber);
      throw error;
    }
  },

  async processWaitResponse(data: MatchingWaitResponseJob): Promise<void> {
    logger.info({ shipmentId: data.shipmentId, attemptNumber: data.attemptNumber }, "Processing wait response timeout");
    await matchingService.handleResponseTimeout(data);
  },

  async expireOffer(data: OfferExpireJob): Promise<void> {
    await matchingService.expireOffer(data.offerId);
  },

  async cleanupCandidates(_data: CandidateCleanupJob): Promise<void> {
    const result = await matchingService.withdrawStaleCandidates();
    logger.info({ withdrawn: result.withdrawn }, "Stale candidates cleaned");
  },

  async insuranceExpiryCheck(_data: InsuranceExpiryCheckJob): Promise<void> {
    await matchingService.handleInsuranceExpiryCheck();
  },

  async processRefundReconciliation(_data: RefundReconciliationJob): Promise<void> {
    const handled = await reconcileRefunds();
    if (handled > 0) {
      logger.info({ handled }, "Refund reconciliation pass handled payments");
    }
  },

  async processCancelledRecentClear(_data: CancelledRecentClearJob): Promise<void> {
    await matchingService.clearRecentCancellationFlags();
  },

  async processScheduledReminder(data: ScheduledReminderJob): Promise<void> {
    const { shipmentId } = data;
    try {
      const fr = await prisma.freightRequest.findUnique({
        where: { id: shipmentId },
        select: {
          customerUserId: true,
          scheduleType: true,
          pickupSchedule: true,
          status: true,
        },
      });

      if (!fr || fr.scheduleType !== "scheduled") return;
      if (["cancelled", "delivered", "matching", "matching_failed", "pending"].includes(fr.status)) return;

      // Notify customer 24h before scheduled pickup
      if (fr.customerUserId && fr.pickupSchedule) {
        await createNotification(
          fr.customerUserId,
          "Upcoming Scheduled Pickup Reminder",
          `Your scheduled pickup is tomorrow at ${fr.pickupSchedule.toLocaleTimeString()}. Please be ready.`,
          "schedule_reminder",
          { freightRequestId: shipmentId },
        );
      }

      // Notify assigned driver if one exists
      const trip = await prisma.trip.findFirst({
        where: { freightRequestId: shipmentId, status: "scheduled" },
        select: { assignedDriverUserId: true, scheduledPickupAt: true },
      });

      if (trip?.assignedDriverUserId && trip.scheduledPickupAt) {
        await createNotification(
          trip.assignedDriverUserId,
          "Upcoming Scheduled Pickup Reminder",
          `You have a scheduled pickup tomorrow at ${trip.scheduledPickupAt.toLocaleTimeString()}. Please be prepared.`,
          "schedule_reminder",
          { freightRequestId: shipmentId },
        );
      }

      try {
        socketEmitters.scheduledReminder(shipmentId, {
          message: "Your scheduled pickup is tomorrow. Please be ready.",
        });
      } catch (err) {
        logger.warn({ shipmentId, err }, "Failed to emit scheduled reminder socket event");
      }

      logger.info({ shipmentId }, "Scheduled 24h reminder sent");
    } catch (err) {
      logger.error({ err, shipmentId }, "Failed to process scheduled reminder");
    }
  },

  async processScheduleOverdueCheck(_data: ScheduleOverdueCheckJob): Promise<void> {
    // ===== 1a. Cancel scheduled/pending shipments past pickup =====
    // These never had a driver assigned and never reached matching — cancel cleanly
    const overdueUnmatched = await prisma.freightRequest.findMany({
      where: {
        status: { in: ["scheduled", "pending"] },
        scheduleType: "scheduled",
        pickupSchedule: { lt: new Date() },
        updatedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) },
        NOT: { trip: { is: { status: "scheduled" } } },
      },
      select: { id: true, pickupSchedule: true, customerUserId: true },
    });

    for (const shipment of overdueUnmatched) {
      try {
        const cancelResult = await prisma.freightRequest.updateMany({
          where: { id: shipment.id, status: { in: ["scheduled", "pending"] } },
          data: { status: "cancelled" },
        });
        if (cancelResult.count === 0) {
          logger.warn({ shipmentId: shipment.id }, "Overdue cancellation skipped — FR status changed");
          continue;
        }

        const job = await matchingQueue.getJob(`emergency-${shipment.id}`);
        if (job) await job.remove();

        if (shipment.customerUserId) {
          await createNotification(
            shipment.customerUserId,
            "push_title_scheduled_cancelled",
            "push_body_scheduled_cancelled_overdue",
            "schedule_overdue",
            { freightRequestId: shipment.id },
          );
        }
      } catch (err) {
        logger.error({ err, shipmentId: shipment.id }, "Failed to process overdue cancellation");
      }
    }

    if (overdueUnmatched.length > 0) {
      logger.info({ count: overdueUnmatched.length }, "Cancelled overdue scheduled shipments (no driver assigned)");
    }

    // ===== 1b. Handle matching_failed shipments past pickup =====
    // Emergency matching exhausted — flip to instant and start matching immediately
    const overdueMatchingFailed = await prisma.freightRequest.findMany({
      where: {
        status: "matching_failed",
        scheduleType: "scheduled",
        pickupSchedule: { lt: new Date() },
        updatedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) },
      },
      select: { id: true, customerUserId: true },
    });

    for (const shipment of overdueMatchingFailed) {
      try {
        // 1. Remove pending BullMQ job
        const job = await matchingQueue.getJob(`emergency-${shipment.id}`);
        if (job) await job.remove();

        // 2. Notify customer that no driver was found for their scheduled pickup
        if (shipment.customerUserId) {
          await createNotification(
            shipment.customerUserId,
            "push_title_scheduled_cancelled",
            "push_body_scheduled_cancelled_timeout",
            "schedule_emergency_timeout",
            { freightRequestId: shipment.id },
          );
        }

        // 3. Start matching — only flip scheduleType if matching actually starts
        const result = await matcher.startMatch(shipment.id);
        if (result.outcome === "halted") {
          logger.warn(
            { shipmentId: shipment.id, reason: result.haltReason },
            "startMatch halted — scheduleType not flipped, will retry on next cron",
          );
          await prisma.freightRequest.update({
            where: { id: shipment.id },
            data: { updatedAt: new Date() },
          });
          continue;
        }

        // 4. Emit socket events for customer UI (only after matching actually started)
        try {
          socketEmitters.matchingFailed(shipment.id, {
            shipmentId: shipment.id,
            reason: "emergency_matching_exhausted",
          });
          socketEmitters.emergencyNotify(shipment.id, {
            message: "No driver found for scheduled pickup — searching now for immediate pickup",
          });
        } catch (err) {
          logger.warn({ shipmentId: shipment.id, err }, "Failed to emit matching exhausted socket events");
        }

        // Matching started (FR is now "matching") — atomically flip scheduleType to "instant"
        // so that any driver accept creates an "assigned" trip (not "scheduled")
        const scheduleFlip = await prisma.freightRequest.updateMany({
          where: { id: shipment.id, status: "matching" },
          data: { scheduleType: "instant" },
        });
        if (scheduleFlip.count === 0) {
          logger.warn(
            { shipmentId: shipment.id },
            "Part 1b scheduleType flip skipped — FR no longer in matching status",
          );
        }

        logger.info(
          { shipmentId: shipment.id, outcome: result.outcome },
          "Matching_failed shipment flipped to instant — matching started",
        );
      } catch (err) {
        logger.error({ err, shipmentId: shipment.id }, "Failed to process matching_failed overdue shipment");
        await prisma.freightRequest.update({
          where: { id: shipment.id },
          data: { updatedAt: new Date() },
        }).catch(() => {});
      }
    }

    if (overdueMatchingFailed.length > 0) {
      logger.info(
        { count: overdueMatchingFailed.length },
        "Flipped matching_failed shipments to instant + started match",
      );
    }

    // ===== 2. Handle driver_assigned shipments where driver never activated =====
    // At T+0: unassign the driver, apply 10% penalty, and start instant matching.
    // The assigned driver had 30 minutes (from T-30min notification) to manually activate.
    //
    // The trip: { status: "scheduled" } filter acts as an INNER JOIN — only FRs with
    // an existing Trip in "scheduled" status are returned. For driver_assigned FRs the
    // trip relation should always exist; if the driver manually activated between the
    // query and write, the UPDATE guard below prevents a TOCTOU race.
    const overdueAssigned = await prisma.freightRequest.findMany({
      where: {
        status: { in: ["scheduled", "driver_assigned"] },
        scheduleType: "scheduled",
        pickupSchedule: { lt: new Date(Date.now() - 15 * 60 * 1000) },
        updatedAt: { lt: new Date(Date.now() - 120 * 1000) },
        trip: { status: "scheduled" },
      },
      select: {
        id: true,
        status: true,
        pickupSchedule: true,
        customerUserId: true,
        estimatedPrice: true,
        trip: {
          select: { id: true, assignedDriverUserId: true },
        },
      },
    });

    for (const shipment of overdueAssigned) {
      try {
        const tripRec = shipment.trip;
        if (!tripRec) {
          logger.error({ shipmentId: shipment.id }, "Overdue driver_assigned shipment has NO trip record — data integrity issue");
          continue;
        }

        // Compute penalty upfront so we can include it in the transaction
        const price = typeof shipment.estimatedPrice === "number" ? shipment.estimatedPrice : 0;
        const penalty = price > 0 ? calculateDriverPenalty(price) : 0;

        // Steps 1–3 in a single transaction for atomicity.
        // Race guard: the trip UPDATE uses `where: { status: "scheduled" }` — if the
        // driver manually activated between the query above and this write, the UPDATE
        // affects 0 rows and `tripCancelled` stays false, skipping the remaining writes.
        let tripCancelled = false;
        await prisma.$transaction(async (tx: any) => {
          const result = await tx.trip.updateMany({
            where: { id: tripRec.id, status: "scheduled" },
            data: { status: "cancelled" },
          });

          if (result.count === 0) return;

          tripCancelled = true;

          await tx.freightRequest.update({
            where: { id: shipment.id },
            data: { status: "matching_failed" },
          });

          if (penalty > 0 && tripRec.assignedDriverUserId) {
            await tx.driverProfile.update({
              where: { userId: tripRec.assignedDriverUserId },
              data: {
                penaltyBalance: { increment: penalty },
                cancelledTrips: { increment: 1 },
                cancelledRecently: true,
                cancelledRecentlyAt: new Date(),
              },
            });
          }
        });

        if (!tripCancelled) {
          logger.info(
            { shipmentId: shipment.id },
            "Skipped overdue cancellation — driver already activated",
          );
          continue;
        }

        if (penalty > 0 && tripRec.assignedDriverUserId) {
          logger.info(
            { driverUserId: tripRec.assignedDriverUserId, penalty, shipmentId: shipment.id },
            "Penalty applied for driver not activating scheduled pickup",
          );
        }

        // 4. Notify driver in real time that their trip was cancelled for no-show
        try {
          getIO().to(driverRoom(tripRec.assignedDriverUserId)).emit("tripStatusUpdate", {
            tripId: tripRec.id,
            status: "cancelled",
          });
        } catch (err) {
          logger.warn({ err, tripId: tripRec.id }, "Failed to emit trip cancellation to driver");
        }

        // 5. Remove pending scheduled match jobs for this shipment
        try {
          const job = await matchingQueue.getJob(`emergency-${shipment.id}`);
          if (job) await job.remove();
        } catch (err) {
          logger.warn({ err, shipmentId: shipment.id }, "Failed to remove pending BullMQ job (non-fatal)");
        }

        // 6. Start instant matching
        const matchResult = await matcher.startMatch(shipment.id);
        if (matchResult.outcome === "halted") {
          logger.warn(
            { shipmentId: shipment.id, reason: matchResult.haltReason },
            "startMatch halted in Part 2 — bumping updatedAt for cooldown",
          );
          await prisma.freightRequest.update({
            where: { id: shipment.id },
            data: { updatedAt: new Date() },
          });
        } else {
          // Notify customer: driver didn't activate, finding replacement
          if (shipment.customerUserId) {
            try {
              await createNotification(
                shipment.customerUserId,
                "Driver Didn't Activate — Finding Replacement",
                "Your scheduled driver didn't activate the job. We've applied a penalty and are now searching for an available driver for immediate pickup.",
                "schedule_driver_no_show",
                { freightRequestId: shipment.id },
              );
            } catch (err) {
              logger.error({ err, shipmentId: shipment.id }, "Failed to send driver no-show notification");
            }
          }

          // Emit socket events so customer UI updates in real time
          try {
            socketEmitters.matchingFailed(shipment.id, {
              shipmentId: shipment.id,
              reason: "driver_no_show",
            });
            socketEmitters.emergencyNotify(shipment.id, {
              message: "Driver didn't activate — finding replacement",
            });
          } catch (err) {
            logger.warn({ shipmentId: shipment.id, err }, "Failed to emit driver no-show socket events");
          }

          const scheduleFlip = await prisma.freightRequest.updateMany({
            where: { id: shipment.id, status: "matching" },
            data: { scheduleType: "instant" },
          });
          if (scheduleFlip.count === 0) {
            logger.warn(
              { shipmentId: shipment.id },
              "Part 2 scheduleType flip skipped — FR no longer in matching status",
            );
          }
          logger.info(
            { shipmentId: shipment.id, outcome: matchResult.outcome },
            "Instant rematch after driver no-show",
          );
        }
      } catch (err) {
        logger.error({ err, shipmentId: shipment.id }, "Failed to process overdue driver_assigned shipment");
        await prisma.freightRequest.update({
          where: { id: shipment.id },
          data: { updatedAt: new Date() },
        }).catch(() => {});
      }
    }

    if (overdueAssigned.length > 0) {
      logger.info(
        { count: overdueAssigned.length },
        "Unassigned + penalized + rematched overdue scheduled shipments with pre-booked driver",
      );
    }
  },

  async processScheduledMatch(data: ScheduledMatchJob): Promise<void> {
    const { shipmentId } = data;

    try {
      const fr = await prisma.freightRequest.findUnique({
        where: { id: shipmentId },
        select: {
          status: true,
          scheduleType: true,
          pickupSchedule: true,
          pickupLocation: true,
          dropoffLocation: true,
          customerUserId: true,
        },
      });

      if (!fr || fr.scheduleType !== "scheduled") {
        logger.warn({ shipmentId }, "Scheduled match job for non-scheduled or missing shipment");
        return;
      }

      // If a driver was assigned (trip exists), remind them to activate
      // Auto-activation has been removed — driver must manually activate.
      // Penalty applies if they fail to activate by pickup time.
      const trip = await prisma.trip.findFirst({
        where: { freightRequestId: shipmentId, status: "scheduled" },
        select: { id: true, assignedDriverUserId: true },
      });

      if (trip) {
        logger.info({ shipmentId, tripId: trip.id, driverId: trip.assignedDriverUserId },
          "Scheduled match — reminding driver to activate");

        if (trip.assignedDriverUserId) {
          await createNotification(
            trip.assignedDriverUserId,
            "push_title_activate_pickup",
            "push_body_activate_pickup",
            "schedule_activation_reminder",
            { tripId: trip.id, freightRequestId: shipmentId },
          );
        }

        try {
          socketEmitters.emergencyNotify(shipmentId, {
            message: "Driver has been reminded to activate — pickup in 30 minutes",
          });
        } catch (err) {
          logger.warn({ shipmentId, err }, "Failed to emit activation reminder socket event");
        }

        return;
      }

      // No driver yet — start emergency matching (single attempt with expanded radius)
      logger.info({ shipmentId }, "Emergency matching attempt for scheduled shipment");

      const pickup = fr.pickupLocation;
      const dropoff = fr.dropoffLocation;

      const transitionResult = await prisma.freightRequest.updateMany({
        where: { id: shipmentId, status: { in: ["scheduled", "matching_failed"] } },
        data: { status: "matching" },
      });
      if (transitionResult.count === 0) {
        logger.warn({ shipmentId }, "Emergency matching skipped — FR no longer in valid state");
        return;
      }

      const run = await prisma.matchingRun.create({
        data: {
          freightRequestId: shipmentId,
          status: "running",
          attempt: 1,
          pickupLat: pickup.latitude,
          pickupLng: pickup.longitude,
          dropoffLat: dropoff.latitude,
          dropoffLng: dropoff.longitude,
          startedAt: new Date(),
        },
      });

      const emergencyRadius = (SEARCH_RADII_KILOMETERS[0] as number) * 2;
      await enqueueMatchingAttempt({
        shipmentId,
        attemptNumber: 1,
        searchRadiusKilometers: emergencyRadius,
        startTime: Date.now(),
        notifiedDriverIds: [],
        rejectedDriverIds: [],
        matchRunId: run.id,
      });

      if (fr.customerUserId) {
        await createNotification(
          fr.customerUserId,
          "push_title_matching_starting",
          "push_body_matching_starting",
          "schedule_matching_starting",
          { freightRequestId: shipmentId },
        );
      }

      try {
        socketEmitters.emergencyNotify(shipmentId, {
          message: "Finding a driver — expanded search area for your scheduled pickup",
        });
      } catch (err) {
        logger.warn({ shipmentId, err }, "Failed to emit emergency notify socket event");
      }
    } catch (err) {
      logger.error({ err, shipmentId }, "Emergency fallback failed");
      throw err as Error;
    }
  },

  async processSurgeDetection(_data: SurgeDetectionJob): Promise<void> {
    try {
      await surgeService.detectAndMarkSurgeZones();
    } catch (err) {
      logger.error({ err }, "Surge detection failed");
      throw err as Error;
    }
  },
};
