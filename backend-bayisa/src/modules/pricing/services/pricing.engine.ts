import type {
  CatalogSnapshot,
  CatalogVehicle,
  QuoteInput,
  QuoteLine,
  QuoteResult,
} from "../types/pricing.types";
import { LEGACY_TRUCK_TO_CATEGORY } from "../types/pricing.types";
import { checkCapacity } from "./capacity.service";
import { resolveItemRate } from "./rate-resolver.service";
import { round2 } from "./round";
import { PricingEngineError } from "./pricing.errors";

const resolveVehicle = (
  input: QuoteInput,
  catalog: CatalogSnapshot,
): CatalogVehicle => {
  const requestedCode = input.vehicleCategory?.trim().toUpperCase();
  const mappedCode =
    requestedCode ||
    (input.truckType
      ? LEGACY_TRUCK_TO_CATEGORY[input.truckType.trim().toUpperCase()]
      : undefined);

  if (!mappedCode) {
    throw new PricingEngineError(
      "VEHICLE_REQUIRED",
      "A vehicle category is required to price this trip",
    );
  }

  const vehicle = catalog.vehicles.find(
    (entry) => entry.code === mappedCode && entry.isActive,
  );

  if (!vehicle) {
    throw new PricingEngineError(
      "VEHICLE_UNAVAILABLE",
      `Unknown or inactive vehicle category: ${mappedCode}`,
    );
  }

  return vehicle;
};

const collectServices = (input: QuoteInput): Set<string> => {
  const requested = new Set<string>();

  if (Array.isArray(input.services)) {
    input.services.forEach((service) => requested.add(service.toLowerCase()));
  } else if (input.services) {
    Object.entries(input.services).forEach(([service, enabled]) => {
      if (enabled) requested.add(service.toLowerCase());
    });
  }

  if (input.fragile) requested.add("fragile");
  if (input.requiresLiftgate) requested.add("liftgate");

  return requested;
};

export const quote = (
  input: QuoteInput,
  catalog: CatalogSnapshot,
): QuoteResult => {
  const vehicle = resolveVehicle(input, catalog);

  const capacity = checkCapacity(input.items, catalog, {
    maxWeightKg: input.vehicleCapacityKg ?? vehicle.defaultWeightKg,
    maxVolumeM3: input.vehicleCapacityM3 ?? vehicle.defaultVolumeM3,
    minimumVolumeM3: vehicle.minimumVolumeM3,
    minimumVolumeEnforcement: vehicle.minimumVolumeEnforcement,
  });

  const warnings: string[] = [];
  let manualReview = false;

  const lines: QuoteLine[] = input.items.map((item) => {
    const material = catalog.materials.find(
      (entry) => entry.id === item.materialCategoryId,
    );
    const unit = catalog.units.find((entry) => entry.id === item.unitId);

    const resolved = resolveItemRate(catalog, item, vehicle.id);

    if (!resolved) {
      manualReview = true;
      return {
        materialCategoryId: item.materialCategoryId,
        materialName: material?.name ?? item.materialCategoryId,
        unitId: item.unitId,
        unitCode: unit?.code ?? item.unitId,
        quantity: item.quantity,
        appliedRate: null,
        lineTotal: null,
        rateSource: "MANUAL_REVIEW",
      };
    }

    return {
      materialCategoryId: item.materialCategoryId,
      materialName: material?.name ?? item.materialCategoryId,
      unitId: item.unitId,
      unitCode: unit?.code ?? item.unitId,
      quantity: item.quantity,
      appliedRate: resolved.rate,
      lineTotal: round2(item.quantity * resolved.rate),
      rateSource: resolved.source,
    };
  });

  const itemsTotal = round2(
    lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0),
  );

  const distanceKm = Math.max(0, input.distanceKm ?? 0);
  const distance = round2(distanceKm * vehicle.perKmRate);

  const requestedServices = collectServices(input);
  const services = round2(
    [...requestedServices].reduce(
      (sum, service) => sum + (catalog.rules.serviceFees[service] ?? 0),
      0,
    ),
  );

  const roadCondition = input.roadCondition?.trim();
  const adjustments = roadCondition
    ? round2(catalog.rules.roadAdjustments[roadCondition] ?? 0)
    : 0;

  const preSeasonal = round2(
    vehicle.baseFare + distance + itemsTotal + services + adjustments,
  );
  const seasonal =
    input.seasonal && catalog.rules.seasonalRate > 0
      ? round2(preSeasonal * catalog.rules.seasonalRate)
      : 0;

  const discounts = round2(Math.max(0, input.discount ?? 0));
  const raw = round2(preSeasonal + seasonal - discounts);
  const minimumApplied = raw < vehicle.minimumFare;
  const subtotal = round2(Math.max(vehicle.minimumFare, raw));

  const vat = round2(subtotal * catalog.rules.vatRate);
  const platformFee = round2(subtotal * catalog.rules.platformFeeRate);
  const total = round2(subtotal + vat + platformFee);

  if (manualReview) {
    warnings.push(
      "Some items have no configured rate; the estimate is provisional.",
    );
  }
  if (capacity.unknownConversions.length) {
    warnings.push(
      "Some items are missing weight/volume conversions; the capacity check is incomplete.",
    );
  }
  if (capacity.warnings.length) {
    warnings.push(...capacity.warnings);
  }
  if (!capacity.fits) {
    warnings.push(...capacity.reasons);
  }

  const status = !capacity.fits
    ? capacity.minimumVolumeBlocked
      ? "CAPACITY_BELOW_MINIMUM"
      : "CAPACITY_EXCEEDED"
    : manualReview || capacity.unknownConversions.length > 0
      ? "MANUAL_REVIEW"
      : "OK";

  return {
    status,
    currency: "ETB",
    pricingVersion: catalog.version,
    pricingVersionId: catalog.versionId,
    vehicleCategory: {
      id: vehicle.id,
      code: vehicle.code,
      name: vehicle.name,
    },
    distanceKm,
    breakdown: {
      base: vehicle.baseFare,
      distance,
      items: lines,
      services,
      adjustments,
      seasonal,
      discounts,
      subtotal,
      minimumApplied,
      vat,
      platformFee,
      total,
    },
    capacity,
    warnings,
    confidence: status === "OK" ? "HIGH" : "LOW",
  };
};
