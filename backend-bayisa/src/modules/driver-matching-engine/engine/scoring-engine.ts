import {
  NEW_DRIVER_BOOST,
  CANCELLATION_PENALTY,
  NEW_DRIVER_THRESHOLD_TRIPS,
  DRIVER_COOLDOWN_MINUTES,
  getDefaultScoringConfig,
} from "../config/scoring.config";
import type {
  ScoringInput,
  ScoringContext,
  ScoredDriver,
  ScoringConfiguration,
} from "../types/scoring.types";
import type { FilteredDriver } from "../types/matching.types";

function clampToUnit(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function computeDistanceScore(distanceKilometers: number, searchRadiusKilometers: number): number {
  return 1 - clampToUnit(Math.min(distanceKilometers, searchRadiusKilometers) / searchRadiusKilometers);
}

function computeTravelTimeScore(estimatedTravelTimeSeconds: number, maximumTravelTimeSeconds: number): number {
  if (maximumTravelTimeSeconds <= 0) return 1;
  return 1 - clampToUnit(estimatedTravelTimeSeconds / maximumTravelTimeSeconds);
}

function computeRatingScore(averageRating: number): number {
  return clampToUnit(averageRating / 5.0);
}

function computeAcceptanceScore(jobsAccepted: number, jobsOffered: number): number {
  if (jobsOffered <= 0) return 0.5;
  return clampToUnit(jobsAccepted / jobsOffered);
}

function computeCompletionScore(successfulTrips: number, cancelledTripsByDriver: number): number {
  const denominator = successfulTrips + cancelledTripsByDriver;
  if (denominator <= 0) return 0.5;
  return clampToUnit(successfulTrips / denominator);
}

function computeFamiliarityScore(routeHistory: string[], currentRouteKey?: string): number {
  if (!currentRouteKey || routeHistory.length === 0) return 0;
  return routeHistory.includes(currentRouteKey) ? 1.0 : 0.0;
}

function computeVehicleAgeScore(vehicleAgeYears: number): number {
  return clampToUnit(Math.max(0, 10 - vehicleAgeYears) / 10);
}

function computeReliabilityScore(
  successfulTrips: number,
  cancelledRecently: boolean,
  totalTripsCompleted: number,
): number {
  let score = 0.5;
  if (totalTripsCompleted > 0) {
    score = clampToUnit(successfulTrips / Math.max(totalTripsCompleted, 1));
  }
  if (cancelledRecently) score -= 0.2;
  return clampToUnit(score);
}

export function calculateScore(
  input: ScoringInput,
  context: ScoringContext,
  config?: ScoringConfiguration,
): ScoredDriver {
  const scoringConfiguration = config ?? getDefaultScoringConfig(context.phase);
  const factors: Record<string, { value: number; weight: number; contribution: number }> = {};

  const maximumTravelTimeSeconds = context.searchRadiusKilometers * 120;

  const distanceScore = computeDistanceScore(input.distanceKilometers, context.searchRadiusKilometers);
  factors.distance = {
    value: distanceScore,
    weight: scoringConfiguration.factorWeights.distance,
    contribution: distanceScore * scoringConfiguration.factorWeights.distance,
  };

  const travelTimeScore = computeTravelTimeScore(input.travelTimeSeconds, maximumTravelTimeSeconds);
  factors.travelTime = {
    value: travelTimeScore,
    weight: scoringConfiguration.factorWeights.travelTime,
    contribution: travelTimeScore * scoringConfiguration.factorWeights.travelTime,
  };

  const ratingScore = computeRatingScore(input.averageRating);
  factors.rating = {
    value: ratingScore,
    weight: scoringConfiguration.factorWeights.rating,
    contribution: ratingScore * scoringConfiguration.factorWeights.rating,
  };

  const acceptanceScore = computeAcceptanceScore(input.jobsAccepted, input.jobsOffered);
  factors.acceptanceRate = {
    value: acceptanceScore,
    weight: scoringConfiguration.factorWeights.acceptanceRate,
    contribution: acceptanceScore * scoringConfiguration.factorWeights.acceptanceRate,
  };

  const completionScore = computeCompletionScore(input.successfulTrips, input.cancelledTripsByDriver);
  factors.completionRate = {
    value: completionScore,
    weight: scoringConfiguration.factorWeights.completionRate,
    contribution: completionScore * scoringConfiguration.factorWeights.completionRate,
  };

  const familiarityScore = computeFamiliarityScore(input.routeHistory, input.currentRouteKey);
  factors.routeFamiliarity = {
    value: familiarityScore,
    weight: scoringConfiguration.factorWeights.routeFamiliarity,
    contribution: familiarityScore * scoringConfiguration.factorWeights.routeFamiliarity,
  };

  const vehicleAgeScore = computeVehicleAgeScore(input.vehicleAgeYears);
  factors.vehicleAge = {
    value: vehicleAgeScore,
    weight: scoringConfiguration.factorWeights.vehicleAge,
    contribution: vehicleAgeScore * scoringConfiguration.factorWeights.vehicleAge,
  };

  const reliabilityScore = computeReliabilityScore(input.successfulTrips, input.cancelledRecently, input.totalTripsCompleted);
  factors.driverReliability = {
    value: reliabilityScore,
    weight: scoringConfiguration.factorWeights.driverReliability,
    contribution: reliabilityScore * scoringConfiguration.factorWeights.driverReliability,
  };

  let rawScore = Object.values(factors).reduce((sum, factor) => sum + factor.contribution, 0);
  const totalWeight = Object.values(scoringConfiguration.factorWeights).reduce((sum, weight) => sum + weight, 0);
  rawScore = totalWeight > 0 ? rawScore / totalWeight : 0;

  let boost = 0;
  let penalty = 0;

  if (input.isNewDriver && input.totalTripsCompleted < NEW_DRIVER_THRESHOLD_TRIPS) {
    boost += scoringConfiguration.boostValues.newDriver;
  }

  if (input.cancelledRecently) {
    penalty += scoringConfiguration.penaltyValues.recentCancellation;
  }

  if (input.coolDownActive) {
    penalty += scoringConfiguration.penaltyValues.coolDownActive;
  }

  if (context.preferredDriverId && (input.driverId === context.preferredDriverId || input.driverId === context.preferredDriverId)) {
    boost += scoringConfiguration.boostValues.preferredDriver;
  }

  let finalScore = clampToUnit(rawScore + boost - penalty);

  return {
    driverId: input.driverId,
    userId: input.userId,
    finalScore,
    rawScore,
    scoreBoost: boost,
    scorePenalty: penalty,
    factorDetails: factors,
    distanceKilometers: input.distanceKilometers,
    travelTimeSeconds: input.travelTimeSeconds,
    averageRating: input.averageRating,
    totalTripsCompleted: input.totalTripsCompleted,
    jobsAccepted: input.jobsAccepted,
    jobsOffered: input.jobsOffered,
    isNewDriver: input.isNewDriver,
    cancelledRecently: input.cancelledRecently,
    phoneNumber: input.phoneNumber,
    firebaseCloudMessagingToken: input.firebaseCloudMessagingToken,
    vehicleLicensePlate: input.vehicleLicensePlate,
    vehicleModelName: input.vehicleModelName,
    driverDisplayName: input.driverDisplayName,
    activeVehicleId: input.activeVehicleId,
  };
}

export function rankDrivers(scored: ScoredDriver[]): ScoredDriver[] {
  return [...scored].sort((a, b) => b.finalScore - a.finalScore);
}

export function buildScoringInput(driver: FilteredDriver & { travelTimeSeconds: number }): ScoringInput {
  const now = Date.now();
  const coolDownActive = driver.lastJobAcceptedAt !== null && (now - driver.lastJobAcceptedAt) < DRIVER_COOLDOWN_MINUTES * 60 * 1000;

  return {
    driverId: driver.driverId,
    userId: driver.userId,
    distanceKilometers: driver.distanceKilometers,
    travelTimeSeconds: driver.travelTimeSeconds,
    averageRating: driver.averageRating,
    totalTripsCompleted: driver.totalTripsCompleted,
    successfulTrips: driver.successfulTrips,
    cancelledTripsByDriver: driver.cancelledTripsByDriver,
    jobsAccepted: driver.jobsAccepted,
    jobsOffered: driver.jobsOffered,
    cancelledRecently: driver.cancelledRecently,
    vehicleAgeYears: driver.vehicleAgeYears,
    routeHistory: driver.routeHistory,
    currentRouteKey: driver.currentRouteKey,
    phoneNumber: driver.phoneNumber,
    firebaseCloudMessagingToken: driver.firebaseCloudMessagingToken,
    vehicleLicensePlate: driver.vehicleLicensePlate,
    vehicleModelName: driver.vehicleModelName,
    driverDisplayName: driver.driverDisplayName,
    isOnline: driver.isOnline,
    isNewDriver: driver.totalTripsCompleted < NEW_DRIVER_THRESHOLD_TRIPS,
    hourlyJobCount: driver.hourlyJobCount,
    lastJobAcceptedAt: driver.lastJobAcceptedAt ?? undefined,
    coolDownActive,
    activeVehicleId: driver.activeVehicleId,
  };
}

export { computeDistanceScore, computeTravelTimeScore, computeRatingScore };
