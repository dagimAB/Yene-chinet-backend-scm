import type { VehicleType } from "@prisma/client";

export type TripStatus = "scheduled" | "assigned" | "driver_arriving" | "cargo_picked" | "in_transit" | "arrived_at_dropoff" | "delivered" | "cancelled";

export const ACTIVE_TRIP_STATUSES: TripStatus[] = [
  "scheduled",
  "assigned",
  "driver_arriving",
  "cargo_picked",
  "in_transit",
  "arrived_at_dropoff",
];

export type TripPhotoType = "pickup" | "delivery";

export interface UpdateTripStatusInput {
  status: Extract<TripStatus, "cargo_picked" | "in_transit" | "arrived_at_dropoff" | "delivered" | "cancelled" | "assigned">;
  photoUrls?: string[];
}

export interface TripPhotoView {
  id: string;
  photoType: TripPhotoType;
  imageUrl: string;
  createdAt: Date;
}

export interface TripView {
  id: string;
  freightRequestId: string;
  assignedDriverUserId: string;
  assignedVehicleId: string;
  status: TripStatus;
  startedAt: Date | null;
  completedAt: Date | null;
  pickupConfirmedAt: Date | null;
  deliveryConfirmedAt: Date | null;
  photos: TripPhotoView[];
  createdAt: Date;
  updatedAt: Date;
}

export interface PickupConfirmInput {
  photoUrls: string[];
}

export interface DeliveryConfirmInput {
  photoUrls: string[];
}

export interface UploadUrlInput {
  fileName: string;
  contentType: string;
}

export interface UploadUrlResult {
  uploadUrl: string;
  publicUrl: string;
  expiresIn: number;
}

export interface DriverLocation {
  latitude: number;
  longitude: number;
  timestamp: number;
  headingDegrees?: number;
  speedMetersPerSecond?: number;
  accuracyMeters?: number;
}

export interface TripListView {
  id: string;
  shipmentId: string;
  driverId: string;
  status: TripStatus;
  scheduledPickupAt: Date | null;
  pickupAddress: string;
  pickupLabel: string | null;
  pickupAddressLine1: string;
  pickupAddressLine2: string | null;
  pickupCity: string | null;
  pickupRegion: string | null;
  dropoffAddress: string;
  dropoffLabel: string | null;
  dropoffAddressLine1: string;
  dropoffAddressLine2: string | null;
  dropoffCity: string | null;
  dropoffRegion: string | null;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  cargoType: string | null;
  cargoDescription: string | null;
  weightKg: number | null;
  vehicleType: VehicleType | null;
  estimatedPrice: number | null;
  distanceKm: number | null;
  customerName: string | null;
  customerPhone: string | null;
  customerPhotoUrl: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  pickupConfirmedAt: Date | null;
  deliveryConfirmedAt: Date | null;
  pickupPhotoUrl: string | null;
  dropoffPhotoUrl: string | null;
  signatureUrl: string | null;
  trackingPoints: number;
  customerConfirmed: boolean;
  contractUrl: string | null;
  cargoPhotos?: string[];
}

export interface TripListResponse {
  trips: TripListView[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface TripListQuery {
  /**
   * Validated trip statuses (and/or the "active" shorthand). A bare string is
   * still accepted so the service stays callable outside the HTTP layer.
   */
  status?: string | string[];
  page?: number;
  limit?: number;
}

export interface TripRouteResponse {
  polyline: [number, number][];
  distanceKm: number;
  durationMin: number;
  source: string;
  /**
   * Road geometry for the pickup -> driver leg the truck has already covered.
   * Absent until the cargo is picked up and the driver's reported position is
   * actually past the pickup point, so callers can distinguish "not yet driven"
   * from "no road geometry available".
   */
  traversedPolyline?: [number, number][];
  traversedSource?: string;
}
