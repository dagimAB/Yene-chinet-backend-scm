import { quote } from "../src/modules/pricing/services/pricing.engine";
import type { CatalogSnapshot } from "../src/modules/pricing/types/pricing.types";

const workedExampleSnapshot: CatalogSnapshot = {
  versionId: "v1",
  version: 1,
  vehicles: [
    {
      id: "veh-pickup",
      code: "PICKUP",
      name: "Pick-up",
      baseFare: 1000,
      minimumFare: 1000,
      perKmRate: 25,
      defaultWeightKg: 5000,
      defaultVolumeM3: 10,
      minimumVolumeM3: null,
      minimumVolumeEnforcement: "BLOCK",
      isActive: true,
      sortOrder: 1,
    },
    {
      id: "veh-isuzu",
      code: "ISUZU",
      name: "Isuzu",
      baseFare: 2000,
      minimumFare: 2000,
      perKmRate: 45,
      defaultWeightKg: 10000,
      defaultVolumeM3: 20,
      minimumVolumeM3: null,
      minimumVolumeEnforcement: "BLOCK",
      isActive: true,
      sortOrder: 2,
    },
    {
      id: "veh-sino",
      code: "SINO_TRUCK",
      name: "Sino Truck",
      baseFare: 5000,
      minimumFare: 5000,
      perKmRate: 90,
      defaultWeightKg: 40000,
      defaultVolumeM3: 50,
      minimumVolumeM3: null,
      minimumVolumeEnforcement: "BLOCK",
      isActive: true,
      sortOrder: 3,
    },
  ],
  units: [
    { id: "unit-m3", code: "M3", name: "Cubic meter", symbol: "m3", allowDecimals: true },
    { id: "unit-bag", code: "BAG", name: "Bag", symbol: "bag", allowDecimals: false },
  ],
  materials: [
    {
      id: "mat-sand",
      parentId: null,
      code: "SAND",
      name: "Sand",
      isActive: true,
      defaultUnitId: "unit-m3",
      units: [{ unitId: "unit-m3", unitCode: "M3", isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 }],
    },
    {
      id: "mat-river-sand",
      parentId: "mat-sand",
      code: "SAND_RIVER",
      name: "River sand",
      isActive: true,
      defaultUnitId: "unit-m3",
      units: [{ unitId: "unit-m3", unitCode: "M3", isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 }],
    },
    {
      id: "mat-cement",
      parentId: null,
      code: "CEMENT",
      name: "Cement",
      isActive: true,
      defaultUnitId: "unit-bag",
      units: [{ unitId: "unit-bag", unitCode: "BAG", isDefault: true, kgPerUnit: 50, m3PerUnit: 0.035 }],
    },
  ],
  rates: [
    {
      id: "rate-sand-pickup",
      materialCategoryId: "mat-sand",
      unitId: "unit-m3",
      vehicleCategoryId: "veh-pickup",
      rate: 150,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      isActive: true,
      tiers: [],
    },
    {
      id: "rate-sand-isuzu",
      materialCategoryId: "mat-sand",
      unitId: "unit-m3",
      vehicleCategoryId: "veh-isuzu",
      rate: 300,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      isActive: true,
      tiers: [],
    },
    {
      id: "rate-sand-sino",
      materialCategoryId: "mat-sand",
      unitId: "unit-m3",
      vehicleCategoryId: "veh-sino",
      rate: 600,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      isActive: true,
      tiers: [],
    },
    {
      id: "rate-riversand-all",
      materialCategoryId: "mat-river-sand",
      unitId: "unit-m3",
      vehicleCategoryId: null,
      rate: 100,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      isActive: true,
      tiers: [],
    },
    {
      id: "rate-cement-all",
      materialCategoryId: "mat-cement",
      unitId: "unit-bag",
      vehicleCategoryId: null,
      rate: 6,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      isActive: true,
      tiers: [
        { minQty: 100, maxQty: null, rate: 5 },
      ],
    },
  ],
  rules: {
    vatRate: 0.15,
    platformFeeRate: 0.05,
    returnDistanceChargeable: false,
    serviceFees: { fragile: 300, liftgate: 250 },
    roadAdjustments: { "mixed road": 200, "mixed road sino": 500 },
    seasonalRate: 0,
  },
};

describe("Pricing Engine - Spec §9 Worked Examples", () => {
  it("computes Pick-up worked example (1,450 ETB reference price)", () => {
    const result = quote(
      {
        vehicleCategory: "PICKUP",
        distanceKm: 12,
        items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 1 }],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("OK");
    expect(result.breakdown.base).toBe(1000);
    expect(result.breakdown.distance).toBe(300); // 12 km * 25
    expect(result.breakdown.items[0].lineTotal).toBe(150);
    expect(result.breakdown.services).toBe(0);
    expect(result.breakdown.adjustments).toBe(0);
    expect(result.breakdown.subtotal).toBe(1450); // Reference price
    expect(result.breakdown.vat).toBe(217.5); // 15% of 1450
    expect(result.breakdown.platformFee).toBe(72.5); // 5% of 1450
    expect(result.breakdown.total).toBe(1740);
  });

  it("computes Isuzu worked example (3,040 ETB reference price)", () => {
    const result = quote(
      {
        vehicleCategory: "ISUZU",
        distanceKm: 12,
        roadCondition: "mixed road",
        items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 1 }],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("OK");
    expect(result.breakdown.base).toBe(2000);
    expect(result.breakdown.distance).toBe(540); // 12 km * 45
    expect(result.breakdown.items[0].lineTotal).toBe(300);
    expect(result.breakdown.adjustments).toBe(200);
    expect(result.breakdown.subtotal).toBe(3040); // Reference price
  });

  it("computes Sino Truck worked example (7,180 ETB reference price)", () => {
    const result = quote(
      {
        vehicleCategory: "SINO_TRUCK",
        distanceKm: 12,
        roadCondition: "mixed road sino",
        items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 1 }],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("OK");
    expect(result.breakdown.base).toBe(5000);
    expect(result.breakdown.distance).toBe(1080); // 12 km * 90
    expect(result.breakdown.items[0].lineTotal).toBe(600);
    expect(result.breakdown.adjustments).toBe(500);
    expect(result.breakdown.subtotal).toBe(7180); // Reference price
  });

  it("computes Mixed load on Isuzu (3,340 ETB reference price)", () => {
    const result = quote(
      {
        vehicleCategory: "ISUZU",
        distanceKm: 12,
        roadCondition: "mixed road",
        items: [
          { materialCategoryId: "mat-river-sand", unitId: "unit-m3", quantity: 3 },
          { materialCategoryId: "mat-cement", unitId: "unit-bag", quantity: 50 },
        ],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("OK");
    expect(result.breakdown.base).toBe(2000);
    expect(result.breakdown.distance).toBe(540);
    expect(result.breakdown.items[0].lineTotal).toBe(300); // 3 * 100
    expect(result.breakdown.items[1].lineTotal).toBe(300); // 50 * 6
    expect(result.breakdown.adjustments).toBe(200);
    expect(result.breakdown.subtotal).toBe(3340); // Reference price
  });
});

describe("Pricing Engine - 4-step rate inheritance and tiers", () => {
  it("applies tiered pricing when quantity meets threshold", () => {
    const result = quote(
      {
        vehicleCategory: "ISUZU",
        distanceKm: 0,
        items: [{ materialCategoryId: "mat-cement", unitId: "unit-bag", quantity: 120 }],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("OK");
    expect(result.breakdown.items[0].appliedRate).toBe(5); // Tier rate for >= 100
    expect(result.breakdown.items[0].lineTotal).toBe(600); // 120 * 5
  });

  it("inherits category rate when subcategory has no specific rate", () => {
    const result = quote(
      {
        vehicleCategory: "PICKUP",
        distanceKm: 0,
        items: [{ materialCategoryId: "mat-river-sand", unitId: "unit-m3", quantity: 2 }],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("OK");
    // Subcategory river-sand has rate 100 for all vehicles
    expect(result.breakdown.items[0].appliedRate).toBe(100);
    expect(result.breakdown.items[0].rateSource).toBe("SUBCATEGORY_ALL");
  });

  it("returns CAPACITY_EXCEEDED when weight or volume exceeds limits", () => {
    const result = quote(
      {
        vehicleCategory: "PICKUP",
        distanceKm: 10,
        items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 5 }], // 5 * 1600 = 8000 kg > 5000 kg
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("CAPACITY_EXCEEDED");
    expect(result.capacity?.fits).toBe(false);
    expect(result.capacity?.reasons.length).toBeGreaterThan(0);
    expect(result.confidence).toBe("LOW");
  });

  it("returns CAPACITY_BELOW_MINIMUM when the load is below the vehicle minimum", () => {
    const minimumSnapshot: CatalogSnapshot = {
      ...workedExampleSnapshot,
      vehicles: workedExampleSnapshot.vehicles.map((vehicle) =>
        vehicle.code === "SINO_TRUCK"
          ? { ...vehicle, minimumVolumeM3: 12 }
          : vehicle,
      ),
    };

    const result = quote(
      {
        vehicleCategory: "SINO_TRUCK",
        distanceKm: 10,
        items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 8 }],
      },
      minimumSnapshot,
    );

    expect(result.status).toBe("CAPACITY_BELOW_MINIMUM");
    expect(result.capacity?.minimumVolumeM3).toBe(12);
    expect(result.capacity?.belowMinimum).toBe(true);
    expect(result.capacity?.minimumVolumeBlocked).toBe(true);
    expect(result.warnings.join(" ")).toContain("below the minimum 12 m3");
    expect(result.confidence).toBe("LOW");
  });

  it("returns OK with a warning when the minimum rule is WARN", () => {
    const warnSnapshot: CatalogSnapshot = {
      ...workedExampleSnapshot,
      vehicles: workedExampleSnapshot.vehicles.map((vehicle) =>
        vehicle.code === "SINO_TRUCK"
          ? {
              ...vehicle,
              minimumVolumeM3: 12,
              minimumVolumeEnforcement: "WARN",
            }
          : vehicle,
      ),
    };

    const result = quote(
      {
        vehicleCategory: "SINO_TRUCK",
        distanceKm: 10,
        items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 8 }],
      },
      warnSnapshot,
    );

    expect(result.status).toBe("OK");
    expect(result.capacity?.belowMinimum).toBe(true);
    expect(result.capacity?.minimumVolumeBlocked).toBe(false);
    expect(result.warnings.join(" ")).toContain("below the minimum 12 m3");
  });

  it("applies vehicle minimum fare when raw price is lower", () => {
    const result = quote(
      {
        vehicleCategory: "PICKUP",
        distanceKm: 0,
        discount: 500,
        items: [{ materialCategoryId: "mat-river-sand", unitId: "unit-m3", quantity: 1 }],
      },
      workedExampleSnapshot,
    );

    expect(result.breakdown.minimumApplied).toBe(true);
    expect(result.breakdown.subtotal).toBe(1000); // Floor at minimum fare 1000
  });

  it("flags MANUAL_REVIEW when item has no configured rate", () => {
    const result = quote(
      {
        vehicleCategory: "PICKUP",
        distanceKm: 5,
        items: [{ materialCategoryId: "mat-unconfigured", unitId: "unit-m3", quantity: 1 }],
      },
      workedExampleSnapshot,
    );

    expect(result.status).toBe("MANUAL_REVIEW");
    expect(result.confidence).toBe("LOW");
    expect(result.breakdown.items[0].rateSource).toBe("MANUAL_REVIEW");
  });
});
