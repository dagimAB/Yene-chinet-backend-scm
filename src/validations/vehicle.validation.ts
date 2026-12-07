import { z } from "zod";

const optionalTrimmedString = (max: number, label: string) =>
  z.preprocess(
    (value) => {
      if (typeof value !== "string") return value;
      const trimmed = value.trim();
      return trimmed === "" ? null : trimmed;
    },
    z.string().max(max, `${label} is too long`).nullable(),
  );

const uuidOrNull = (label: string) =>
  z.preprocess(
    (value) => {
      if (typeof value !== "string") return value;
      const trimmed = value.trim();
      return trimmed === "" ? null : trimmed;
    },
    z.string().uuid(`Invalid ${label}`).nullable(),
  );

const vehicleStatusSchema = z.enum([
  "active",
  "inactive",
  "maintenance",
  "retired",
]);

export const vehicleTypeSchema = z.enum([
  "PICKUP",
  "MINI_TRUCK",
  "MEDIUM_TRUCK",
  "HEAVY_TRUCK",
]);

const imageUrlSchema = z
  .string()
  .trim()
  .url("Vehicle image URL must be a valid URL")
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Vehicle image URL must start with http:// or https://",
  });

const documentUrlSchema = z
  .string()
  .trim()
  .url("Vehicle document URL must be a valid URL")
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Vehicle document URL must start with http:// or https://",
  });

export const createVehicleSchema = z.object({
  body: z
    .object({
      organizationId: uuidOrNull("organizationId").optional(),
      plateNumber: z
        .string()
        .trim()
        .min(3, "Plate number must be at least 3 characters")
        .max(32, "Plate number is too long"),
      vin: optionalTrimmedString(64, "VIN").optional(),
      imageUrl: z.union([imageUrlSchema, z.null()]).optional(),
      ownershipFileUrl: z.union([documentUrlSchema, z.null()]).optional(),
      insuranceFileUrl: z.union([documentUrlSchema, z.null()]).optional(),
      vehicleType: vehicleTypeSchema.optional(),
      vehicleCategoryId: uuidOrNull("vehicleCategoryId").optional(),
      brand: optionalTrimmedString(80, "Brand").optional(),
      model: optionalTrimmedString(80, "Model").optional(),
      year: z
        .number({ error: "Year must be a number" })
        .int("Year must be an integer")
        .min(1900, "Year must be 1900 or later")
        .max(2100, "Year is too large")
        .nullable()
        .optional(),
      capacityKg: z
        .number({ error: "capacityKg must be a number" })
        .positive("capacityKg must be greater than zero"),
      capacityM3: z
        .number({ error: "capacityM3 must be a number" })
        .positive("capacityM3 must be greater than zero")
        .nullable()
        .optional(),
      currentDriverUserId: uuidOrNull("currentDriverUserId").optional(),
    })
    .refine((value) => Boolean(value.vehicleType || value.vehicleCategoryId), {
      message: "vehicleType or vehicleCategoryId is required",
      path: ["vehicleType"],
    }),
});

export const updateVehicleSchema = z.object({
  body: z
    .object({
      organizationId: uuidOrNull("organizationId").optional(),
      plateNumber: z
        .string()
        .trim()
        .min(3, "Plate number must be at least 3 characters")
        .max(32, "Plate number is too long")
        .optional(),
      vin: optionalTrimmedString(64, "VIN").optional(),
      imageUrl: z.union([imageUrlSchema, z.null()]).optional(),
      ownershipFileUrl: z.union([documentUrlSchema, z.null()]).optional(),
      insuranceFileUrl: z.union([documentUrlSchema, z.null()]).optional(),
      vehicleType: vehicleTypeSchema.optional(),
      vehicleCategoryId: uuidOrNull("vehicleCategoryId").optional(),
      brand: optionalTrimmedString(80, "Brand").optional(),
      model: optionalTrimmedString(80, "Model").optional(),
      year: z
        .number({ error: "Year must be a number" })
        .int("Year must be an integer")
        .min(1900, "Year must be 1900 or later")
        .max(2100, "Year is too large")
        .nullable()
        .optional(),
      capacityKg: z
        .number({ error: "capacityKg must be a number" })
        .positive("capacityKg must be greater than zero")
        .optional(),
      capacityM3: z
        .number({ error: "capacityM3 must be a number" })
        .positive("capacityM3 must be greater than zero")
        .nullable()
        .optional(),
      status: vehicleStatusSchema.optional(),
      currentDriverUserId: uuidOrNull("currentDriverUserId").optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "Provide at least one vehicle field to update",
    }),
  params: z.object({
    vehicleId: z.string().uuid("Invalid vehicleId"),
  }),
});

export const updateVehicleStatusSchema = z.object({
  body: z.object({
    status: vehicleStatusSchema,
    currentDriverUserId: uuidOrNull("currentDriverUserId").optional(),
  }),
  params: z.object({
    vehicleId: z.string().uuid("Invalid vehicleId"),
  }),
});

export const getVehicleByIdSchema = z.object({
  params: z.object({
    vehicleId: z.string().uuid("Invalid vehicleId"),
  }),
});

export const deleteVehicleSchema = getVehicleByIdSchema;
