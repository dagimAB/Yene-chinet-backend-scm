import type { VehicleType } from "@prisma/client";

export interface ShipmentLocationInput {
  label?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  postalCode?: string | null;
  latitude: number;
  longitude: number;
}

export interface CreateShipmentInput {
  cargoType: string;
  truckType?: VehicleType | null;
  deliveryUrgency?: string | null;
  scheduleType?: "instant" | "scheduled";
  pickupSchedule?: Date | null;
  pickupWindowEnd?: Date | null;
  cargoDescription?: string | null;
  weightKg?: number | null;
  volumeM3?: number | null;
  fragile?: boolean;
  requiresLiftgate?: boolean;
  cargoPhotos?: string[];
  pickup: ShipmentLocationInput;
  destination: ShipmentLocationInput;
  items?: ShipmentItemInput[];
  vehicleCategory?: string;
  distanceKm?: number;
  roadCondition?: string | null;
  seasonal?: boolean;
  discount?: number;
  services?: string[] | Record<string, boolean>;
  vehicleCapacityKg?: number | null;
  vehicleCapacityM3?: number | null;
}

export interface ShipmentItemInput {
  materialCategoryId: string;
  unitId: string;
  quantity: number;
}

export interface ShipmentLocationView {
  id: string;
  label: string | null;
  addressLine1?: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  country?: string | null;
  postalCode: string | null;
  latitude: number;
  longitude: number;
}

export interface ShipmentPhotoView {
  id: string;
  imageUrl: string;
  createdAt: Date;
}

export interface ShipmentView {
  id: string;
  requestNo: string;
  customerUserId: string;
  cargoType: string;
  truckType: VehicleType | null;
  deliveryUrgency: string | null;
  pickupSchedule: Date | null;
  scheduleType: "instant" | "scheduled" | null;
  scheduledAt: Date | null;
  pickupWindowEnd: Date | null;
  cargoDescription: string | null;
  weightKg: number | null;
  volumeM3: number | null;
  fragile: boolean;
  requiresLiftgate: boolean;
  estimatedPrice: number | null;
  totalPrice: number | null;
  serviceFee: number | null;
  platformFee?: number | null;
  vatAmount?: number | null;
  distanceKm?: number | null;
  breakdown?: unknown;
  minimumFareApplied?: boolean;
  currency: string;
  status: "pending" | "scheduled" | "matching" | "matching_failed" | "driver_assigned" | "in_transit" | "delivered" | "completed" | "cancelled";
  pickup: ShipmentLocationView;
  destination: ShipmentLocationView;
  cargoPhotos: ShipmentPhotoView[];
  createdAt: Date;
  updatedAt: Date;
  contractPdfUrl?: string | null;
  tripId?: string | null;
  customerConfirmedAt: Date | null;
  pickupConfirmedAt: Date | null;
  deliveryConfirmedAt: Date | null;
  pickupPhotoUrls: string[];
  deliveryPhotoUrls: string[];
  driver: {
    id: string;
    fullName: string;
    phone: string;
    ratingAvg: number;
  } | null;
  vehicle: {
    id: string;
    plateNumber: string;
    vehicleType: VehicleType;
    brand: string | null;
    model: string | null;
    imageUrl: string | null;
  } | null;
}

export interface SubmitRatingInput {
  overallRating: number;
  punctualityRating: number;
  cargoSafetyRating: number;
  feedback?: string | null;
}

export interface ShipmentTrackingView {
  shipmentId: string;
  requestNo: string;
  status: ShipmentView["status"];
  estimatedPrice: number | null;
  totalPrice: number | null;
  serviceFee: number | null;
  currency: string;
  pickup: ShipmentLocationView;
  destination: ShipmentLocationView;
  driver: {
    id: string;
    fullName: string;
    phone: string;
    ratingAvg: number;
  } | null;
  vehicle: {
    id: string;
    plateNumber: string;
    vehicleType: VehicleType;
    brand: string | null;
    model: string | null;
    imageUrl: string | null;
  } | null;
  trip: {
    id: string;
    status: string;
    startedAt: Date | null;
    completedAt: Date | null;
    pickupConfirmedAt: Date | null;
    deliveryConfirmedAt: Date | null;
  } | null;
  pickupPhotoUrls: string[];
  deliveryPhotoUrls: string[];
  contractPdfUrl?: string | null;
  updatedAt: Date;
}
