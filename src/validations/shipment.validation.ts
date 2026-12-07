import config from "../config/config";
import { vehicleTypeSchema } from "./vehicle.validation";
import { quoteItemSchema, quoteServicesSchema } from "./pricing.validation";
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

const requiredTrimmedString = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} is too long`);

const imageUrlSchema = z
  .string()
  .trim()
  .url("Cargo photo URL must be a valid URL")
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Cargo photo URL must start with http:// or https://",
  });

const shipmentLocationSchema = z.object({
  label: optionalTrimmedString(120, "Location label").optional(),
  addressLine1: optionalTrimmedString(255, "Address line 1").optional(),
  addressLine2: optionalTrimmedString(255, "Address line 2").optional(),
  city: optionalTrimmedString(120, "City").optional(),
  region: optionalTrimmedString(120, "Region").optional(),
  country: optionalTrimmedString(120, "Country").optional().default("Ethiopia"),
  postalCode: optionalTrimmedString(32, "Postal code").optional(),
  latitude: z
    .number({ error: "Latitude must be a number" })
    .min(-90, "Latitude must be between -90 and 90")
    .max(90, "Latitude must be between -90 and 90"),
  longitude: z
    .number({ error: "Longitude must be a number" })
    .min(-180, "Longitude must be between -180 and 180")
    .max(180, "Longitude must be between -180 and 180"),
});

export const createShipmentSchema = z.object({
  body: z.object({
    cargoType: requiredTrimmedString(2, 120, "Cargo type"),
    truckType: vehicleTypeSchema.optional(),
    deliveryUrgency: optionalTrimmedString(50, "Delivery urgency").optional(),
    scheduleType: z.enum(["instant", "scheduled"]).optional().default("instant"),
    pickupSchedule: z
      .preprocess(
        (value) => {
          if (value === undefined || value === null || value === "") return null;
          return value;
        },
        z.coerce.date({ error: "pickupSchedule must be a valid date" }).nullable(),
      )
      .optional(),
    pickupWindowEnd: z
      .preprocess(
        (value) => {
          if (value === undefined || value === null || value === "") return undefined;
          return value;
        },
        z.coerce.date().optional(),
      ),
    cargoDescription: optionalTrimmedString(500, "Cargo description").optional(),
    weightKg: z
      .number({ error: "weightKg must be a number" })
      .positive("weightKg must be greater than zero")
      .nullable()
      .optional(),
    volumeM3: z
      .number({ error: "volumeM3 must be a number" })
      .positive("volumeM3 must be greater than zero")
      .nullable()
      .optional(),
    fragile: z.boolean().optional(),
    requiresLiftgate: z.boolean().optional(),
    cargoPhotos: z.array(imageUrlSchema).max(10, "Maximum 10 cargo photos").optional(),
    items: z
      .array(quoteItemSchema)
      .min(1, "At least one item is required")
      .max(50, "A maximum of 50 items is supported")
      .optional(),
    vehicleCategory: z.string().trim().min(1).optional(),
    distanceKm: z
      .number({ error: "distanceKm must be a number" })
      .nonnegative("distanceKm cannot be negative")
      .optional(),
    roadCondition: z.string().trim().max(64).nullable().optional(),
    seasonal: z.boolean().nullable().optional(),
    discount: z
      .number({ error: "discount must be a number" })
      .nonnegative("discount cannot be negative")
      .nullable()
      .optional(),
    services: quoteServicesSchema.nullable().optional(),
    vehicleCapacityKg: z.number().positive().nullable().optional(),
    vehicleCapacityM3: z.number().positive().nullable().optional(),
    pickup: shipmentLocationSchema,
    destination: shipmentLocationSchema,
  }).superRefine((data, ctx) => {
    if (data.scheduleType === "scheduled") {
      if (!data.pickupSchedule) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pickupSchedule"],
          message: "pickupSchedule is required when scheduleType is 'scheduled'",
        });
      }
    }
  }),
});

export const shipmentIdParamsSchema = z.object({
  params: z.object({
    shipmentId: z.string().uuid("Invalid shipmentId"),
  }),
});

export const customerConfirmSchema = z.object({
  body: z.object({
    status: z.literal("confirmed"),
  }),
});

export const submitRatingSchema = z.object({
  body: z.object({
    overallRating: z.number().int().min(1).max(5),
    punctualityRating: z.number().int().min(1).max(5),
    cargoSafetyRating: z.number().int().min(1).max(5),
    feedback: z.string().trim().max(500).optional(),
  }),
});

export const estimatePriceSchema = z.object({
  body: z.object({
    weightKg: z
      .number({ error: "weightKg must be a number" })
      .positive("weightKg must be greater than zero")
      .nullable()
      .optional(),
    volumeM3: z
      .number({ error: "volumeM3 must be a number" })
      .positive("volumeM3 must be greater than zero")
      .nullable()
      .optional(),
    fragile: z.boolean().optional(),
    requiresLiftgate: z.boolean().optional(),
  }),
});

export const listMyShipmentsQuerySchema = z.object({
  query: z.object({
    status: z
      .enum(["pending", "scheduled", "matching", "driver_assigned", "in_transit", "delivered", "cancelled", "active"])
      .optional(),
  }),
});
