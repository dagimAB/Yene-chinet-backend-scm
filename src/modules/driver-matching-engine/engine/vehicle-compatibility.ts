import type { VehicleType } from "@prisma/client";

export interface VehicleCompatibilityInput {
  vehicle?: {
    vehicleType?: VehicleType | string | null;
    vehicleCategoryId?: string | null;
    capacityKg?: number | null;
    capacityM3?: number | null;
    status?: string | null;
  } | null;
  cargoWeightKilograms?: number | null;
  cargoVolumeM3?: number | null;
  requiredVehicleType?: VehicleType | string | null;
  requiredVehicleCategoryId?: string | null;
}

export interface VehicleCompatibilityResult {
  compatible: boolean;
  reason?: "no_active_vehicle" | "vehicle_inactive" | "capacity_weight" | "capacity_volume" | "vehicle_type" | "vehicle_category";
}

export function evaluateVehicleCompatibility(
  input: VehicleCompatibilityInput,
): VehicleCompatibilityResult {
  const vehicle = input.vehicle;
  if (!vehicle) return { compatible: false, reason: "no_active_vehicle" };
  if (vehicle.status && vehicle.status !== "active") {
    return { compatible: false, reason: "vehicle_inactive" };
  }

  const weight = input.cargoWeightKilograms ?? 0;
  if (weight > 0 && (vehicle.capacityKg ?? 0) < weight) {
    return { compatible: false, reason: "capacity_weight" };
  }

  const volume = input.cargoVolumeM3 ?? 0;
  if (volume > 0 && vehicle.capacityM3 != null && vehicle.capacityM3 < volume) {
    return { compatible: false, reason: "capacity_volume" };
  }

  if (input.requiredVehicleType && vehicle.vehicleType !== input.requiredVehicleType) {
    return { compatible: false, reason: "vehicle_type" };
  }

  // Legacy vehicles registered before the pricing catalog have no category id.
  // Their legacy vehicle type remains authoritative.
  if (
    input.requiredVehicleCategoryId &&
    vehicle.vehicleCategoryId &&
    vehicle.vehicleCategoryId !== input.requiredVehicleCategoryId
  ) {
    return { compatible: false, reason: "vehicle_category" };
  }

  return { compatible: true };
}
