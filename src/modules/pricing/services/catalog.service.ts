import prisma from "../../../config/prisma";
import { getRedisClient } from "../../driver-matching-engine/queue/redis";
import type {
  CatalogMaterial,
  CatalogRate,
  CatalogRules,
  CatalogSnapshot,
  CatalogVehicle,
} from "../types/pricing.types";
import { DEFAULT_RULES } from "../types/pricing.types";

const CACHE_TTL_MS = 60_000;
const CACHE_TTL_SECONDS = 60;
const REDIS_CACHE_KEY = "pricing:catalog:snapshot";

let cachedSnapshot: { snapshot: CatalogSnapshot; expiresAt: number } | null = null;

const readRedisSnapshot = async (): Promise<CatalogSnapshot | null> => {
  try {
    const client = getRedisClient();
    if (!client.isReady) return null;
    const raw = await client.get(REDIS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as CatalogSnapshot) : null;
  } catch {
    return null;
  }
};

const writeRedisSnapshot = async (snapshot: CatalogSnapshot): Promise<void> => {
  try {
    const client = getRedisClient();
    if (!client.isReady) return;
    await client.set(REDIS_CACHE_KEY, JSON.stringify(snapshot), {
      EX: CACHE_TTL_SECONDS,
    });
  } catch {
    // Redis is an optional shared cache; the in-process cache still applies.
  }
};

const clearRedisSnapshot = async (): Promise<void> => {
  try {
    const client = getRedisClient();
    if (!client.isReady) return;
    await client.del(REDIS_CACHE_KEY);
  } catch {
    // Ignore cache invalidation failures.
  }
};

export const invalidateCatalogCache = (): void => {
  cachedSnapshot = null;
  void clearRedisSnapshot();
};

const asNumber = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const parseRules = (rows: Array<{ key: string; value: unknown }>): CatalogRules => {
  const rules: CatalogRules = {
    ...DEFAULT_RULES,
    serviceFees: { ...DEFAULT_RULES.serviceFees },
    roadAdjustments: { ...DEFAULT_RULES.roadAdjustments },
  };

  for (const row of rows) {
    const value = row.value as any;

    switch (row.key) {
      case "vatRate":
        rules.vatRate = asNumber(value, rules.vatRate);
        break;
      case "platformFeeRate":
        rules.platformFeeRate = asNumber(value, rules.platformFeeRate);
        break;
      case "returnDistanceChargeable":
        rules.returnDistanceChargeable = value === true;
        break;
      case "seasonalRate":
        rules.seasonalRate = asNumber(value, rules.seasonalRate);
        break;
      case "serviceFees":
        if (value && typeof value === "object" && !Array.isArray(value)) {
          for (const [key, raw] of Object.entries(value)) {
            const parsed = asNumber(raw, Number.NaN);
            if (Number.isFinite(parsed)) rules.serviceFees[key] = parsed;
          }
        }
        break;
      case "roadAdjustments":
        if (value && typeof value === "object" && !Array.isArray(value)) {
          for (const [key, raw] of Object.entries(value)) {
            const parsed = asNumber(raw, Number.NaN);
            if (Number.isFinite(parsed)) rules.roadAdjustments[key] = parsed;
          }
        }
        break;
      default:
        break;
    }
  }

  return rules;
};

const toVehicle = (row: any): CatalogVehicle => ({
  id: row.id,
  code: row.code,
  name: row.name,
  baseFare: row.baseFare,
  minimumFare: row.minimumFare,
  perKmRate: row.perKmRate,
  defaultWeightKg: row.defaultWeightKg ?? null,
  defaultVolumeM3: row.defaultVolumeM3 ?? null,
  minimumVolumeM3: row.minimumVolumeM3 ?? null,
  minimumVolumeEnforcement: (row.minimumVolumeEnforcement ??
    "BLOCK") as CatalogVehicle["minimumVolumeEnforcement"],
  isActive: row.isActive,
  sortOrder: row.sortOrder ?? 0,
});

const toMaterial = (row: any): CatalogMaterial => ({
  id: row.id,
  parentId: row.parentId ?? null,
  code: row.code,
  name: row.name,
  isActive: row.isActive,
  defaultUnitId: row.defaultUnitId ?? null,
  units: (row.units ?? []).map((unit: any) => ({
    unitId: unit.unitId,
    unitCode: unit.unit?.code ?? "",
    isDefault: unit.isDefault,
    kgPerUnit: unit.kgPerUnit,
    m3PerUnit: unit.m3PerUnit,
  })),
});

const toRate = (row: any): CatalogRate => ({
  id: row.id,
  materialCategoryId: row.materialCategoryId,
  unitId: row.unitId,
  vehicleCategoryId: row.vehicleCategoryId ?? null,
  rate: row.rate,
  effectiveFrom:
    row.effectiveFrom instanceof Date
      ? row.effectiveFrom.toISOString()
      : String(row.effectiveFrom),
  effectiveTo:
    row.effectiveTo instanceof Date
      ? row.effectiveTo.toISOString()
      : row.effectiveTo
        ? String(row.effectiveTo)
        : null,
  isActive: row.isActive,
  tiers: (row.tiers ?? []).map((tier: any) => ({
    minQty: tier.minQty,
    maxQty: tier.maxQty ?? null,
    rate: tier.rate,
  })),
});

export const loadCatalogSnapshot = async (): Promise<CatalogSnapshot> => {
  if (cachedSnapshot && cachedSnapshot.expiresAt > Date.now()) {
    return cachedSnapshot.snapshot;
  }

  const redisSnapshot = await readRedisSnapshot();
  if (redisSnapshot) {
    cachedSnapshot = {
      snapshot: redisSnapshot,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
    return redisSnapshot;
  }

  const [version, vehicles, units, materials, rates, rules] = await Promise.all([
    prisma.pricingVersion.findFirst({
      where: { status: "published" },
      orderBy: { version: "desc" },
    }),
    prisma.vehicleCategory.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.unit.findMany({ where: { isActive: true }, orderBy: { code: "asc" } }),
    prisma.materialCategory.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { units: { include: { unit: true } } },
    }),
    prisma.itemRate.findMany({ where: { isActive: true }, include: { tiers: true } }),
    prisma.tripRule.findMany(),
  ]);

  const snapshot: CatalogSnapshot = {
    versionId: version?.id ?? null,
    version: version?.version ?? 0,
    vehicles: (vehicles as any[]).map(toVehicle),
    units: (units as any[]).map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      symbol: row.symbol,
      allowDecimals: row.allowDecimals,
    })),
    materials: (materials as any[]).map(toMaterial),
    rates: (rates as any[]).map(toRate),
    rules: parseRules(rules as Array<{ key: string; value: unknown }>),
  };

  cachedSnapshot = { snapshot, expiresAt: Date.now() + CACHE_TTL_MS };
  await writeRedisSnapshot(snapshot);
  return snapshot;
};

export interface PublicCatalog {
  version: number;
  currency: string;
  vehicles: Array<{
    id: string;
    code: string;
    name: string;
    baseFare: number;
    minimumFare: number;
    perKmRate: number;
    defaultWeightKg: number | null;
    defaultVolumeM3: number | null;
    minimumVolumeM3: number | null;
    minimumVolumeEnforcement: CatalogVehicle["minimumVolumeEnforcement"];
    sortOrder: number;
  }>;
  units: Array<{
    id: string;
    code: string;
    name: string;
    symbol: string;
    allowDecimals: boolean;
  }>;
  materials: Array<{
    id: string;
    code: string;
    name: string;
    defaultUnitId: string | null;
    units: Array<{
      unitId: string;
      unitCode: string;
      isDefault: boolean;
      kgPerUnit: number;
      m3PerUnit: number;
    }>;
    children: Array<{
      id: string;
      code: string;
      name: string;
      defaultUnitId: string | null;
      units: Array<{
        unitId: string;
        unitCode: string;
        isDefault: boolean;
        kgPerUnit: number;
        m3PerUnit: number;
      }>;
    }>;
  }>;
}

export const getPublicCatalog = async (): Promise<PublicCatalog> => {
  const snapshot = await loadCatalogSnapshot();

  const knownUnits = new Map(snapshot.units.map((unit) => [unit.id, unit]));
  const toPublicUnits = (material: CatalogMaterial) =>
    material.units
      .filter((unit) => knownUnits.has(unit.unitId))
      .map((unit) => ({
        unitId: unit.unitId,
        unitCode: unit.unitCode,
        isDefault: unit.isDefault,
        kgPerUnit: unit.kgPerUnit,
        m3PerUnit: unit.m3PerUnit,
      }));

  const roots = snapshot.materials.filter((material) => material.parentId === null);

  return {
    version: snapshot.version,
    currency: "ETB",
    vehicles: snapshot.vehicles
      .filter((vehicle) => vehicle.isActive)
      .map((vehicle) => ({
        id: vehicle.id,
        code: vehicle.code,
        name: vehicle.name,
        baseFare: vehicle.baseFare,
        minimumFare: vehicle.minimumFare,
        perKmRate: vehicle.perKmRate,
        defaultWeightKg: vehicle.defaultWeightKg,
        defaultVolumeM3: vehicle.defaultVolumeM3,
        minimumVolumeM3: vehicle.minimumVolumeM3,
        minimumVolumeEnforcement: vehicle.minimumVolumeEnforcement,
        sortOrder: vehicle.sortOrder,
      })),
    units: snapshot.units.map((unit) => ({
      id: unit.id,
      code: unit.code,
      name: unit.name,
      symbol: unit.symbol,
      allowDecimals: unit.allowDecimals,
    })),
    materials: roots.map((root) => ({
      id: root.id,
      code: root.code,
      name: root.name,
      defaultUnitId: root.defaultUnitId,
      units: toPublicUnits(root),
      children: snapshot.materials
        .filter((material) => material.parentId === root.id)
        .map((child) => ({
          id: child.id,
          code: child.code,
          name: child.name,
          defaultUnitId: child.defaultUnitId ?? root.defaultUnitId,
          units: toPublicUnits(child).length
            ? toPublicUnits(child)
            : toPublicUnits(root),
        })),
    })),
  };
};
