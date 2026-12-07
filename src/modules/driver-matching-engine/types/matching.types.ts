import type { VehicleType } from "@prisma/client";

export interface HardFilterParameters {
  shipmentId?: string;
  pickupLatitude: number;
  pickupLongitude: number;
  searchRadiusKilometers: number;
  cargoWeightKilograms: number;
  cargoVolumeM3?: number;
  requiredVehicleType?: VehicleType;
  requiredVehicleCategoryId?: string;
  excludeDriverIds: string[];
  excludeShipmentDriverIds?: string[];
  isLastResort?: boolean;
}

export interface FilteredDriver {
  driverId: string;
  userId: string;
  distanceKilometers: number;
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
  phoneNumber: string;
  firebaseCloudMessagingToken: string;
  vehicleLicensePlate: string;
  vehicleModelName: string;
  driverDisplayName: string;
  vehicleType: VehicleType;
  vehicleCapacityKilograms: number;
  isOnline: boolean;
  isNewDriver: boolean;
  latitude: number;
  longitude: number;
  hourlyJobCount: number;
  lastJobAcceptedAt: number | null;
  activeVehicleId?: string | null;
}

export interface BusinessRule {
  name: string;
  priority: number;
  apply: (drivers: import("./scoring.types").ScoredDriver[], context: RuleContext) => RuleResult;
}

export interface RuleContext {
  shipmentId: string;
  customerId: string;
  preferredDriverId?: string;
  isSurgeZone: boolean;
  surgeMultiplier: number;
  customerPriority: number;
  currentHour: number;
  fleetOwnerOverrides?: Record<string, string[]>;
}

export interface RuleResult {
  modified: boolean;
  reason: string;
  drivers: import("./scoring.types").ScoredDriver[];
}

export interface NotificationResult {
  driverId: string;
  userId: string;
  firebaseCloudMessagingDelivered: boolean;
  shortMessageServiceFallbackUsed: boolean;
  error?: string;
}

export interface EscrowStatus {
  active: boolean;
  requiresEscrow: boolean;
  amountInEthiopianBirr: number;
  holdId?: string;
}
