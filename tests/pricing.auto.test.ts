jest.mock("../src/modules/pricing/services/catalog.service", () => ({
  loadCatalogSnapshot: jest.fn(),
}));

import { loadCatalogSnapshot } from "../src/modules/pricing/services/catalog.service";
import { getQuote } from "../src/modules/pricing/services/pricing.service";
import type { CatalogSnapshot } from "../src/modules/pricing/types/pricing.types";

const snapshot: CatalogSnapshot = {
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
      defaultWeightKg: 1500,
      defaultVolumeM3: 3,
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
      id: "veh-retired",
      code: "RETIRED",
      name: "Retired",
      baseFare: 1,
      minimumFare: 1,
      perKmRate: 1,
      defaultWeightKg: 99999,
      defaultVolumeM3: 999,
      minimumVolumeM3: null,
      minimumVolumeEnforcement: "BLOCK",
      isActive: false,
      sortOrder: 3,
    },
  ],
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
  ],
  rates: [
    {
      id: "rate-sand",
      materialCategoryId: "mat-sand",
      unitId: "unit-m3",
      vehicleCategoryId: null,
      rate: 100,
      effectiveFrom: "2020-01-01T00:00:00.000Z",
      effectiveTo: null,
      isActive: true,
      tiers: [],
    },
  ],
  rules: {
    vatRate: 0.15,
    platformFeeRate: 0.05,
    returnDistanceChargeable: false,
    serviceFees: {},
    roadAdjustments: {},
    seasonalRate: 0,
  },
};

describe("AUTO mode quoting", () => {
  beforeEach(() => {
    (loadCatalogSnapshot as jest.Mock).mockResolvedValue(snapshot);
  });

  it("returns one quote per active vehicle category and skips retired ones", async () => {
    const result = await getQuote({
      mode: "auto",
      distanceKm: 10,
      items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 0.5 }],
    });

    expect(result.mode).toBe("auto");
    expect(result.quotes.map((entry) => entry.vehicleCategory.code)).toEqual([
      "PICKUP",
      "ISUZU",
    ]);
    expect(result.quotes[0].quote.breakdown.total).toBeGreaterThan(0);
  });

  it("returns capacity failures side-by-side instead of dropping categories", async () => {
    const result = await getQuote({
      mode: "auto",
      distanceKm: 10,
      items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 2 }],
    });

    const pickup = result.quotes.find((entry) => entry.vehicleCategory.code === "PICKUP");
    const isuzu = result.quotes.find((entry) => entry.vehicleCategory.code === "ISUZU");

    expect(pickup?.quote.status).toBe("CAPACITY_EXCEEDED");
    expect(isuzu?.quote.status).toBe("OK");
  });

  it("still returns a fixed quote when mode is omitted", async () => {
    const result = await getQuote({
      vehicleCategory: "PICKUP",
      distanceKm: 10,
      items: [{ materialCategoryId: "mat-sand", unitId: "unit-m3", quantity: 0.5 }],
    });

    expect("quotes" in result).toBe(false);
    expect(result.status).toBe("OK");
  });
});
