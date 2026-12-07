import httpStatus from "http-status";
import prisma from "../../../config/prisma";
import CustomError from "../../../utils/customError";
import type { AutoQuoteResult, QuoteInput, QuoteResult } from "../types/pricing.types";
import { loadCatalogSnapshot } from "./catalog.service";
import { quote as runQuote } from "./pricing.engine";
import { PricingEngineError } from "./pricing.errors";
import { round2 } from "./round";

const MIN_RANGE_SAMPLES = 3;
const RANGE_DISTANCE_TOLERANCE = 0.25;

/**
 * Builds an honest low/high range from comparable completed trips. If fewer
 * than three comparables exist, no range is returned rather than fabricating one.
 */
const attachComparableRange = async (result: QuoteResult): Promise<QuoteResult> => {
  if (
    result.status === "CAPACITY_EXCEEDED" ||
    result.status === "CAPACITY_BELOW_MINIMUM"
  ) {
    return { ...result, range: null };
  }

  try {
    const distanceKm = result.distanceKm;
    const where: any = {
      status: "delivered",
      totalPrice: { not: null },
    };

    if (result.vehicleCategory?.id) {
      where.vehicleCategoryId = result.vehicleCategory.id;
    }

    if (distanceKm > 0) {
      where.distanceKm = {
        gte: distanceKm * (1 - RANGE_DISTANCE_TOLERANCE),
        lte: distanceKm * (1 + RANGE_DISTANCE_TOLERANCE),
      };
    }

    const comparables = await prisma.freightRequest.findMany({
      where,
      select: { totalPrice: true },
      orderBy: { updatedAt: "desc" },
      take: 50,
    });

    const values = comparables
      .map((row: { totalPrice: number | null }) => row.totalPrice)
      .filter((value: number | null): value is number => typeof value === "number" && value > 0);

    if (values.length < MIN_RANGE_SAMPLES) {
      return { ...result, range: null };
    }

    return {
      ...result,
      range: {
        low: round2(Math.min(...values)),
        high: round2(Math.max(...values)),
        sampleSize: values.length,
      },
    };
  } catch {
    return { ...result, range: null };
  }
};

export async function getQuote(
  input: QuoteInput & { mode: "auto" },
): Promise<AutoQuoteResult>;
export async function getQuote(
  input: QuoteInput & { mode?: "fixed" },
): Promise<QuoteResult>;
export async function getQuote(
  input: QuoteInput,
): Promise<QuoteResult | AutoQuoteResult>;
export async function getQuote(
  input: QuoteInput,
): Promise<QuoteResult | AutoQuoteResult> {
  const snapshot = await loadCatalogSnapshot();

  if (input.mode === "auto") {
    const quotes: Array<{
      vehicleCategory: (typeof snapshot.vehicles)[number];
      quote: QuoteResult;
    }> = [];

    for (const v of snapshot.vehicles) {
      if (!v.isActive) continue;
      try {
        const q = runQuote(
          { ...input, vehicleCategory: v.code, mode: "fixed" },
          snapshot,
        );
        quotes.push({ vehicleCategory: v, quote: q });
      } catch {
        // ignore categories that fail configuration
      }
    }

    return {
      mode: "auto",
      quotes: await Promise.all(
        quotes.map(async (entry) => ({
          vehicleCategory: entry.vehicleCategory,
          quote: await attachComparableRange(entry.quote),
        })),
      ),
    };
  }

  try {
    return await attachComparableRange(runQuote(input, snapshot));
  } catch (error) {
    if (error instanceof PricingEngineError) {
      throw new CustomError(httpStatus.BAD_REQUEST, error.message);
    }
    throw error;
  }
};
