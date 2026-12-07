import { z } from "zod";

import { ETHIOPIAN_PHONE_REGEX, normalizeEthiopianPhone } from "../utils/auth.helper";

export const ethiopianPhoneSchema = z
  .string()
  .trim()
  .refine((value) => ETHIOPIAN_PHONE_REGEX.test(value.replace(/[\s-]/g, "")), {
    message:
      "Invalid Ethiopian phone number. Use formats like +2519XXXXXXXX or 09XXXXXXXX.",
  })
  .transform(normalizeEthiopianPhone);

export const optionalEmailSchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().toLowerCase().email("Invalid email").optional(),
);

export const passwordSchema = z
  .string()
  .length(4, "PIN must be exactly 4 digits")
  .regex(/^\d{4}$/, "PIN must contain only numbers");

export const userRoleSchema = z.enum(["customer", "driver", "fleet_owner", "admin", "company"]);

// Roles a user may self-select at signup — privileged roles are assigned server-side only.
export const selfRegisterRoleSchema = z.enum(["customer", "driver", "fleet_owner", "company"]);

export const registerUserSchema = z.object({
  body: z.object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name is too long"),
    phone: ethiopianPhoneSchema,
    email: optionalEmailSchema, // optional for registration
    password: passwordSchema,
    role: selfRegisterRoleSchema.default("customer"),
  }),
});

type RegisterUserInput = z.infer<typeof registerUserSchema>["body"];

const latitudeSchema = z.preprocess(
  (value) => {
    if (typeof value === "string") return parseFloat(value);
    return value;
  },
  z.number().min(-90).max(90).optional(),
);

const longitudeSchema = z.preprocess(
  (value) => {
    if (typeof value === "string") return parseFloat(value);
    return value;
  },
  z.number().min(-180).max(180).optional(),
);

export const updateCurrentUserSchema = z.object({
  body: z
    .object({
      profile: z
        .object({
          fullName: z
            .string()
            .trim()
            .min(2, "Full name must be at least 2 characters")
            .max(120, "Full name is too long")
            .optional(),
          email: optionalEmailSchema.optional(),
          preferredLanguage: z.string().trim().max(10).optional(),
        })
        .optional(),
      address: z
        .object({
          label: z.string().trim().max(100).nullable().optional(),
          addressLine1: z.string().trim().min(1, "Address is required").optional(),
          addressLine2: z.string().trim().max(200).nullable().optional(),
          city: z.string().trim().max(100).nullable().optional(),
          region: z.string().trim().max(100).nullable().optional(),
          country: z.string().trim().min(1, "Country is required").optional(),
          postalCode: z.string().trim().max(20).nullable().optional(),
          latitude: latitudeSchema,
          longitude: longitudeSchema,
        })
        .nullable()
        .optional(),
      notificationsEnabled: z.boolean().optional(),
    })
    .refine((value) => Object.keys(value).length > 0, {
      message: "Provide at least one field to update",
    }),
});
