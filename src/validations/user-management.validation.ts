import { z } from "zod";
import { optionalEmailSchema } from "./user.validation";

const imageUrlSchema = z
  .string()
  .trim()
  .url("Profile image URL must be a valid URL")
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Profile image URL must start with http:// or https://",
  });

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

const profileUpdateSchema = z
  .object({
    fullName: requiredTrimmedString(2, 120, "Full name").optional(),
    email: optionalEmailSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Profile update requires at least one field",
  });

const addressUpdateSchema = z
  .object({
    label: optionalTrimmedString(120, "Address label").optional(),
    addressLine1: requiredTrimmedString(2, 255, "Address line 1").optional(),
    addressLine2: optionalTrimmedString(255, "Address line 2").optional(),
    city: optionalTrimmedString(120, "City").optional(),
    region: optionalTrimmedString(120, "Region").optional(),
    country: requiredTrimmedString(2, 120, "Country").optional(),
    postalCode: optionalTrimmedString(32, "Postal code").optional(),
    latitude: z
      .number({ error: "Latitude must be a number" })
      .min(-90, "Latitude must be between -90 and 90")
      .max(90, "Latitude must be between -90 and 90")
      .optional(),
    longitude: z
      .number({ error: "Longitude must be a number" })
      .min(-180, "Longitude must be between -180 and 180")
      .max(180, "Longitude must be between -180 and 180")
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Address update requires at least one field",
  });

export const updateUserMeSchema = z.object({
  body: z
    .object({
      profile: profileUpdateSchema.optional(),
      address: z.union([addressUpdateSchema, z.null()]).optional(),
    })
    .refine((value) => value.profile !== undefined || value.address !== undefined, {
      message: "Provide profile or address to update",
    }),
});

export const updateProfilePictureSchema = z.object({
  body: z.object({
    profileImageUrl: imageUrlSchema,
  }),
});
