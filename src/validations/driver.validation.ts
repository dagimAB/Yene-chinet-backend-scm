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

const imageUrlSchema = z
  .string()
  .trim()
  .url("Document URL must be a valid URL")
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Document URL must start with http:// or https://",
  });

const driverDocumentsSchema = z.object({
  nationalIdFrontUrl: imageUrlSchema,
  nationalIdBackUrl: imageUrlSchema,
  licenseFrontUrl: imageUrlSchema,
  licenseBackUrl: imageUrlSchema,
});

const driverDocumentsUpdateSchema = driverDocumentsSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  {
    message: "Documents update requires at least one field",
  },
);

export const registerDriverSchema = z.object({
  body: z.object({
    nationalIdNumber: optionalTrimmedString(100, "National ID number").optional(),
    licenseNumber: z
      .string()
      .trim()
      .min(3, "License number must be at least 3 characters")
      .max(100, "License number is too long"),
    organizationId: uuidOrNull("organizationId").optional(),
    activeVehicleId: uuidOrNull("activeVehicleId").optional(),
    documents: driverDocumentsSchema,
  }),
});

export const updateDriverSchema = z.object({
  body: z
    .object({
      nationalIdNumber: optionalTrimmedString(100, "National ID number").optional(),
      licenseNumber: z
        .string()
        .trim()
        .min(3, "License number must be at least 3 characters")
        .max(100, "License number is too long")
        .optional(),
      organizationId: uuidOrNull("organizationId").optional(),
      activeVehicleId: uuidOrNull("activeVehicleId").optional(),
      preferredLanguage: z.string().trim().max(10).optional(),
      documents: driverDocumentsUpdateSchema.optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "Provide at least one driver field to update",
    }),
});

export const updateDriverStatusSchema = z.object({
  body: z.object({
    onlineStatus: z.boolean({
      error: "onlineStatus must be a boolean",
    }),
    activeVehicleId: uuidOrNull("activeVehicleId").optional(),
  }),
});
