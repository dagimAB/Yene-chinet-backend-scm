import type {
  CapacityResult,
  CatalogSnapshot,
  MinimumVolumeEnforcement,
  QuoteItemInput,
} from "../types/pricing.types";
import { round2 } from "./round";

export interface CapacityLimits {
  maxWeightKg?: number | null;
  maxVolumeM3?: number | null;
  minimumVolumeM3?: number | null;
  minimumVolumeEnforcement?: MinimumVolumeEnforcement;
}

export const checkCapacity = (
  items: QuoteItemInput[],
  catalog: CatalogSnapshot,
  limits: CapacityLimits,
): CapacityResult => {
  const materials = new Map(catalog.materials.map((material) => [material.id, material]));
  const unknownConversions: string[] = [];

  let weightKg = 0;
  let volumeM3 = 0;

  for (const item of items) {
    const material = materials.get(item.materialCategoryId);
    if (!material) {
      unknownConversions.push(item.materialCategoryId);
      continue;
    }

    const conversion = material.units.find((entry) => entry.unitId === item.unitId);
    if (!conversion) {
      unknownConversions.push(`${material.name}/${item.unitId}`);
      continue;
    }

    weightKg += conversion.kgPerUnit * item.quantity;
    volumeM3 += conversion.m3PerUnit * item.quantity;
  }

  weightKg = round2(weightKg);
  volumeM3 = round2(volumeM3);

  const maxWeightKg = limits.maxWeightKg ?? null;
  const maxVolumeM3 = limits.maxVolumeM3 ?? null;
  const minimumVolumeM3 = limits.minimumVolumeM3 ?? null;
  const minimumVolumeEnforcement = limits.minimumVolumeEnforcement ?? "BLOCK";
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (maxWeightKg !== null && weightKg > maxWeightKg) {
    reasons.push(
      `Total weight ${weightKg} kg exceeds vehicle capacity ${maxWeightKg} kg`,
    );
  }
  if (maxVolumeM3 !== null && volumeM3 > maxVolumeM3) {
    reasons.push(
      `Total volume ${volumeM3} m3 exceeds vehicle capacity ${maxVolumeM3} m3`,
    );
  }

  const belowMinimum =
    minimumVolumeM3 !== null && volumeM3 < minimumVolumeM3;

  if (belowMinimum && minimumVolumeEnforcement !== "OFF") {
    const message =
      `Total volume ${volumeM3} m3 is below the minimum ${minimumVolumeM3} m3 required for this vehicle`;

    if (unknownConversions.length > 0) {
      warnings.push(
        `${message}. The minimum could not be fully verified because some items are missing conversions`,
      );
    } else if (minimumVolumeEnforcement === "BLOCK") {
      reasons.push(message);
    } else {
      warnings.push(message);
    }
  }

  return {
    weightKg,
    volumeM3,
    maxWeightKg,
    maxVolumeM3,
    minimumVolumeM3,
    minimumVolumeEnforcement,
    belowMinimum,
    minimumVolumeBlocked:
      belowMinimum &&
      minimumVolumeEnforcement === "BLOCK" &&
      unknownConversions.length === 0,
    fits: reasons.length === 0,
    reasons,
    warnings,
    unknownConversions,
  };
};
