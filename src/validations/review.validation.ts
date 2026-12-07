import { z } from "zod";

export const createReviewSchema = z.object({
  body: z.object({
    tripId: z.string().uuid("Invalid tripId"),
    rating: z
      .number({ error: "Rating must be a number" })
      .int("Rating must be an integer")
      .min(1, "Rating must be at least 1")
      .max(5, "Rating must be at most 5"),
    reviewText: z
      .string()
      .trim()
      .max(500, "Review text is too long")
      .optional()
      .nullable(),
  }),
});

export const userIdParamsSchema = z.object({
  params: z.object({
    userId: z.string().uuid("Invalid userId"),
  }),
});

export const tripIdParamsSchema = z.object({
  params: z.object({
    tripId: z.string().uuid("Invalid tripId"),
  }),
});
