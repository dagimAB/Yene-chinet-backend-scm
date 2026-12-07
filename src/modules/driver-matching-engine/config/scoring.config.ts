import type { ScoringConfiguration } from "../types/scoring.types";

export const SEARCH_RADII_KILOMETERS: ReadonlyArray<number> = [10, 20, 30, 40, 50];
export const DRIVER_OFFER_WAIT_SECONDS = 150;
export const LOCATION_STALE_THRESHOLD_MILLISECONDS = 300_000;
export const NEW_DRIVER_THRESHOLD_TRIPS = 10;
export const NEW_DRIVER_BOOST = 0.2;
export const CANCELLATION_PENALTY = 0.3;
export const MAXIMUM_NOTIFIED_DRIVERS_PER_ATTEMPT = 5;
export const MAX_LAST_RESORT_NOTIFIED_DRIVERS = 500;
export const DRIVER_COOLDOWN_MINUTES = 5;
export const MAXIMUM_HOURLY_JOBS = 3;
export const DAILY_REJECTION_LIMIT = 5;
export const MATCHING_SLA_MILLISECONDS = 180_000;
export const REDIS_LOCK_TIME_TO_LIVE_MILLISECONDS = 5_000;
export const REDIS_LOCATION_TIME_TO_LIVE_SECONDS = 300;
export const REDIS_GEOLOCATION_SEARCH_LIMIT = 200;

export function getDefaultScoringConfig(phase: 'MVP' | 'V2'): ScoringConfiguration {
  if (phase === 'MVP') {
    return {
      phase: 'MVP',
      factorWeights: { distance: 0.5, travelTime: 0, rating: 0.5, acceptanceRate: 0, completionRate: 0, routeFamiliarity: 0, vehicleAge: 0, driverReliability: 0 },
      boostValues: { newDriver: 0.2, preferredDriver: 0.3, surgeMultiplierEnabled: false },
      penaltyValues: { recentCancellation: 0.3, lowAcceptanceRate: 0.1, coolDownActive: 0.15 },
      categoryWeights: { efficiency: 0.5, quality: 0.5, fairness: 0, loyalty: 0 },
    };
  }
  return {
    phase: 'V2',
    factorWeights: { distance: 0.25, travelTime: 0.1, rating: 0.2, acceptanceRate: 0.12, completionRate: 0.13, routeFamiliarity: 0.05, vehicleAge: 0.05, driverReliability: 0.1 },
    boostValues: { newDriver: 0.15, preferredDriver: 0.25, surgeMultiplierEnabled: true },
    penaltyValues: { recentCancellation: 0.3, lowAcceptanceRate: 0.1, coolDownActive: 0.15 },
    categoryWeights: { efficiency: 0.35, quality: 0.3, fairness: 0.2, loyalty: 0.15 },
  };
}
