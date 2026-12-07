import { z } from "zod";

export const quoteItemSchema = z.object({
  materialCategoryId: z
    .string()
    .uuid("materialCategoryId must be a valid id"),
  unitId: z.string().uuid("unitId must be a valid id"),
  quantity: z
    .number({ error: "quantity must be a number" })
    .positive("quantity must be greater than zero"),
});

export const quoteServicesSchema = z.union([
  z.array(z.string()),
  z.record(z.string(), z.boolean()),
]);

export const pricingQuoteSchema = z.object({
  body: z
    .object({
      vehicleCategory: z.string().trim().min(1).optional(),
      truckType: z
        .enum(["PICKUP", "MINI_TRUCK", "MEDIUM_TRUCK", "HEAVY_TRUCK"])
        .optional(),
      distanceKm: z
        .number({ error: "distanceKm must be a number" })
        .nonnegative("distanceKm cannot be negative")
        .optional(),
      items: z
        .array(quoteItemSchema)
        .min(1, "At least one item is required")
        .max(50, "A maximum of 50 items is supported"),
      services: quoteServicesSchema.nullable().optional(),
      fragile: z.boolean().nullable().optional(),
      requiresLiftgate: z.boolean().nullable().optional(),
      roadCondition: z.string().trim().max(64).nullable().optional(),
      seasonal: z.boolean().nullable().optional(),
      discount: z
        .number({ error: "discount must be a number" })
        .nonnegative("discount cannot be negative")
        .nullable()
        .optional(),
      vehicleCapacityKg: z.number().positive().nullable().optional(),
      vehicleCapacityM3: z.number().positive().nullable().optional(),
      mode: z.enum(["fixed", "auto"]).nullable().optional(),
    })
    .refine(
      (value) =>
        Boolean(value.vehicleCategory || value.truckType || value.mode === "auto"),
      {
        message: "vehicleCategory or truckType is required unless mode is auto",
        path: ["vehicleCategory"],
      },
    ),
});

export const adminVehicleCategorySchema = z.object({
  body: z
    .object({
      id: z.string().uuid().optional(),
      code: z
        .string()
        .trim()
        .min(1)
        .max(32)
        .transform((val) => val.toUpperCase()),
      name: z.string().trim().min(1).max(64),
      baseFare: z.number().nonnegative("baseFare cannot be negative"),
      minimumFare: z.number().nonnegative("minimumFare cannot be negative"),
      perKmRate: z.number().nonnegative("perKmRate cannot be negative"),
      defaultWeightKg: z.number().positive().nullable().optional(),
      defaultVolumeM3: z.number().positive().nullable().optional(),
      minimumVolumeM3: z.number().positive().nullable().optional(),
      minimumVolumeEnforcement: z.enum(["BLOCK", "WARN", "OFF"]).optional(),
      isActive: z.boolean().optional(),
      sortOrder: z.number().int().optional(),
    })
    .superRefine((value, ctx) => {
      if (
        value.minimumVolumeM3 != null &&
        value.defaultVolumeM3 != null &&
        value.minimumVolumeM3 > value.defaultVolumeM3
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["minimumVolumeM3"],
          message: "minimumVolumeM3 cannot exceed defaultVolumeM3",
        });
      }
    }),
});

export const adminUnitSchema = z.object({
  body: z.object({
    id: z.string().uuid().optional(),
    code: z
      .string()
      .trim()
      .max(32)
      .optional()
      .transform((val) => (val ? val.toUpperCase() : undefined)),
    name: z.string().trim().min(1).max(64),
    symbol: z.string().trim().min(1).max(16),
    allowDecimals: z.boolean().default(true),
    isActive: z.boolean().optional(),
  }),
});

export const adminMaterialCategoryUnitSchema = z.object({
  unitId: z.string().uuid("unitId must be a valid UUID"),
  isDefault: z.boolean().optional(),
  kgPerUnit: z.number().nonnegative("kgPerUnit cannot be negative"),
  m3PerUnit: z.number().nonnegative("m3PerUnit cannot be negative"),
});

export const adminMaterialCategorySchema = z.object({
  body: z.object({
    id: z.string().uuid().optional(),
    code: z
      .string()
      .trim()
      .max(64)
      .optional()
      .transform((val) => (val ? val.toUpperCase() : undefined)),
    name: z.string().trim().min(1).max(128),
    parentId: z.string().uuid().nullable().optional(),
    defaultUnitId: z.string().uuid().nullable().optional(),
    sortOrder: z.number().int().optional(),
    isActive: z.boolean().optional(),
    units: z.array(adminMaterialCategoryUnitSchema).optional(),
  }),
});

export const adminItemRateTierSchema = z.object({
  minQty: z.number().nonnegative(),
  maxQty: z.number().nonnegative().nullable().optional(),
  rate: z.number().nonnegative("rate cannot be negative"),
});

export const adminItemRateSchema = z.object({
  body: z.object({
    id: z.string().uuid().optional(),
    materialCategoryId: z.string().uuid(),
    unitId: z.string().uuid(),
    vehicleCategoryId: z.string().uuid().nullable().optional(),
    rate: z.number().nonnegative("rate cannot be negative"),
    effectiveFrom: z.string().datetime().optional(),
    effectiveTo: z.string().datetime().nullable().optional(),
    isActive: z.boolean().optional(),
    tiers: z.array(adminItemRateTierSchema).optional(),
  }),
});

export const adminTripRuleSchema = z.object({
  body: z.object({
    key: z.string().trim().min(1).max(64),
    value: z.any(),
  }),
});

export const adminTripRulesBatchSchema = z.object({
  body: z.object({
    rules: z.record(z.string(), z.any()),
  }),
});

export const adminPricingVersionSchema = z.object({
  body: z.object({
    notes: z.string().trim().max(255).optional(),
  }),
});
