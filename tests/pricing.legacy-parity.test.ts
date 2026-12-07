import {
  VAT_RATE,
  SERVICE_FEE_RATE,
  estimatePrice,
  estimateServiceFee,
  estimateTotalPrice,
} from "../src/services/shipment.service";

describe("Legacy estimate parity", () => {
  it("keeps the frozen legacy formula for a known fixture", () => {
    const price = estimatePrice({
      weightKg: 1000,
      volumeM3: 2,
      fragile: true,
      requiresLiftgate: true,
    } as any);

    // 500 base + 1000*4.5 + 2*850 + 300 fragile + 250 liftgate
    expect(price).toBe(7250);
  });

  it("ignores missing optional fields", () => {
    expect(estimatePrice({} as any)).toBe(500);
  });

  it("computes the service fee as 5% of the base freight", () => {
    expect(SERVICE_FEE_RATE).toBe(0.05);
    expect(estimateServiceFee(7250)).toBe(362.5);
  });

  it("computes the total as base + 15% VAT + service fee", () => {
    expect(VAT_RATE).toBe(0.15);
    expect(estimateTotalPrice(7250)).toBe(8700);
  });
});
