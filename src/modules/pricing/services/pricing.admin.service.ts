import httpStatus from "http-status";
import prisma from "../../../config/prisma";
import CustomError from "../../../utils/customError";
import { invalidateCatalogCache, loadCatalogSnapshot } from "./catalog.service";
import { quote } from "./pricing.engine";
import { CatalogAuditAction, type QuoteInput } from "../types/pricing.types";

export const logCatalogAudit = async (
  actorUserId: string | null | undefined,
  action: CatalogAuditAction,
  entity: string,
  entityId: string | null,
  oldValue: any,
  newValue: any,
  reason?: string,
  versionId?: string | null,
) => {
  try {
    await prisma.catalogAudit.create({
      data: {
        actorUserId: actorUserId ?? null,
        action,
        entity,
        entityId,
        oldValue: oldValue ?? undefined,
        newValue: newValue ?? undefined,
        reason: reason ?? null,
        versionId: versionId ?? null,
      },
    });
  } catch (_err) {
    // If audit logging fails, do not block the operational flow
  }
};

export const getAdminPricingCatalog = async () => {
  const [vehicles, units, materials, rates, rules, versions] = await Promise.all([
    prisma.vehicleCategory.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.unit.findMany({ orderBy: { code: "asc" } }),
    prisma.materialCategory.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        units: { include: { unit: true } },
        children: {
          include: { units: { include: { unit: true } } },
        },
      },
    }),
    prisma.itemRate.findMany({
      include: {
        tiers: true,
        materialCategory: true,
        unit: true,
        vehicleCategory: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.tripRule.findMany({ orderBy: { key: "asc" } }),
    prisma.pricingVersion.findMany({ orderBy: { version: "desc" } }),
  ]);

  return { vehicles, units, materials, rates, rules, versions };
};

// ── VEHICLES ─────────────────────────────────────────────────────────────
export const getVehicleCategories = async () => {
  return prisma.vehicleCategory.findMany({ orderBy: { sortOrder: "asc" } });
};

export const upsertVehicleCategory = async (payload: any, adminUserId?: string) => {
  const existing = payload.id
    ? await prisma.vehicleCategory.findUnique({ where: { id: payload.id } })
    : null;

  const effectiveMaxVolume =
    payload.defaultVolumeM3 !== undefined
      ? payload.defaultVolumeM3
      : existing?.defaultVolumeM3;
  if (payload.minimumVolumeM3 != null && effectiveMaxVolume == null) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "defaultVolumeM3 is required when minimumVolumeM3 is set",
    );
  }
  if (
    payload.minimumVolumeM3 != null &&
    effectiveMaxVolume != null &&
    payload.minimumVolumeM3 > effectiveMaxVolume
  ) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "minimumVolumeM3 cannot exceed defaultVolumeM3",
    );
  }

  const result = payload.id
    ? await prisma.vehicleCategory.update({
        where: { id: payload.id },
        data: payload,
      })
    : await prisma.vehicleCategory.create({
        data: payload,
      });

  await logCatalogAudit(
    adminUserId,
    existing ? CatalogAuditAction.UPDATE : CatalogAuditAction.CREATE,
    "VehicleCategory",
    result.id,
    existing,
    payload,
  );

  invalidateCatalogCache();
  return result;
};

export const deleteVehicleCategory = async (id: string, adminUserId?: string) => {
  const existing = await prisma.vehicleCategory.findUnique({ where: { id } });
  if (!existing) {
    throw new CustomError(httpStatus.NOT_FOUND, "Vehicle category not found");
  }

  const activeVehicles = await prisma.vehicle.count({
    where: { vehicleCategoryId: id },
  });

  let result;
  if (activeVehicles > 0) {
    result = await prisma.vehicleCategory.update({
      where: { id },
      data: { isActive: false },
    });
    await logCatalogAudit(
      adminUserId,
      CatalogAuditAction.RETIRE,
      "VehicleCategory",
      id,
      existing,
      result,
      "Vehicle category deactivated because active vehicles reference it",
    );
  } else {
    result = await prisma.vehicleCategory.delete({ where: { id } });
    await logCatalogAudit(
      adminUserId,
      CatalogAuditAction.DELETE,
      "VehicleCategory",
      id,
      existing,
      null,
    );
  }

  invalidateCatalogCache();
  return result;
};

// ── UNITS ─────────────────────────────────────────────────────────────────
export const getUnits = async () => {
  return prisma.unit.findMany({ orderBy: { code: "asc" } });
};

export const upsertUnit = async (payload: any, adminUserId?: string) => {
  const { id, code: providedCode, ...unitData } = payload;
  const existing = id
    ? await prisma.unit.findUnique({ where: { id } })
    : null;

  let result: any;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      result = id
        ? await prisma.unit.update({
            where: { id },
            data: unitData,
          })
        : await prisma.unit.create({
            data: {
              ...unitData,
              code: providedCode || (await generateUnitCode(prisma, unitData)),
            },
          });
      break;
    } catch (err: any) {
      const canRetry =
        !id && !providedCode && err?.code === "P2002" && attempt < 4;
      if (!canRetry) throw err;
    }
  }

  await logCatalogAudit(
    adminUserId,
    existing ? CatalogAuditAction.UPDATE : CatalogAuditAction.CREATE,
    "Unit",
    result.id,
    existing,
    { ...unitData, code: result.code },
  );

  invalidateCatalogCache();
  return result;
};

export const deleteUnit = async (id: string, adminUserId?: string) => {
  const existing = await prisma.unit.findUnique({ where: { id } });
  if (!existing) {
    throw new CustomError(httpStatus.NOT_FOUND, "Unit not found");
  }

  const activeRates = await prisma.itemRate.count({
    where: { unitId: id, isActive: true },
  });
  if (activeRates > 0) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Cannot delete unit: active item rates reference this unit.",
    );
  }

  const materialUnits = await prisma.materialCategoryUnit.count({
    where: { unitId: id },
  });
  if (materialUnits > 0) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Cannot delete unit: material categories reference this unit.",
    );
  }

  const result = await prisma.unit.delete({ where: { id } });
  await logCatalogAudit(
    adminUserId,
    CatalogAuditAction.DELETE,
    "Unit",
    id,
    existing,
    null,
  );

  invalidateCatalogCache();
  return result;
};

// ── MATERIALS ─────────────────────────────────────────────────────────────
export const getMaterials = async () => {
  return prisma.materialCategory.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    include: {
      units: { include: { unit: true } },
      children: {
        include: { units: { include: { unit: true } } },
      },
    },
  });
};

const MATERIAL_CODE_MAX_LENGTH = 64;
const UNIT_CODE_MAX_LENGTH = 32;

const buildCodeBase = (
  value: string,
  maxLength: number,
  fallback: string,
): string => {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, maxLength);
  return normalized || fallback;
};

const generateUniqueCode = async (
  findExisting: (code: string) => Promise<unknown>,
  value: string,
  maxLength: number,
  fallback: string,
): Promise<string> => {
  const base = buildCodeBase(value, maxLength, fallback);
  let candidate = base;
  let suffix = 1;

  while (await findExisting(candidate)) {
    suffix += 1;
    const suffixText = `_${suffix}`;
    candidate = `${base.slice(0, maxLength - suffixText.length)}${suffixText}`;
  }

  return candidate;
};

const generateMaterialCode = (tx: any, name: string): Promise<string> =>
  generateUniqueCode(
    (code) => tx.materialCategory.findUnique({ where: { code } }),
    name,
    MATERIAL_CODE_MAX_LENGTH,
    "MATERIAL",
  );

const generateUnitCode = (tx: any, payload: any): Promise<string> =>
  generateUniqueCode(
    (code) => tx.unit.findUnique({ where: { code } }),
    payload.symbol?.trim() || payload.name,
    UNIT_CODE_MAX_LENGTH,
    "UNIT",
  );

export const upsertMaterialCategory = async (payload: any, adminUserId?: string) => {
  const { units = [], code: providedCode, ...materialFields } = payload;
  const { id, ...materialData } = materialFields;
  const existing = id
    ? await prisma.materialCategory.findUnique({
        where: { id },
        include: { units: true },
      })
    : null;

  let result: any = null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      result = await prisma.$transaction(async (tx: any) => {
        const category = id
          ? await tx.materialCategory.update({
              where: { id },
              data: materialData,
            })
          : await tx.materialCategory.create({
              data: {
                ...materialData,
                code: providedCode || (await generateMaterialCode(tx, materialData.name)),
              },
            });

        if (Array.isArray(units)) {
          await tx.materialCategoryUnit.deleteMany({
            where: { materialCategoryId: category.id },
          });
          if (units.length > 0) {
            await tx.materialCategoryUnit.createMany({
              data: units.map((u: any) => ({
                materialCategoryId: category.id,
                unitId: u.unitId,
                isDefault: u.isDefault ?? false,
                kgPerUnit: Number(u.kgPerUnit ?? 0),
                m3PerUnit: Number(u.m3PerUnit ?? 0),
              })),
            });
          }
        }

        return tx.materialCategory.findUnique({
          where: { id: category.id },
          include: { units: { include: { unit: true } } },
        });
      });
      break;
    } catch (err: any) {
      const canRetry =
        !id && !providedCode && err?.code === "P2002" && attempt < 4;
      if (!canRetry) throw err;
    }
  }

  await logCatalogAudit(
    adminUserId,
    existing ? CatalogAuditAction.UPDATE : CatalogAuditAction.CREATE,
    "MaterialCategory",
    result?.id ?? null,
    existing,
    payload,
  );

  invalidateCatalogCache();
  return result;
};

export const deleteMaterialCategory = async (id: string, adminUserId?: string) => {
  const existing = await prisma.materialCategory.findUnique({ where: { id } });
  if (!existing) {
    throw new CustomError(httpStatus.NOT_FOUND, "Material category not found");
  }

  const childrenCount = await prisma.materialCategory.count({
    where: { parentId: id },
  });
  if (childrenCount > 0) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Cannot delete material: child subcategories exist.",
    );
  }

  const activeRates = await prisma.itemRate.count({
    where: { materialCategoryId: id, isActive: true },
  });
  if (activeRates > 0) {
    const result = await prisma.materialCategory.update({
      where: { id },
      data: { isActive: false },
    });
    await logCatalogAudit(
      adminUserId,
      CatalogAuditAction.RETIRE,
      "MaterialCategory",
      id,
      existing,
      result,
      "Deactivated because active item rates reference this material",
    );
    invalidateCatalogCache();
    return result;
  }

  const result = await prisma.materialCategory.delete({ where: { id } });
  await logCatalogAudit(
    adminUserId,
    CatalogAuditAction.DELETE,
    "MaterialCategory",
    id,
    existing,
    null,
  );

  invalidateCatalogCache();
  return result;
};

// ── ITEM RATES ────────────────────────────────────────────────────────────
export const getItemRates = async () => {
  return prisma.itemRate.findMany({
    include: {
      tiers: true,
      materialCategory: true,
      unit: true,
      vehicleCategory: true,
    },
    orderBy: { createdAt: "desc" },
  });
};

export const upsertItemRate = async (payload: any, adminUserId?: string) => {
  const { tiers = [], ...rateData } = payload;

  const existing = rateData.id
    ? await prisma.itemRate.findUnique({
        where: { id: rateData.id },
        include: { tiers: true },
      })
    : null;

  const result = await prisma.$transaction(async (tx: any) => {
    if (rateData.id) {
      await tx.itemRateTier.deleteMany({ where: { itemRateId: rateData.id } });
      return tx.itemRate.update({
        where: { id: rateData.id },
        data: {
          ...rateData,
          tiers: {
            create: tiers.map((t: any) => ({
              minQty: Number(t.minQty),
              maxQty: t.maxQty !== undefined && t.maxQty !== null ? Number(t.maxQty) : null,
              rate: Number(t.rate),
            })),
          },
        },
        include: { tiers: true, materialCategory: true, unit: true, vehicleCategory: true },
      });
    }

    return tx.itemRate.create({
      data: {
        ...rateData,
        tiers: {
          create: tiers.map((t: any) => ({
            minQty: Number(t.minQty),
            maxQty: t.maxQty !== undefined && t.maxQty !== null ? Number(t.maxQty) : null,
            rate: Number(t.rate),
          })),
        },
      },
      include: { tiers: true, materialCategory: true, unit: true, vehicleCategory: true },
    });
  });

  await logCatalogAudit(
    adminUserId,
    existing ? CatalogAuditAction.UPDATE : CatalogAuditAction.CREATE,
    "ItemRate",
    result.id,
    existing,
    payload,
  );

  invalidateCatalogCache();
  return result;
};

export const deleteItemRate = async (id: string, adminUserId?: string) => {
  const existing = await prisma.itemRate.findUnique({ where: { id } });
  if (!existing) {
    throw new CustomError(httpStatus.NOT_FOUND, "Item rate not found");
  }

  const result = await prisma.itemRate.delete({ where: { id } });
  await logCatalogAudit(
    adminUserId,
    CatalogAuditAction.DELETE,
    "ItemRate",
    id,
    existing,
    null,
  );

  invalidateCatalogCache();
  return result;
};

// ── TRIP RULES ────────────────────────────────────────────────────────────
export const getTripRules = async () => {
  return prisma.tripRule.findMany({ orderBy: { key: "asc" } });
};

export const upsertTripRule = async (
  key: string,
  value: any,
  adminUserId?: string,
) => {
  const existing = await prisma.tripRule.findUnique({ where: { key } });

  const result = await prisma.tripRule.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });

  await logCatalogAudit(
    adminUserId,
    existing ? CatalogAuditAction.UPDATE : CatalogAuditAction.CREATE,
    "TripRule",
    result.id,
    existing?.value,
    value,
    `TripRule key: ${key}`,
  );

  invalidateCatalogCache();
  return result;
};

export const updateTripRulesBatch = async (
  rules: Record<string, any>,
  adminUserId?: string,
) => {
  const results = [];
  for (const [key, value] of Object.entries(rules)) {
    results.push(await upsertTripRule(key, value, adminUserId));
  }
  return results;
};

// ── PREVIEW SIMULATOR ─────────────────────────────────────────────────────
export const previewQuote = async (payload: QuoteInput) => {
  const snapshot = await loadCatalogSnapshot();
  return quote(payload, snapshot);
};

// ── PRICING VERSIONS & PUBLISH ────────────────────────────────────────────
export const getPricingVersions = async () => {
  return prisma.pricingVersion.findMany({ orderBy: { version: "desc" } });
};

export const createPricingVersion = async (
  notes: string | undefined,
  adminUserId?: string,
) => {
  const latest = await prisma.pricingVersion.findFirst({
    orderBy: { version: "desc" },
  });
  const nextVersion = (latest?.version ?? 0) + 1;

  const result = await prisma.pricingVersion.create({
    data: { version: nextVersion, status: "draft", notes: notes ?? null },
  });

  await logCatalogAudit(
    adminUserId,
    CatalogAuditAction.CREATE,
    "PricingVersion",
    result.id,
    null,
    result,
    `Draft version ${nextVersion}`,
    result.id,
  );

  return result;
};

export const validateCatalogForPublish = async (): Promise<string[]> => {
  const errors: string[] = [];

  const vehicles = await prisma.vehicleCategory.findMany();
  if (vehicles.length === 0) {
    errors.push("At least one vehicle category must be defined.");
  }
  for (const v of vehicles) {
    if (v.baseFare < 0) errors.push(`Vehicle ${v.code}: baseFare cannot be negative.`);
    if (v.minimumFare < 0) errors.push(`Vehicle ${v.code}: minimumFare cannot be negative.`);
    if (v.perKmRate < 0) errors.push(`Vehicle ${v.code}: perKmRate cannot be negative.`);
  }

  const materials = await prisma.materialCategory.findMany({
    where: { isActive: true },
    include: { units: true },
  });
  for (const m of materials) {
    if (m.units.length === 0) {
      errors.push(`Material "${m.name}" has no allowed units configured.`);
    }
  }

  const rates = await prisma.itemRate.findMany({
    where: { isActive: true },
    include: { tiers: true },
  });
  for (const r of rates) {
    if (r.rate < 0) {
      errors.push(`Rate ${r.id} has negative value (${r.rate}).`);
    }
    for (const t of r.tiers) {
      if (t.rate < 0) {
        errors.push(`Tier in rate ${r.id} has negative rate (${t.rate}).`);
      }
    }
  }

  const rateKeys = new Set<string>();
  for (const r of rates) {
    const key = `${r.materialCategoryId}:${r.unitId}:${r.vehicleCategoryId ?? "ALL"}`;
    if (rateKeys.has(key)) {
      errors.push(`Overlapping active rate found for material/unit/vehicle: ${key}`);
    } else {
      rateKeys.add(key);
    }
  }

  const rules = await prisma.tripRule.findMany();
  const ruleMap = new Map(rules.map((r: any) => [r.key, r.value]));
  const vatRate = Number(ruleMap.get("vatRate") ?? 0);
  const platformFeeRate = Number(ruleMap.get("platformFeeRate") ?? 0);
  if (vatRate < 0 || vatRate > 1) {
    errors.push("vatRate must be between 0 and 1.");
  }
  if (platformFeeRate < 0 || platformFeeRate > 1) {
    errors.push("platformFeeRate must be between 0 and 1.");
  }

  return errors;
};

export const publishPricingVersion = async (
  id: string,
  adminUserId?: string,
) => {
  const validationErrors = await validateCatalogForPublish();
  if (validationErrors.length > 0) {
    throw new CustomError(
      httpStatus.UNPROCESSABLE_ENTITY,
      `Publish validation failed:\n${validationErrors.join("\n")}`,
    );
  }

  const result = await prisma.$transaction(async (tx: any) => {
    await tx.pricingVersion.updateMany({
      where: { status: "published" },
      data: { status: "archived" },
    });

    return tx.pricingVersion.update({
      where: { id },
      data: {
        status: "published",
        publishedAt: new Date(),
        publishedByUserId: adminUserId ?? null,
      },
    });
  });

  await logCatalogAudit(
    adminUserId,
    CatalogAuditAction.PUBLISH,
    "PricingVersion",
    id,
    null,
    result,
    `Published version ${result.version}`,
    result.id,
  );

  invalidateCatalogCache();
  return result;
};

// ── AUDIT ─────────────────────────────────────────────────────────────────
export const getPricingAudit = async (limit = 100) => {
  return prisma.catalogAudit.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
  });
};

// ── MARKET PERFORMANCE & CALIBRATION (Spec §14) ───────────────────────────
export const getMarketPerformance = async () => {
  const [vehicles, completedTrips, totalRequestsCount] = await Promise.all([
    prisma.vehicleCategory.findMany({
      orderBy: { sortOrder: "asc" },
    }),
    prisma.trip.findMany({
      where: { status: "delivered" },
      include: {
        freightRequest: {
          select: {
            id: true,
            requestNo: true,
            estimatedPrice: true,
            totalPrice: true,
            lockedPrice: true,
            distanceKm: true,
            vehicleCategoryId: true,
            cargoType: true,
          },
        },
      },
      take: 500,
      orderBy: { completedAt: "desc" },
    }),
    prisma.freightRequest.count(),
  ]);

  const categoryStats = vehicles.map((v: any) => {
    const trips = completedTrips.filter(
      (t: any) => t.freightRequest?.vehicleCategoryId === v.id,
    );

    let sumEstimated = 0;
    let sumFinal = 0;
    let sumPercentageError = 0;
    let validPairs = 0;

    for (const t of trips) {
      const est = t.freightRequest?.estimatedPrice ?? 0;
      const finalPrice = t.freightRequest?.lockedPrice ?? t.freightRequest?.totalPrice ?? 0;
      if (est > 0 && finalPrice > 0) {
        sumEstimated += est;
        sumFinal += finalPrice;
        sumPercentageError += Math.abs(finalPrice - est) / est;
        validPairs++;
      }
    }

    const avgEstimatedPrice = validPairs > 0 ? Number((sumEstimated / validPairs).toFixed(2)) : null;
    const avgFinalPrice = validPairs > 0 ? Number((sumFinal / validPairs).toFixed(2)) : null;
    const accuracyRatio =
      avgEstimatedPrice && avgFinalPrice
        ? Number((avgFinalPrice / avgEstimatedPrice).toFixed(3))
        : 1.0;
    const meanPercentageError =
      validPairs > 0 ? Number(((sumPercentageError / validPairs) * 100).toFixed(1)) : 0;

    let status: "optimal" | "fair" | "needs_calibration" = "optimal";
    if (meanPercentageError > 25) {
      status = "needs_calibration";
    } else if (meanPercentageError > 10) {
      status = "fair";
    }

    return {
      vehicleCategoryId: v.id,
      code: v.code,
      name: v.name,
      completedTripsCount: trips.length,
      avgEstimatedPrice,
      avgFinalPrice,
      accuracyRatio,
      meanPercentageError,
      status,
    };
  });

  const totalCompletedTrips = completedTrips.length;
  let overallSumEstimated = 0;
  let overallSumFinal = 0;
  let overallValid = 0;

  for (const t of completedTrips) {
    const est = t.freightRequest?.estimatedPrice ?? 0;
    const finalPrice = t.freightRequest?.lockedPrice ?? t.freightRequest?.totalPrice ?? 0;
    if (est > 0 && finalPrice > 0) {
      overallSumEstimated += est;
      overallSumFinal += finalPrice;
      overallValid++;
    }
  }

  const overallAccuracyRatio =
    overallValid > 0 && overallSumEstimated > 0
      ? Number((overallSumFinal / overallSumEstimated).toFixed(3))
      : 1.0;

  const conversionRate =
    totalRequestsCount > 0
      ? Number(((totalCompletedTrips / totalRequestsCount) * 100).toFixed(1))
      : 0;

  return {
    kpis: {
      totalQuotesRequested: totalRequestsCount,
      totalTripsCompleted: totalCompletedTrips,
      conversionRate,
      overallAccuracyRatio,
    },
    categoryStats,
  };
};
