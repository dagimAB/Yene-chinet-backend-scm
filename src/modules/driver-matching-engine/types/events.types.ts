import type { VehicleType } from "@prisma/client";

export type MatchOutcome = 'matched' | 'no_match' | 'halted' | 'started';
export type AttemptRadius = 10 | 20 | 30 | 40 | 50;
export type DriverResponse = 'accepted' | 'rejected' | 'timeout' | 'notified' | 'withdrawn';
export type ScoreEventType = 'accepted' | 'explicit_reject' | 'timeout_reject' | 'trip_completed' | 'post_accept_cancel' | 'insurance_expired';

export interface MatchTriggerEvent {
  shipmentId: string;
  customerId: string;
  pickupLocation: { latitude: number; longitude: number };
  destinationLocation: { latitude: number; longitude: number };
  cargoWeightKilograms: number;
  requiredVehicleType: VehicleType;
  pickupTime: 'now' | string;
  estimatedPriceEthiopianBirr: number;
  paymentMethodId: string;
  preferredDriverId?: string;
  specialNotes?: string;
  idempotencyKey?: string;
}

export interface MatchAttemptState {
  shipmentId: string;
  attemptNumber: number;
  searchRadiusKilometers: number;
  startTime: number;
  notifiedDriverIds: string[];
  rejectedDriverIds: string[];
  acceptedDriverId?: string;
  matchRunId?: string;
}

export interface MatchResult {
  shipmentId: string;
  outcome: MatchOutcome;
  assignedDriverId?: string;
  haltReason?: string;
  attemptsExecuted: number;
  finalSearchRadiusKilometers: number;
  timeToMatchMilliseconds: number;
  totalCandidatesEvaluated: number;
  winnerScore?: number;
  matchLogId: string;
  completionTimestamp: string;
  idempotencyKey?: string;
}

export interface MatchLogEntry {
  id?: string;
  shipmentId: string;
  driverId?: string;
  attemptNumber: number;
  searchRadiusUsed: number;
  candidateCount: number;
  factorBreakdown?: Record<string, number>;
  overallScore?: number;
  notifiedAt?: Date;
  driverResponse?: DriverResponse;
  respondedAt?: Date;
  metadata?: Record<string, unknown>;
}

export interface DriverNotificationPayload {
  driverId: string;
  userId: string;
  firebaseCloudMessagingToken: string;
  phoneNumber: string;
  score: number;
  distanceToPickupKilometers: number;
  estimatedTravelTimeSeconds: number;
}

export interface ShipmentNotificationSummary {
  shipmentId: string;
  pickupLocation: { latitude: number; longitude: number };
  destinationLocation: { latitude: number; longitude: number };
  cargoWeightKilograms: number;
  cargoType: string;
  estimatedPriceEthiopianBirr: number;
  pickupZone: string;
  destinationZone: string;
  customerDisplayName?: string;
}

export interface CustomerNotificationEvent {
  eventType: 'driver_assigned' | 'no_driver_found' | 'search_expanding' | 'driver_en_route';
  message?: string;
  driverName?: string;
  vehicleLicensePlate?: string;
  vehicleModelName?: string;
  averageRating?: number;
  estimatedArrivalMinutes?: number;
  driverPhoneNumber?: string;
  suggestScheduledBooking?: boolean;
}

export interface DriverScoreEvent {
  eventName: ScoreEventType;
  driverUserId: string;
  relatedShipmentId?: string;
  customerRating?: number;
  penaltyWeight?: number;
  eventTimestamp: number;
}

export interface DistributedLockResult {
  resourceKey: string;
  lockToken: string;
  timeToLiveMilliseconds: number;
  acquired: boolean;
}
