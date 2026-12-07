import type { VehicleType, VehicleStatus } from "@prisma/client";

export interface CreateVehicleInput {
  organizationId?: string | null;
  plateNumber: string;
  vin?: string | null;
  imageUrl?: string | null;
  ownershipFileUrl?: string | null;
  insuranceFileUrl?: string | null;
  vehicleType?: VehicleType;
  vehicleCategoryId?: string | null;
  brand?: string | null;
  model?: string | null;
  year?: number | null;
  capacityKg: number;
  capacityM3?: number | null;
  currentDriverUserId?: string | null;
}

export interface UpdateVehicleInput {
  organizationId?: string | null;
  plateNumber?: string;
  vin?: string | null;
  imageUrl?: string | null;
  ownershipFileUrl?: string | null;
  insuranceFileUrl?: string | null;
  vehicleType?: VehicleType;
  vehicleCategoryId?: string | null;
  brand?: string | null;
  model?: string | null;
  year?: number | null;
  capacityKg?: number;
  capacityM3?: number | null;
  status?: VehicleStatus;
  currentDriverUserId?: string | null;
}

export interface UpdateVehicleStatusInput {
  status: VehicleStatus;
  currentDriverUserId?: string | null;
}

export interface VehicleView {
  id: string;
  organizationId: string | null;
  ownerUserId: string | null;
  plateNumber: string;
  vin: string | null;
  imageUrl: string | null;
  ownershipFileUrl: string | null;
  insuranceFileUrl: string | null;
  vehicleType: VehicleType;
  vehicleCategoryId?: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  capacityKg: number;
  capacityM3: number | null;
  status: string;
  currentDriverUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
