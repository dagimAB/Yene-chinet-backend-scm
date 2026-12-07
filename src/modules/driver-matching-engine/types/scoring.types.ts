export type MatchingPhase = 'MVP' | 'V2';

export interface ScoringFactorConfiguration {
  name: string;
  weight: number;
  compute: (input: ScoringInput, context: ScoringContext) => number;
  metadata?: Record<string, unknown>;
}

export interface ScoringInput {
  driverId: string;
  userId: string;
  distanceKilometers: number;
  travelTimeSeconds: number;
  averageRating: number;
  totalTripsCompleted: number;
  successfulTrips: number;
  cancelledTripsByDriver: number;
  jobsAccepted: number;
  jobsOffered: number;
  cancelledRecently: boolean;
  vehicleAgeYears: number;
  routeHistory: string[];
  currentRouteKey?: string;
  phoneNumber?: string;
  firebaseCloudMessagingToken?: string;
  vehicleLicensePlate?: string;
  vehicleModelName?: string;
  driverDisplayName?: string;
  isOnline: boolean;
  isNewDriver: boolean;
  hourlyJobCount: number;
  lastJobAcceptedAt?: number;
  coolDownActive: boolean;
  activeVehicleId?: string | null;
}

export interface ScoringContext {
  phase: MatchingPhase;
  searchRadiusKilometers: number;
  shipmentWeightKilograms: number;
  shipmentValue: number;
  isSurgeZone: boolean;
  surgeMultiplier: number;
  customerPriority: number;
  currentHour: number;
  preferredDriverId?: string;
}

export interface ScoredDriver {
  driverId: string;
  userId: string;
  finalScore: number;
  rawScore: number;
  scoreBoost: number;
  scorePenalty: number;
  factorDetails: Record<string, { value: number; weight: number; contribution: number }>;
  distanceKilometers: number;
  travelTimeSeconds: number;
  averageRating: number;
  totalTripsCompleted: number;
  isNewDriver: boolean;
  cancelledRecently: boolean;
  phoneNumber?: string;
  firebaseCloudMessagingToken?: string;
  vehicleLicensePlate?: string;
  vehicleModelName?: string;
  driverDisplayName?: string;
  jobsAccepted?: number;
  jobsOffered?: number;
  activeVehicleId?: string | null;
}

export interface ScoringConfiguration {
  phase: MatchingPhase;
  factorWeights: {
    distance: number;
    travelTime: number;
    rating: number;
    acceptanceRate: number;
    completionRate: number;
    routeFamiliarity: number;
    vehicleAge: number;
    driverReliability: number;
  };
  boostValues: {
    newDriver: number;
    preferredDriver: number;
    surgeMultiplierEnabled: boolean;
  };
  penaltyValues: {
    recentCancellation: number;
    lowAcceptanceRate: number;
    coolDownActive: number;
  };
  categoryWeights: {
    efficiency: number;
    quality: number;
    fairness: number;
    loyalty: number;
  };
}
