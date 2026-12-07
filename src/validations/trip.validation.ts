import { z } from "zod";
import type { TripStatus } from "../types";

const imageUrlSchema = z
  .string()
  .trim()
  .url("Photo URL must be a valid URL")
  .refine((value) => /^https?:\/\//i.test(value), {
    message: "Photo URL must start with http:// or https://",
  });

export const tripIdParamsSchema = z.object({
  params: z.object({
    tripId: z.string().uuid("Invalid tripId"),
  }),
});

const TRIP_STATUS_VALUES = [
  "scheduled",
  "assigned",
  "driver_arriving",
  "cargo_picked",
  "in_transit",
  "arrived_at_dropoff",
  "delivered",
  "cancelled",
] as const satisfies readonly TripStatus[];

/**
 * Status filter for a driver's own trip list.
 *
 * Accepts a comma-separated list and the `active` shorthand. Unknown values are
 * rejected rather than passed through: forwarding them to Prisma would widen
 * the query with an impossible enum value (returning an empty page) or, if the
 * list ever became the basis of a permission decision, silently match nothing.
 * Validation belongs here so the service can assume real enum members.
 */
export const myTripsQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().min(1).default(1),
    limit: z.coerce.number().min(1).max(100).default(20),
    status: z
      .string()
      .trim()
      .transform((value) =>
        value
          .split(",")
          .map((entry) => entry.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.union([z.literal("active"), z.enum(TRIP_STATUS_VALUES)])).min(1))
      .optional(),
  }),
});

/**
 * Origin coordinates for the trip route lookup.
 *
 * These reach the service as raw query strings and are interpolated into the
 * outbound OSRM path, so they must be bounded here: rejecting non-finite values
 * and out-of-range coordinates keeps a malformed origin from turning into an
 * unexpected upstream request. Both must be present or both absent — a partial
 * pair is meaningless and previously fell back to pickup silently.
 */
// Latitude/longitude arrive as query strings and are interpolated into the
// outbound OSRM path, so they must be bounded: rejecting non-numeric values and
// out-of-range coordinates keeps a malformed origin from producing a bogus
// upstream request. `undefined` (absent) stays distinct from `0`.
const optionalCoordinate = (min: number, max: number) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => (typeof value === "number" ? value : Number(value.trim())))
    .refine((value) => Number.isFinite(value), { message: "Must be a number" })
    .refine((value) => value >= min && value <= max, {
      message: `Must be between ${min} and ${max}`,
    })
    .optional();

export const tripRouteSchema = z.object({
  params: z.object({
    tripId: z.string().uuid("Invalid tripId"),
  }),
  query: z
    .object({
      originLat: optionalCoordinate(-90, 90),
      originLng: optionalCoordinate(-180, 180),
    })
    // A partial pair is meaningless; previously it silently fell back to pickup.
    .refine((query) => (query.originLat === undefined) === (query.originLng === undefined), {
      message: "originLat and originLng must be supplied together",
    }),
});

export const updateTripStatusSchema = z.object({
  body: z.object({
    status: z.enum(["cargo_picked", "in_transit", "arrived_at_dropoff", "delivered", "cancelled", "assigned"], {
      error: "Status must be one of: cargo_picked, in_transit, arrived_at_dropoff, delivered, cancelled, assigned",
    }),
    photoUrls: z
      .array(imageUrlSchema)
      .max(10, "Maximum 10 photos allowed")
      .optional(),
  }),
});

export const confirmPickupSchema = z.object({
  body: z.object({
    photoUrls: z.array(imageUrlSchema).min(1).max(5),
  }),
});

export const confirmDeliverySchema = z.object({
  body: z.object({
    photoUrls: z.array(imageUrlSchema).min(1).max(5),
  }),
});

// Presigned uploads bypass the in-process magic-byte check (the client PUTs
// straight to object storage), so this allowlist is the only content gate on
// that path and is kept deliberately narrow. Extensions are derived from this
// list server-side and never taken from the supplied filename.
const PRESIGNED_PHOTO_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
] as const;

export const uploadUrlSchema = z.object({
  body: z.object({
    fileName: z
      .string()
      .trim()
      .min(1, "File name is required")
      .max(255, "File name is too long"),
    contentType: z
      .string()
      .trim()
      .toLowerCase()
      .refine(
        (value): value is (typeof PRESIGNED_PHOTO_CONTENT_TYPES)[number] =>
          (PRESIGNED_PHOTO_CONTENT_TYPES as readonly string[]).includes(value),
        { message: "Content type must be a supported image type (jpeg, png, webp, gif, heic, heif)" },
      ),
  }),
});

/**
 * Dispute categories are stable machine keys, never localized display text.
 * Apps translate the key at render time; storing a translated string would make
 * the stored category unusable for filtering (an Amharic filing would not match
 * an English filing of the same category).
 */
export const DISPUTE_REASONS = ["payment", "service", "damage", "other"] as const;

export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const reportDisputeSchema = z.object({
  body: z.object({
    reason: z.enum(DISPUTE_REASONS),
    description: z
      .string()
      .trim()
      .min(5, "Description must be at least 5 characters long")
      .max(1000, "Description must be at most 1000 characters")
      .optional(),
  }),
});
