import { checkCapacity } from "../src/modules/pricing/services/capacity.service";
import type { CatalogSnapshot } from "../src/modules/pricing/types/pricing.types";

const snapshot: CatalogSnapshot = {
  versionId: "v1",
  version: 1,
  vehicles: [],
  units: [],
  materials: [
    {
      id: "mat-sand",
      parentId: null,
      code: "SAND",
      name: "Sand",
      isActive: true,
      defaultUnitId: "unit-m3",
      units: [
        { unitId: "unit-m3", unitCode: "M3", isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 },
      ],
    },
    {
      id: "mat-light",
      parentId: null,
      code: "LIGHT",
      name: "Light bulk",
      isActive: true,
      defaultUnitId: "unit-m3",
      units: [
        { unitId: "unit-m3", unitCode: "M3", isDefault: true, kgPerUnit: 1, m3PerUnit: 10 },
      ],
    },
  ],
  rates: [],
  rules: {
    vatRate: 0.15,
    platformFeeRate: 0.05,
    returnDistanceChargeable: false,
    serviceFees: {},
    roadAdjustments: {},
    seasonalRate: 0,
  },
};

describe("Capacity service", () => {
  it("passes when no limits are configured", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 100 }],
      snapshot,
      {},
    );

    expect(result.fits).toBe(true);
    expect(result.reasons).toHaveLength(0);
    expect(result.weightKg).toBe(160000);
  });

  it("detects a weight-only breach", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 4 }],
      snapshot,
      { maxWeightKg: 5000, maxVolumeM3: 10 },
    );

    expect(result.weightKg).toBe(6400);
    expect(result.volumeM3).toBe(4);
    expect(result.fits).toBe(false);
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0]).toContain("weight");
  });

  it("detects a volume-only breach", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-light", unitId: "unit-m3", quantity: 2 }],
      snapshot,
      { maxWeightKg: 5000, maxVolumeM3: 10 },
    );

    expect(result.weightKg).toBe(2);
    expect(result.volumeM3).toBe(20);
    expect(result.fits).toBe(false);
    expect(result.reasons).toHaveLength(1);
    expect(result.reasons[0]).toContain("volume");
  });

  it("detects both breaches at once", () => {
    const result = checkCapacity(
      [
        { materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 4 },
        { materialCategoryId: "mat-light", unitId: "unit-m3", quantity: 2 },
      ],
      snapshot,
      { maxWeightKg: 5000, maxVolumeM3: 10 },
    );

    expect(result.fits).toBe(false);
    expect(result.reasons).toHaveLength(2);
  });

  it("treats an exact boundary as fitting", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 1 }],
      snapshot,
      { maxWeightKg: 1600, maxVolumeM3: 1 },
    );

    expect(result.weightKg).toBe(1600);
    expect(result.volumeM3).toBe(1);
    expect(result.fits).toBe(true);
  });

  it("reports unknown materials and units without counting them", () => {
    const result = checkCapacity(
      [
        { materialCategoryId: "mat-missing", unitId: "unit-m3", quantity: 1 },
        { materialCategoryId: "mat-sand", unitId: "unit-missing", quantity: 1 },
      ],
      snapshot,
      { maxWeightKg: 5000 },
    );

    expect(result.weightKg).toBe(0);
    expect(result.fits).toBe(true);
    expect(result.unknownConversions).toEqual([
      "mat-missing",
      "Sand/unit-missing",
    ]);
  });

  it("blocks a load below the configured minimum volume", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 2 }],
      snapshot,
      {
        maxVolumeM3: 25,
        minimumVolumeM3: 12,
        minimumVolumeEnforcement: "BLOCK",
      },
    );

    expect(result.volumeM3).toBe(2);
    expect(result.belowMinimum).toBe(true);
    expect(result.minimumVolumeBlocked).toBe(true);
    expect(result.fits).toBe(false);
    expect(result.reasons[0]).toContain("below the minimum 12 m3");
  });

  it("allows an exact minimum-volume boundary", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 12 }],
      snapshot,
      {
        maxVolumeM3: 25,
        minimumVolumeM3: 12,
        minimumVolumeEnforcement: "BLOCK",
      },
    );

    expect(result.volumeM3).toBe(12);
    expect(result.belowMinimum).toBe(false);
    expect(result.fits).toBe(true);
  });

  it("warns without blocking when the minimum rule is WARN", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 2 }],
      snapshot,
      {
        maxVolumeM3: 25,
        minimumVolumeM3: 12,
        minimumVolumeEnforcement: "WARN",
      },
    );

    expect(result.belowMinimum).toBe(true);
    expect(result.minimumVolumeBlocked).toBe(false);
    expect(result.fits).toBe(true);
    expect(result.reasons).toHaveLength(0);
    expect(result.warnings[0]).toContain("below the minimum 12 m3");
  });

  it("does not warn or block when the minimum rule is OFF", () => {
    const result = checkCapacity(
      [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 2 }],
      snapshot,
      {
        maxVolumeM3: 25,
        minimumVolumeM3: 12,
        minimumVolumeEnforcement: "OFF",
      },
    );

    expect(result.belowMinimum).toBe(true);
    expect(result.fits).toBe(true);
    expect(result.reasons).toHaveLength(0);
    expect(result.warnings).toHaveLength(0);
  });
});
