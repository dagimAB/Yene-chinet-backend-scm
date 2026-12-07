export type RateSourceCode =
  | "SUBCATEGORY_VEHICLE"
  | "SUBCATEGORY_ALL"
  | "CATEGORY_VEHICLE"
  | "CATEGORY_ALL"
  | "MANUAL_REVIEW";

export type CatalogAuditAction = "CREATE" | "UPDATE" | "DELETE" | "PUBLISH" | "RETIRE";
export const CatalogAuditAction = {
  CREATE: "CREATE",
  UPDATE: "UPDATE",
  DELETE: "DELETE",
  PUBLISH: "PUBLISH",
  RETIRE: "RETIRE",
} as const;

export type MinimumVolumeEnforcement = "BLOCK" | "WARN" | "OFF";

export interface CatalogVehicle {
  id: string;
  code: string;
  name: string;
  baseFare: number;
  minimumFare: number;
  perKmRate: number;
  defaultWeightKg: number | null;
  defaultVolumeM3: number | null;
  minimumVolumeM3: number | null;
  minimumVolumeEnforcement: MinimumVolumeEnforcement;
  isActive: boolean;
  sortOrder: number;
}

export interface CatalogUnit {
  id: string;
  code: string;
  name: string;
  symbol: string;
  allowDecimals: boolean;
}

export interface CatalogMaterialUnit {
  unitId: string;
  unitCode: string;
  isDefault: boolean;
  kgPerUnit: number;
  m3PerUnit: number;
}

export interface CatalogMaterial {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  isActive: boolean;
  defaultUnitId: string | null;
  units: CatalogMaterialUnit[];
}

export interface CatalogRateTier {
  minQty: number;
  maxQty: number | null;
  rate: number;
}

export interface CatalogRate {
  id: string;
  materialCategoryId: string;
  unitId: string;
  vehicleCategoryId: string | null;
  rate: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  tiers: CatalogRateTier[];
}

export interface CatalogRules {
  vatRate: number;
  platformFeeRate: number;
  returnDistanceChargeable: boolean;
  serviceFees: Record<string, number>;
  roadAdjustments: Record<string, number>;
  seasonalRate: number;
}

export interface CatalogSnapshot {
  versionId: string | null;
  version: number;
  vehicles: CatalogVehicle[];
  units: CatalogUnit[];
  materials: CatalogMaterial[];
  rates: CatalogRate[];
  rules: CatalogRules;
}

export interface QuoteItemInput {
  materialCategoryId: string;
  unitId: string;
  quantity: number;
}

export interface QuoteInput {
  vehicleCategory?: string;
  truckType?: string;
  items: QuoteItemInput[];
  distanceKm?: number;
  services?: string[] | Record<string, boolean>;
  fragile?: boolean;
  requiresLiftgate?: boolean;
  roadCondition?: string | null;
  seasonal?: boolean;
  discount?: number;
  vehicleCapacityKg?: number | null;
  vehicleCapacityM3?: number | null;
  mode?: "fixed" | "auto";
}

export type QuoteStatus =
  | "OK"
  | "MANUAL_REVIEW"
  | "CAPACITY_EXCEEDED"
  | "CAPACITY_BELOW_MINIMUM";

export interface QuoteLine {
  materialCategoryId: string;
  materialName: string;
  unitId: string;
  unitCode: string;
  quantity: number;
  appliedRate: number | null;
  lineTotal: number | null;
  rateSource: RateSourceCode;
}

export interface CapacityResult {
  weightKg: number;
  volumeM3: number;
  maxWeightKg: number | null;
  maxVolumeM3: number | null;
  minimumVolumeM3: number | null;
  minimumVolumeEnforcement: MinimumVolumeEnforcement;
  belowMinimum: boolean;
  minimumVolumeBlocked: boolean;
  fits: boolean;
  reasons: string[];
  warnings: string[];
  unknownConversions: string[];
}

export interface QuoteBreakdown {
  base: number;
  distance: number;
  items: QuoteLine[];
  services: number;
  adjustments: number;
  seasonal: number;
  discounts: number;
  subtotal: number;
  minimumApplied: boolean;
  vat: number;
  platformFee: number;
  total: number;
}

export interface QuoteResult {
  status: QuoteStatus;
  currency: string;
  pricingVersion: number;
  pricingVersionId: string | null;
  vehicleCategory: { id: string; code: string; name: string } | null;
  distanceKm: number;
  breakdown: QuoteBreakdown;
  capacity: CapacityResult | null;
  warnings: string[];
  confidence: "HIGH" | "LOW";
  range?: {
    low: number;
    high: number;
    sampleSize: number;
  } | null;
}

export interface AutoQuoteResult {
  mode: "auto";
  quotes: Array<{
    vehicleCategory: CatalogVehicle;
    quote: QuoteResult;
  }>;
}

export const DEFAULT_RULES: CatalogRules = {
  vatRate: 0.15,
  platformFeeRate: 0.05,
  returnDistanceChargeable: false,
  serviceFees: { fragile: 300, liftgate: 250, loading: 0, unloading: 0 },
  roadAdjustments: {},
  seasonalRate: 0,
};

export const LEGACY_TRUCK_TO_CATEGORY: Record<string, string> = {
  PICKUP: "PICKUP",
  MINI_TRUCK: "VAN",
  MEDIUM_TRUCK: "ISUZU",
  HEAVY_TRUCK: "SINO_TRUCK",
};
