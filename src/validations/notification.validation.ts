import { z } from "zod";

export const deleteNotificationsSchema = z.object({
  body: z
    .object({
      ids: z
        .array(z.string().uuid("Invalid notificationId"))
        .min(1, "At least one notificationId is required")
        .max(100, "Cannot delete more than 100 notifications at once"),
    })
    .strict(),
});

export const notificationIdParamsSchema = z.object({
  params: z.object({
    notificationId: z.string().uuid("Invalid notificationId"),
  }),
});

export const listNotificationsSchema = z.object({
  query: z.object({
    page: z
      .string()
      .optional()
      .transform((val) => (val ? parseInt(val, 10) : undefined))
      .pipe(z.number().int().positive("page must be a positive integer").optional()),
    limit: z
      .string()
      .optional()
      .transform((val) => (val ? parseInt(val, 10) : undefined))
      .pipe(z.number().int().min(1).max(100).optional()),
  }),
});

const fcmTokenPattern = /^[a-zA-Z0-9:_\-~.@=+]+$/;

export const registerFcmTokenSchema = z.object({
  body: z.object({
    token: z
      .string()
      .min(100, "FCM token is too short")
      .max(500, "FCM token is too long")
      .regex(fcmTokenPattern, "Invalid FCM token format"),
    deviceType: z.enum(["mobile", "tablet", "web", "unknown"]).optional().default("unknown"),
  }),
});

export const unregisterFcmTokenSchema = z.object({
  body: z.object({
    token: z
      .string()
      .min(100, "FCM token is too short")
      .max(500, "FCM token is too long")
      .regex(fcmTokenPattern, "Invalid FCM token format"),
  }),
});
