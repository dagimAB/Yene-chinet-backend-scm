import type {
  CatalogMaterial,
  CatalogRate,
  CatalogSnapshot,
  QuoteItemInput,
  RateSourceCode,
} from "../types/pricing.types";

export interface ResolvedRate {
  rate: number;
  source: RateSourceCode;
  rateId: string;
}

interface RateCandidate {
  materialCategoryId: string;
  vehicleCategoryId: string | null;
  source: RateSourceCode;
}

const isEffectiveAt = (
  rate: CatalogRate,
  now: number,
): boolean => {
  if (!rate.isActive) return false;

  const from = new Date(rate.effectiveFrom).getTime();
  if (Number.isNaN(from) || from > now) return false;

  if (rate.effectiveTo) {
    const to = new Date(rate.effectiveTo).getTime();
    if (!Number.isNaN(to) && to < now) return false;
  }

  return true;
};

const findEffectiveRate = (
  catalog: CatalogSnapshot,
  materialCategoryId: string,
  unitId: string,
  vehicleCategoryId: string | null,
  now: number,
): CatalogRate | undefined => {
  const matches = catalog.rates.filter(
    (rate) =>
      rate.materialCategoryId === materialCategoryId &&
      rate.unitId === unitId &&
      rate.vehicleCategoryId === vehicleCategoryId &&
      isEffectiveAt(rate, now),
  );

  if (matches.length === 0) return undefined;

  return matches.reduce((latest, candidate) =>
    new Date(candidate.effectiveFrom).getTime() >
    new Date(latest.effectiveFrom).getTime()
      ? candidate
      : latest,
  );
};

const applyTiers = (rate: CatalogRate, quantity: number): number => {
  if (!rate.tiers.length) return rate.rate;

  const tier = [...rate.tiers]
    .sort((a, b) => b.minQty - a.minQty)
    .find(
      (entry) =>
        quantity >= entry.minQty &&
        (entry.maxQty === null || quantity <= entry.maxQty),
    );

  return tier ? tier.rate : rate.rate;
};

const buildCandidates = (
  material: CatalogMaterial,
  vehicleCategoryId: string,
): RateCandidate[] => {
  const isSubcategory = material.parentId !== null;
  const ownVehicleSource: RateSourceCode = isSubcategory
    ? "SUBCATEGORY_VEHICLE"
    : "CATEGORY_VEHICLE";
  const ownAllSource: RateSourceCode = isSubcategory
    ? "SUBCATEGORY_ALL"
    : "CATEGORY_ALL";

  const candidates: RateCandidate[] = [
    {
      materialCategoryId: material.id,
      vehicleCategoryId,
      source: ownVehicleSource,
    },
    {
      materialCategoryId: material.id,
      vehicleCategoryId: null,
      source: ownAllSource,
    },
  ];

  if (material.parentId) {
    candidates.push(
      {
        materialCategoryId: material.parentId,
        vehicleCategoryId,
        source: "CATEGORY_VEHICLE",
      },
      {
        materialCategoryId: material.parentId,
        vehicleCategoryId: null,
        source: "CATEGORY_ALL",
      },
    );
  }

  return candidates;
};

export const resolveItemRate = (
  catalog: CatalogSnapshot,
  item: QuoteItemInput,
  vehicleCategoryId: string,
  now = Date.now(),
): ResolvedRate | null => {
  const material = catalog.materials.find(
    (entry) => entry.id === item.materialCategoryId,
  );
  if (!material) return null;

  for (const candidate of buildCandidates(material, vehicleCategoryId)) {
    const rate = findEffectiveRate(
      catalog,
      candidate.materialCategoryId,
      item.unitId,
      candidate.vehicleCategoryId,
      now,
    );

    if (rate) {
      return {
        rate: applyTiers(rate, item.quantity),
        source: candidate.source,
        rateId: rate.id,
      };
    }
  }

  return null;
};
