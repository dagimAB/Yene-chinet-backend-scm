import { evaluateVehicleCompatibility } from "../src/modules/driver-matching-engine/engine/vehicle-compatibility";

const baseVehicle = {
  vehicleType: "HEAVY_TRUCK",
  vehicleCategoryId: null,
  capacityKg: 15000,
  capacityM3: 20,
  status: "active",
};

describe("evaluateVehicleCompatibility", () => {
  it("accepts a legacy vehicle with no category id when the type matches", () => {
    const result = evaluateVehicleCompatibility({
      vehicle: baseVehicle,
      cargoWeightKilograms: 12000,
      cargoVolumeM3: 12,
      requiredVehicleType: "HEAVY_TRUCK",
      requiredVehicleCategoryId: "sino-category-id",
    });

    expect(result).toEqual({ compatible: true });
  });

  it("rejects a different category when the vehicle declares one", () => {
    const result = evaluateVehicleCompatibility({
      vehicle: { ...baseVehicle, vehicleCategoryId: "other-category-id" },
      requiredVehicleCategoryId: "sino-category-id",
    });

    expect(result).toEqual({ compatible: false, reason: "vehicle_category" });
  });

  it("rejects a vehicle below the shipment weight", () => {
    const result = evaluateVehicleCompatibility({
      vehicle: { ...baseVehicle, capacityKg: 5000 },
      cargoWeightKilograms: 12000,
    });

    expect(result).toEqual({ compatible: false, reason: "capacity_weight" });
  });

  it("allows a vehicle without declared volumetric capacity", () => {
    const result = evaluateVehicleCompatibility({
      vehicle: { ...baseVehicle, capacityM3: null },
      cargoVolumeM3: 12,
    });

    expect(result).toEqual({ compatible: true });
  });

  it("rejects a vehicle below the shipment volume", () => {
    const result = evaluateVehicleCompatibility({
      vehicle: { ...baseVehicle, capacityM3: 8 },
      cargoVolumeM3: 12,
    });

    expect(result).toEqual({ compatible: false, reason: "capacity_volume" });
  });

  it("rejects a mismatched legacy type", () => {
    const result = evaluateVehicleCompatibility({
      vehicle: { ...baseVehicle, vehicleType: "MEDIUM_TRUCK" },
      requiredVehicleType: "HEAVY_TRUCK",
    });

    expect(result).toEqual({ compatible: false, reason: "vehicle_type" });
  });
});
