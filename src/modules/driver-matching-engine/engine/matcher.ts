import prisma from "../../../config/prisma";
import logger from "../../../config/logger";
import config from "../../../config/config";
import dayjs from "dayjs";
import httpStatus from "http-status";
import CustomError from "../../../utils/customError";
import { hardFilterEngine } from "./hard-filter";
import { calculateScore, rankDrivers, buildScoringInput } from "./scoring-engine";
import { ruleEngine } from "./rule-engine";
import { lockManager } from "./lock-manager";
import { notificationService } from "../services/notification";
import { escrowService } from "../services/notification";
import { monitoringService } from "../services/monitoring";
import { driverFairnessService } from "../services/fairness";
import { travelTimeService } from "../services/geo";
import { surgeService } from "../services/surge.service";
import { enqueueMatchingAttempt, enqueueWaitForResponse } from "../queue/matching.queue";
import { socketEmitters } from "../sockets/matching.socket";
import {
  SEARCH_RADII_KILOMETERS,
  MAXIMUM_NOTIFIED_DRIVERS_PER_ATTEMPT,
  MAX_LAST_RESORT_NOTIFIED_DRIVERS,
  DRIVER_OFFER_WAIT_SECONDS,
  getDefaultScoringConfig,
} from "../config/scoring.config";
import type { MatchAttemptState, MatchResult, ScoredDriver, RuleContext } from "../types";
import type { ScoringInput, ScoringContext } from "../types/scoring.types";
import type { HardFilterParameters } from "../types/matching.types";

export class Matcher {
  async startMatch(shipmentId: string): Promise<MatchResult> {
    const startTime = Date.now();
    monitoringService.startMatchTimer(shipmentId);

    const shipment = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      include: {
        pickupLocation: true,
        dropoffLocation: true,
        customer: { select: { id: true } },
      },
    });

    if (!shipment) {
      monitoringService.flagForReview(shipmentId, "SHIPMENT_NOT_FOUND");
      return this.halt(shipmentId, "SHIPMENT_NOT_FOUND", startTime);
    }

    if (shipment.status !== "pending" && shipment.status !== "scheduled" && shipment.status !== "matching_failed") {
      if (shipment.status === "matching") {
        logger.info({ shipmentId }, "Matching already in progress for this shipment");
        return {
          shipmentId,
          outcome: "started",
          attemptsExecuted: 1,
          finalSearchRadiusKilometers: 0,
          timeToMatchMilliseconds: Date.now() - startTime,
          totalCandidatesEvaluated: 0,
          matchLogId: "",
          completionTimestamp: new Date().toISOString(),
        };
      }
      monitoringService.flagForReview(shipmentId, `INVALID_STATUS_${shipment.status}`);
      return this.halt(shipmentId, "INVALID_SHIPMENT_STATUS", startTime);
    }

    const escrow = await escrowService.verifyHold(shipmentId);
    if (escrow.requiresEscrow) {
      monitoringService.flagForReview(shipmentId, "ESCROW_INACTIVE");
      return this.halt(shipmentId, "ESCROW_INACTIVE", startTime);
    }

    const lock = await lockManager.acquireShipmentLock(shipmentId);
    if (!lock.acquired) {
      monitoringService.flagForReview(shipmentId, "LOCK_CONTENTION");
      return this.halt(shipmentId, "SHIPMENT_LOCKED", startTime);
    }

    try {
      await prisma.freightRequest.update({
        where: { id: shipmentId },
        data: { status: "matching" },
      });

      const run = await prisma.matchingRun.create({
        data: {
          freightRequestId: shipmentId,
          status: "running",
          attempt: 1,
          pickupLat: shipment.pickupLocation.latitude,
          pickupLng: shipment.pickupLocation.longitude,
          dropoffLat: shipment.dropoffLocation.latitude,
          dropoffLng: shipment.dropoffLocation.longitude,
          startedAt: new Date(),
        },
      });

      await enqueueMatchingAttempt({
        shipmentId,
        attemptNumber: 1,
        searchRadiusKilometers: SEARCH_RADII_KILOMETERS[0] as any,
        startTime,
        notifiedDriverIds: [],
        rejectedDriverIds: [],
        matchRunId: run.id,
      });

      logger.info({ shipmentId, runId: run.id }, "Match initiated");
      monitoringService.recordMatchOutcome(shipmentId, "started", {
        status: "pending", elapsedMilliseconds: Date.now() - startTime,
      });
    } finally {
      await lockManager.releaseLock(`shipment:${shipmentId}`, lock.token);
    }

    return {
      shipmentId, outcome: "started", attemptsExecuted: 1, finalSearchRadiusKilometers: 0,
      timeToMatchMilliseconds: Date.now() - startTime, totalCandidatesEvaluated: 0,
      matchLogId: "", completionTimestamp: new Date().toISOString(),
    };
  }

  async runAttempt(state: MatchAttemptState): Promise<void> {
    const { shipmentId, attemptNumber, searchRadiusKilometers, startTime, notifiedDriverIds, rejectedDriverIds, matchRunId } = state;

    logger.info({ shipmentId, attemptNumber, searchRadiusKilometers }, `Match attempt ${attemptNumber}/${SEARCH_RADII_KILOMETERS.length}`);

    if (attemptNumber > 1) {
      await notificationService.notifyCustomer(shipmentId, {
        eventType: "search_expanding",
        message: attemptNumber === 2 ? "Expanding search area..." : "Searching wider area...",
      });
    }

    const shipment = await prisma.freightRequest.findUnique({
      where: { id: shipmentId },
      include: { pickupLocation: true, dropoffLocation: true },
    });
    if (!shipment || shipment.status !== "matching") {
      logger.info({ shipmentId, status: shipment?.status }, "Shipment no longer matching");
      return;
    }

    const pickupLatitude = shipment.pickupLocation.latitude;
    const pickupLongitude = shipment.pickupLocation.longitude;
    const cargoKilograms = shipment.weightKg ?? 0;

    const lock = await lockManager.acquireShipmentLock(shipmentId);
    if (!lock.acquired) {
      logger.warn({ shipmentId }, "Could not acquire lock for attempt, retrying");
      await enqueueMatchingAttempt({ ...state, attemptNumber });
      return;
    }

    try {
      const isLastResort = attemptNumber > SEARCH_RADII_KILOMETERS.length;

      const candidates = await hardFilterEngine.execute({
        shipmentId,
        pickupLatitude,
        pickupLongitude,
        searchRadiusKilometers,
        cargoWeightKilograms: cargoKilograms,
        cargoVolumeM3: shipment.volumeM3 ?? 0,
        requiredVehicleType: shipment.truckType ?? undefined,
        requiredVehicleCategoryId: (shipment as any).vehicleCategoryId ?? undefined,
        excludeDriverIds: [...notifiedDriverIds, ...rejectedDriverIds],
        isLastResort,
      });

      logger.info(
        {
          shipmentId,
          attemptNumber,
          candidateCount: candidates.length,
          cargoWeightKilograms: cargoKilograms,
          cargoVolumeM3: shipment.volumeM3 ?? 0,
          truckType: shipment.truckType,
          vehicleCategoryId: (shipment as any).vehicleCategoryId ?? null,
        },
        "Auto-match candidates after hard filter",
      );

      if (candidates.length === 0) {
        logger.info({ shipmentId, attemptNumber }, "Zero candidates after hard filter");
        if (isLastResort) {
          if (state.notifiedDriverIds.length > 0) {
            await enqueueWaitForResponse(state);
          } else {
            await this.noDriverFound(shipmentId, startTime);
          }
        } else {
          await this.advance(state, startTime);
        }
        return;
      }

      const driversWithTravelTime = await this.enrichWithTravelTime(candidates, pickupLatitude, pickupLongitude);
      const phase = (config as any).matchingPhase ?? "MVP";
      const scoringConfiguration = getDefaultScoringConfig(phase);

      const isSurge = await surgeService.isGlobalSurge();
      const surgeMultiplier = isSurge ? 1.2 : 1;

      const currentRouteKey = `${shipment.pickupLocation.city ?? "Unknown"}:${shipment.dropoffLocation.city ?? "Unknown"}`;
      const scoringInputs: ScoringInput[] = driversWithTravelTime.map((driver) => buildScoringInput({ ...driver, currentRouteKey }));
      const context: ScoringContext = {
        phase,
        searchRadiusKilometers,
        shipmentWeightKilograms: cargoKilograms,
        shipmentValue: shipment.estimatedPrice ?? 0,
        isSurgeZone: isSurge,
        surgeMultiplier,
        customerPriority: 0,
        currentHour: new Date().getHours(),
      };

      const scored = scoringInputs.map((scoringInput) => calculateScore(scoringInput, context, scoringConfiguration));
      const ranked = rankDrivers(scored);

      const customerPreferred = await prisma.preferredDriver.findMany({
        where: { customerId: shipment.customerUserId },
        select: { driverUserId: true },
      });
      const preferredDriverIds = customerPreferred.map((pd: { driverUserId: string }) => pd.driverUserId);
      const preferredDriverId = ranked.find((d) => preferredDriverIds.includes(d.userId))?.userId;

      const ruleContext: RuleContext = {
        shipmentId,
        customerId: shipment.customerUserId,
        currentHour: new Date().getHours(),
        customerPriority: 0,
        isSurgeZone: false,
        surgeMultiplier: 1,
        preferredDriverId,
      };
      const { drivers: finalRanked, appliedRules } = ruleEngine.execute(ranked, ruleContext);

      if (appliedRules.length > 0) {
        logger.info({ shipmentId, appliedRules }, "Business rules applied");
      }

      const limit = isLastResort ? MAX_LAST_RESORT_NOTIFIED_DRIVERS : MAXIMUM_NOTIFIED_DRIVERS_PER_ATTEMPT;
      const topDrivers = finalRanked.slice(0, limit);
      if (topDrivers.length === 0) {
        if (isLastResort) {
          if (state.notifiedDriverIds.length > 0) {
            await enqueueWaitForResponse(state);
          } else {
            await this.noDriverFound(shipmentId, startTime);
          }
        } else {
          await this.advance(state, startTime);
        }
        return;
      }

      const alreadyNotified = await notificationService.getNotifiedDrivers(shipmentId);
      const driversToNotify = topDrivers.filter(
        (driver) => !alreadyNotified.includes(driver.userId) && !state.rejectedDriverIds.includes(driver.userId),
      );

      if (driversToNotify.length === 0) {
        if (isLastResort) {
          await enqueueWaitForResponse(state);
        } else {
          await this.advance(state, startTime);
        }
        return;
      }

      await notificationService.bulkMarkNotified(shipmentId, driversToNotify.map((driver) => driver.userId));

      // Persist driver activity logs for analytics
      await Promise.all(driversToNotify.map((driver) => prisma.matchLog.create({
        data: {
          freightRequestId: shipmentId,
          driverUserId: driver.userId,
          attemptNumber: attemptNumber,
          distanceScore: driver.distanceKilometers > 0 ? Math.max(0, 1 - driver.distanceKilometers / searchRadiusKilometers) : 1,
          ratingScore: (driver.averageRating ?? 0) / 5.0,
          acceptanceScore: null,
          totalScore: driver.finalScore,
          notifiedAt: new Date(),
          response: "pending",
        },
      })));

      // Persist DriverOffer records in DB and increment totalOfferedJobs
      const offerExpiry = new Date(Date.now() + DRIVER_OFFER_WAIT_SECONDS * 1000);
      await prisma.$transaction([
        prisma.driverOffer.createMany({
          data: driversToNotify.map((driver) => ({
            freightRequestId: shipmentId,
            matchingRunId: matchRunId ?? null,
            driverUserId: driver.userId,
            vehicleId: driver.activeVehicleId ?? null,
            status: "sent",
            score: driver.finalScore,
            distanceMeters: Math.round(driver.distanceKilometers * 1000),
            etaSeconds: driver.travelTimeSeconds,
            sentAt: new Date(),
            expiresAt: offerExpiry,
          })),
          skipDuplicates: true,
        }),
        ...driversToNotify.map((driver) =>
          prisma.driverProfile.update({
            where: { userId: driver.userId },
            data: {
              totalOfferedJobs: { increment: 1 },
            },
          })
        ),
      ]);

      for (const driver of driversToNotify) {
        logger.info({
          shipmentId, driverId: driver.driverId, score: driver.finalScore,
          factors: Object.fromEntries(Object.entries(driver.factorDetails).map(([key, value]) => [key, value.value])),
          boost: driver.scoreBoost, penalty: driver.scorePenalty,
          attemptNumber,
        }, "Driver notified");
      }

      const shipmentSummary = {
        shipmentId,
        pickupLocation: { latitude: pickupLatitude, longitude: pickupLongitude },
        destinationLocation: {
          latitude: shipment.dropoffLocation.latitude,
          longitude: shipment.dropoffLocation.longitude,
        },
        cargoWeightKilograms: cargoKilograms,
        cargoType: shipment.cargoType,
        estimatedPriceEthiopianBirr: shipment.estimatedPrice ?? 0,
        pickupZone: shipment.pickupLocation.label || shipment.pickupLocation.city || "Unknown",
        destinationZone: shipment.dropoffLocation.label || shipment.dropoffLocation.city || "Unknown",
      };

      await notificationService.notifyDrivers(
        driversToNotify.map((driver) => ({
          driverId: driver.driverId,
          userId: driver.userId,
          firebaseCloudMessagingToken: driver.firebaseCloudMessagingToken ?? "",
          phoneNumber: driver.phoneNumber ?? "",
          score: driver.finalScore,
          distanceToPickupKilometers: driver.distanceKilometers,
          estimatedTravelTimeSeconds: driver.travelTimeSeconds,
        })),
        shipmentSummary,
      );

      const updatedState: MatchAttemptState = {
        ...state,
        notifiedDriverIds: [...state.notifiedDriverIds, ...driversToNotify.map((driver) => driver.userId)],
      };

      if (isLastResort) {
        await enqueueWaitForResponse(updatedState);
      } else {
        await this.advance(updatedState, startTime);
      }
    } finally {
      await lockManager.releaseLock(`shipment:${shipmentId}`, lock.token);
    }
  }

  private async enrichWithTravelTime(
    candidates: any[],
    pickupLatitude: number,
    pickupLongitude: number,
  ): Promise<any[]> {
    const travelTimes = await Promise.all(
      candidates.map((candidate) =>
        travelTimeService
          .getTravelTime(
            { latitude: candidate.latitude, longitude: candidate.longitude },
            { latitude: pickupLatitude, longitude: pickupLongitude },
          )
          .then((tt) => tt.durationSeconds)
          .catch(() => candidate.distanceKilometers * 120),
      ),
    );
    return candidates.map((candidate, i) => ({
      ...candidate,
      travelTimeSeconds: travelTimes[i],
    }));
  }

  private async advance(state: MatchAttemptState, startTime: number): Promise<void> {
    const nextIndex = state.attemptNumber;
    
    if (nextIndex > SEARCH_RADII_KILOMETERS.length) {
      await this.noDriverFound(state.shipmentId, startTime);
      return;
    }
    
    // For last resort (nextIndex === SEARCH_RADII_KILOMETERS.length), use a massive radius
    // so that distance score correctly penalizes far drivers and ranks them by actual distance.
    const searchRadiusKilometers = nextIndex < SEARCH_RADII_KILOMETERS.length 
      ? SEARCH_RADII_KILOMETERS[nextIndex] 
      : 10000;

    await enqueueMatchingAttempt({
      ...state,
      attemptNumber: nextIndex + 1,
      searchRadiusKilometers: searchRadiusKilometers as any,
    });
  }

  async handleResponseTimeout(state: MatchAttemptState): Promise<void> {
    const shipment = await prisma.freightRequest.findUnique({
      where: { id: state.shipmentId },
      select: { status: true },
    });
    if (!shipment || shipment.status !== "matching") return;

    for (const driverId of state.notifiedDriverIds) {
      if (!state.rejectedDriverIds.includes(driverId)) {
        await driverFairnessService.recordTimeout(driverId);
      }
    }
    await this.advance(state, state.startTime);
  }

  async handleAcceptance(shipmentId: string, driverUserId: string, tx?: any): Promise<{ tripId: string }> {
    const escrow = await escrowService.verifyHold(shipmentId);
    if (escrow.requiresEscrow) {
      throw new CustomError(
        httpStatus.PAYMENT_REQUIRED,
        "Escrow hold required before the job can be accepted",
      );
    }

    const lock = await lockManager.acquireShipmentLock(shipmentId);
    if (!lock.acquired) {
      throw new CustomError(
        httpStatus.CONFLICT,
        "Acceptance already in progress for this job",
      );
    }

    let tripId: string;
    try {
      const executeTransaction = async (transaction: any) => {
        const shipment = await transaction.freightRequest.findUnique({
          where: { id: shipmentId },
          select: { status: true, scheduleType: true, pickupSchedule: true },
        });
        if (!shipment) {
          throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
        }

        const isScheduledShipment = shipment.scheduleType === "scheduled";

        const updated = await transaction.freightRequest.updateMany({
          where: { id: shipmentId, status: { in: ["matching", "pending", "scheduled"] } },
          data: { status: "driver_assigned" },
        });
        if (updated.count === 0) {
          const [current, existingTrip] = await Promise.all([
            transaction.freightRequest.findUnique({
              where: { id: shipmentId },
              select: { status: true },
            }),
            transaction.trip.findUnique({
              where: { freightRequestId: shipmentId },
              select: { id: true, assignedDriverUserId: true },
            }),
          ]);

          if (existingTrip && existingTrip.assignedDriverUserId === driverUserId) {
            return existingTrip;
          }

          if (existingTrip || current?.status === "driver_assigned") {
            await notificationService.sendJobTaken(driverUserId, shipmentId);
            throw new CustomError(
              httpStatus.CONFLICT,
              "Job already claimed by another driver",
            );
          }

          throw new CustomError(
            httpStatus.CONFLICT,
            `Shipment is not available for acceptance (${current?.status ?? "unknown"})`,
          );
        }

        const driver = await transaction.driverProfile.findUnique({
          where: { userId: driverUserId },
          select: { activeVehicleId: true },
        });

        let activeVehicleId = driver?.activeVehicleId;
        if (!activeVehicleId) {
          const fallbackVehicle = await transaction.vehicle.findFirst({
            where: {
              OR: [
                { currentDriverUserId: driverUserId },
                { ownerUserId: driverUserId },
              ],
              status: "active",
            },
            select: { id: true },
          });
          activeVehicleId = fallbackVehicle?.id;
          if (activeVehicleId) {
            await transaction.driverProfile.update({
              where: { userId: driverUserId },
              data: { activeVehicleId },
            });
          }
        }
        if (!activeVehicleId) {
          throw new CustomError(
            httpStatus.UNPROCESSABLE_ENTITY,
            "No active vehicle is available for this driver",
          );
        }

        const trip = await transaction.trip.create({
          data: {
            freightRequestId: shipmentId,
            assignedDriverUserId: driverUserId,
            assignedVehicleId: activeVehicleId,
            status: isScheduledShipment ? "scheduled" : "assigned",
            scheduledPickupAt: isScheduledShipment ? shipment.pickupSchedule : null,
          },
        });

        await transaction.matchingRun.updateMany({
          where: { freightRequestId: shipmentId, status: "running" },
          data: { status: "assigned", finishedAt: new Date() },
        });

        return trip;
      };

      const result = tx ? await executeTransaction(tx) : await prisma.$transaction(executeTransaction);
      tripId = result.id;

      if (!tx) {
        await driverFairnessService.recordAccepted(driverUserId);
        await this.postLockActions(shipmentId, driverUserId, tripId);
      }

      return { tripId };
    } finally {
      await lockManager.releaseLock(`shipment:${shipmentId}`, lock.token);
    }
  }

  async postLockActions(shipmentId: string, driverUserId: string, tripId: string): Promise<void> {
    const driver = await prisma.driverProfile.findUnique({
      where: { userId: driverUserId },
      include: {
        user: { select: { fullName: true, phone: true } },
        activeVehicle: { select: { plateNumber: true, model: true } },
      },
    });

    if (driver) {
      await notificationService.notifyCustomer(shipmentId, {
        eventType: "driver_assigned",
        driverName: driver.user.fullName,
        vehicleLicensePlate: driver.activeVehicle?.plateNumber,
        vehicleModelName: driver.activeVehicle?.model,
        averageRating: driver.ratingAvg,
        driverPhoneNumber: driver.user.phone,
      });
    }

    const notified = await notificationService.getNotifiedDrivers(shipmentId);
    for (const notifiedId of notified) {
      if (notifiedId !== driverUserId) {
        await notificationService.sendJobTaken(notifiedId, shipmentId);
      }
    }

    const elapsedMilliseconds = monitoringService.getElapsedMilliseconds(shipmentId);
    monitoringService.recordMatchOutcome(shipmentId, "matched", {
      driverId: driverUserId, tripId, elapsedMilliseconds,
    });

    socketEmitters.driverAssigned(shipmentId, tripId, {
      tripId, freightRequestId: shipmentId, driverUserId,
    });

    logger.info({ shipmentId, driverUserId, tripId }, "Match locked and post-lock actions complete");
  }

  private async noDriverFound(shipmentId: string, startTime: number): Promise<void> {
    logger.info({ shipmentId }, "All attempts exhausted");

    const activeOffers = await prisma.driverOffer.findMany({
      where: { freightRequestId: shipmentId, status: { in: ["candidate", "sent", "viewed"] } },
      select: { id: true, driverUserId: true },
    });

    // Expire all active DriverOffer records so drivers don't see stale jobs
    await prisma.driverOffer.updateMany({
      where: { freightRequestId: shipmentId, status: { in: ["candidate", "sent", "viewed"] } },
      data: { status: "expired", respondedAt: new Date() },
    });

    for (const offer of activeOffers) {
      try {
        socketEmitters.offerExpired(offer.driverUserId, {
          offerId: offer.id,
          freightRequestId: shipmentId,
        });
      } catch (err) {
        logger.warn({ err, offerId: offer.id }, "Failed to emit offerExpired socket event");
      }
    }

    await prisma.freightRequest.update({
      where: { id: shipmentId },
      data: { status: "matching_failed" },
    });

    await notificationService.clearNotifiedDrivers(shipmentId);

    await notificationService.notifyCustomer(shipmentId, {
      eventType: "no_driver_found",
      message: "No driver available. Try again or schedule for later.",
      suggestScheduledBooking: true,
    });

    // Do NOT release escrow — money stays locked so customer can retry without re-paying.
    // Customer can explicitly cancel via the UI to get their money back.

    monitoringService.recordMatchOutcome(shipmentId, "no_match", {
      attemptsExecuted: SEARCH_RADII_KILOMETERS.length,
      maximumSearchRadiusReached: SEARCH_RADII_KILOMETERS[SEARCH_RADII_KILOMETERS.length - 1],
    });
    monitoringService.flagForReview(shipmentId, "ZERO_CANDIDATES_ALL_ATTEMPTS");

    await prisma.matchingRun.updateMany({
      where: { freightRequestId: shipmentId, status: "running" },
      data: { status: "failed", finishedAt: new Date() },
    });

    socketEmitters.matchingFailed(shipmentId, { shipmentId, reason: "no_driver_found" });
  }

  private halt(shipmentId: string, reason: string, startTime: number): MatchResult {
    monitoringService.recordMatchOutcome(shipmentId, "halted", { reason });
    monitoringService.flagForReview(shipmentId, reason);
    return {
      shipmentId, outcome: "halted", haltReason: reason,
      attemptsExecuted: 0, finalSearchRadiusKilometers: 0, timeToMatchMilliseconds: Date.now() - startTime,
      totalCandidatesEvaluated: 0, matchLogId: "", completionTimestamp: new Date().toISOString(),
    };
  }
}

export const matcher = new Matcher();
