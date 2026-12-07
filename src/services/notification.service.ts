import httpStatus from "http-status";
import prisma from "../config/prisma";
import type {
  NotificationItemView,
  NotificationListQuery,
  NotificationListResponse,
  UnreadCountResponse,
} from "../types";
import CustomError from "../utils/customError";
import logger from "../config/logger";
import * as fcmService from "./fcm.service";

const NOTIFICATION_SELECT = {
  id: true,
  title: true,
  body: true,
  type: true,
  status: true,
  metadata: true,
  createdAt: true,
} as const;

type NotificationRecord = {
  id: string;
  title: string;
  body: string;
  type: string;
  status: string;
  metadata: unknown;
  createdAt: Date;
};

const VALID_TYPES = new Set([
  "job_offer",
  "status_update",
  "payment",
  "system",
  "schedule_overdue",
  "schedule_reminder",
  "schedule_matching_starting",
  "schedule_emergency_retry",
  "schedule_emergency_timeout",
  "schedule_activation_reminder",
  "schedule_driver_no_show",
  "trip_activated",
  "driver_cancelled",
]);

const normalizeType = (type: string): NotificationItemView["type"] =>
  VALID_TYPES.has(type) ? (type as NotificationItemView["type"]) : "system";

const toNotificationItemView = (
  notification: NotificationRecord,
): NotificationItemView => {
  const raw = notification.metadata;
  const metadata =
    raw !== null && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;
  return {
    id: notification.id,
    title: notification.title,
    body: notification.body,
    type: normalizeType(notification.type),
    isRead: notification.status === "read",
    shipmentId: metadata?.freightRequestId?.toString() ?? metadata?.shipmentId?.toString() ?? null,
    tripId: metadata?.tripId?.toString() ?? null,
    offerId: metadata?.offerId?.toString() ?? null,
    metadata,
    createdAt: notification.createdAt,
  };
};

export const getNotifications = async (
  userId: string,
  query: NotificationListQuery,
): Promise<NotificationListResponse> => {
  const page = Math.max(query.page ?? 1, 1);
  const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
  const skip = (page - 1) * limit;

  const where = {
    userId,
    title: { not: "PHONE_VERIFICATION_OTP" },
  };

  const [notifications, total, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      select: NOTIFICATION_SELECT,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({
      where: { userId, status: { not: "read" }, title: { not: "PHONE_VERIFICATION_OTP" } },
    }),
  ]);

  return {
    notifications: notifications.map(toNotificationItemView),
    total,
    unreadCount,
    page,
    limit,
    hasMore: skip + limit < total,
  };
};

export const getUnreadCount = async (
  userId: string,
): Promise<UnreadCountResponse> => {
  const count = await prisma.notification.count({
    where: { userId, status: { not: "read" }, title: { not: "PHONE_VERIFICATION_OTP" } },
  });
  return { count };
};

export const markAsRead = async (
  userId: string,
  notificationId: string,
): Promise<void> => {
  const result = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { status: "read" },
  });

  if (result.count === 0) {
    const notification = await prisma.notification.findUnique({
      where: { id: notificationId },
      select: { userId: true },
    });
    if (!notification) {
      throw new CustomError(httpStatus.NOT_FOUND, "Notification not found");
    }
    throw new CustomError(httpStatus.FORBIDDEN, "You cannot modify this notification");
  }
};

export const markAllAsRead = async (userId: string): Promise<void> => {
  await prisma.notification.updateMany({
    where: {
      userId,
      status: { not: "read" },
    },
    data: { status: "read" },
  });
};

export const deleteNotification = async (
  userId: string,
  notificationId: string,
): Promise<void> => {
  const result = await prisma.notification.deleteMany({
    where: { id: notificationId, userId },
  });

  if (result.count === 0) {
    const notification = await prisma.notification.findUnique({
      where: { id: notificationId },
      select: { userId: true },
    });
    if (!notification) {
      throw new CustomError(httpStatus.NOT_FOUND, "Notification not found");
    }
    throw new CustomError(httpStatus.FORBIDDEN, "You cannot delete this notification");
  }
};

export const deleteNotifications = async (
  userId: string,
  notificationIds: string[],
): Promise<{ count: number }> => {
  const uniqueIds = [...new Set(notificationIds)];
  if (uniqueIds.length === 0) return { count: 0 };

  const result = await prisma.notification.deleteMany({
    where: { id: { in: uniqueIds }, userId },
  });

  return { count: result.count };
};

export const createNotification = async (
  userId: string,
  titleKey: string,
  bodyKey: string,
  type: string = "system",
  metadata?: Record<string, unknown>,
): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { 
      role: true,
      notificationsEnabled: true,
      customerProfile: { select: { preferredLanguage: true } },
      driverProfile: { select: { preferredLanguage: true } }
    },
  });
  
  const lang = user?.role === "driver" 
      ? user?.driverProfile?.preferredLanguage || "en"
      : user?.customerProfile?.preferredLanguage || "en";

  const { translate } = await import("../utils/locales");
  
  const translatedTitle = translate(titleKey, lang, metadata as Record<string, string | number>);
  const translatedBody = translate(bodyKey, lang, metadata as Record<string, string | number>);

  await prisma.notification.create({
    data: { userId, title: translatedTitle, body: translatedBody, type, status: "sent", metadata: metadata ?? {} },
  });

  const data: Record<string, string> = {};
  if (metadata) {
    const safeFields = ["freightRequestId", "shipmentId", "tripId", "offerId", "rating", "route"];
    for (const key of safeFields) {
      const value = metadata[key];
      if (value != null && (typeof value === "string" || typeof value === "number" || typeof value === "boolean")) {
        data[key] = String(value);
      }
    }
  }

  if (user?.notificationsEnabled === false) {
    logger.info(
      { userId, title: translatedTitle },
      "FCM: Push skipped — user disabled notifications",
    );
    return;
  }

  void fcmService.sendToUser(userId, translatedTitle, translatedBody, data)
    .then((sentCount) => {
      if (sentCount === 0) {
        logger.warn({ userId, title: translatedTitle }, "FCM: No devices reached for notification");
      }
    })
    .catch((err) => {
      logger.error({ err, userId, title: translatedTitle }, "FCM: Failed to send push notification");
    });
};
