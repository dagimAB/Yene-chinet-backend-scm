import { resolveItemRate } from "../src/modules/pricing/services/rate-resolver.service";
import type { CatalogSnapshot } from "../src/modules/pricing/types/pricing.types";

const PAST = "2020-01-01T00:00:00.000Z";
const FUTURE = "2999-01-01T00:00:00.000Z";
const EXPIRED = "2021-01-01T00:00:00.000Z";

const snapshot: CatalogSnapshot = {
  versionId: "v1",
  version: 1,
  vehicles: [],
  units: [
    { id: "unit-m3", code: "M3", name: "Cubic meter", symbol: "m3", allowDecimals: true },
  ],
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
      id: "mat-river",
      parentId: "mat-sand",
      code: "SAND_RIVER",
      name: "River sand",
      isActive: true,
      defaultUnitId: "unit-m3",
      units: [
        { unitId: "unit-m3", unitCode: "M3", isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 },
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

const rate = (
  id: string,
  materialCategoryId: string,
  vehicleCategoryId: string | null,
  amount: number,
  overrides: Partial<{
    unitId: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    isActive: boolean;
    tiers: Array<{ minQty: number; maxQty: number | null; rate: number }>;
  }> = {},
) => ({
  id,
  materialCategoryId,
  unitId: overrides.unitId ?? "unit-m3",
  vehicleCategoryId,
  rate: amount,
  effectiveFrom: overrides.effectiveFrom ?? PAST,
  effectiveTo: overrides.effectiveTo ?? null,
  isActive: overrides.isActive ?? true,
  tiers: overrides.tiers ?? [],
});

const item = { materialCategoryId: "mat-river", unitId: "unit-m3", quantity: 2 };

describe("Rate resolver - 4-step inheritance precedence", () => {
  it("prefers SUBCATEGORY_VEHICLE over all other levels", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [
        rate("sub-veh", "mat-river", "veh-pickup", 111),
        rate("sub-all", "mat-river", null, 222),
        rate("cat-veh", "mat-sand", "veh-pickup", 333),
        rate("cat-all", "mat-sand", null, 444),
      ],
    };

    const resolved = resolveItemRate(catalog, item, "veh-pickup");

    expect(resolved).toMatchObject({ rate: 111, source: "SUBCATEGORY_VEHICLE" });
  });

  it("falls back to SUBCATEGORY_ALL before CATEGORY_VEHICLE", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [
        rate("sub-all", "mat-river", null, 222),
        rate("cat-veh", "mat-sand", "veh-pickup", 333),
        rate("cat-all", "mat-sand", null, 444),
      ],
    };

    const resolved = resolveItemRate(catalog, item, "veh-pickup");

    expect(resolved).toMatchObject({ rate: 222, source: "SUBCATEGORY_ALL" });
  });

  it("falls back to CATEGORY_VEHICLE before CATEGORY_ALL", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [
        rate("cat-veh", "mat-sand", "veh-pickup", 333),
        rate("cat-all", "mat-sand", null, 444),
      ],
    };

    const resolved = resolveItemRate(catalog, item, "veh-pickup");

    expect(resolved).toMatchObject({ rate: 333, source: "CATEGORY_VEHICLE" });
  });

  it("uses CATEGORY_ALL as the last resort", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [rate("cat-all", "mat-sand", null, 444)],
    };

    const resolved = resolveItemRate(catalog, item, "veh-pickup");

    expect(resolved).toMatchObject({ rate: 444, source: "CATEGORY_ALL" });
  });

  it("returns null when nothing matches", () => {
    const catalog: CatalogSnapshot = { ...snapshot, rates: [] };

    expect(resolveItemRate(catalog, item, "veh-pickup")).toBeNull();
  });
});

describe("Rate resolver - effective dating", () => {
  it("ignores not-yet-effective and expired rates", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [
        rate("future", "mat-sand", null, 1, { effectiveFrom: FUTURE }),
        rate("expired", "mat-sand", null, 2, { effectiveTo: EXPIRED }),
        rate("live", "mat-sand", null, 3),
      ],
    };

    expect(resolveItemRate(catalog, item, "veh-pickup")?.rate).toBe(3);
  });

  it("ignores inactive rates", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [rate("inactive", "mat-sand", null, 5, { isActive: false })],
    };

    expect(resolveItemRate(catalog, item, "veh-pickup")).toBeNull();
  });

  it("picks the most recently effective rate when several are live", () => {
    const catalog: CatalogSnapshot = {
      ...snapshot,
      rates: [
        rate("older", "mat-sand", null, 10, { effectiveFrom: "2020-01-01T00:00:00.000Z" }),
        rate("newer", "mat-sand", null, 20, { effectiveFrom: "2022-01-01T00:00:00.000Z" }),
      ],
    };

    expect(resolveItemRate(catalog, item, "veh-pickup")?.rate).toBe(20);
  });
});

describe("Rate resolver - tiers", () => {
  const tiered = (tiers: Array<{ minQty: number; maxQty: number | null; rate: number }>) => ({
    ...snapshot,
    rates: [rate("tiered", "mat-sand", null, 100, { tiers })],
  });

  it("applies the matching band for the whole quantity", () => {
    const catalog = tiered([
      { minQty: 0, maxQty: 99, rate: 100 },
      { minQty: 100, maxQty: 499, rate: 90 },
      { minQty: 500, maxQty: null, rate: 80 },
    ]);

    const resolved = resolveItemRate(
      catalog,
      { materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 100 },
      "veh-pickup",
    );

    expect(resolved?.rate).toBe(90);
  });

  it("uses the highest matching minimum when bands overlap", () => {
    const catalog = tiered([
      { minQty: 0, maxQty: null, rate: 100 },
      { minQty: 50, maxQty: null, rate: 70 },
    ]);

    const resolved = resolveItemRate(
      catalog,
      { materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 60 },
      "veh-pickup",
    );

    expect(resolved?.rate).toBe(70);
  });

  it("falls back to the base rate when no band matches", () => {
    const catalog = tiered([{ minQty: 100, maxQty: null, rate: 90 }]);

    const resolved = resolveItemRate(
      catalog,
      { materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 10 },
      "veh-pickup",
    );

    expect(resolved?.rate).toBe(100);
  });
});
