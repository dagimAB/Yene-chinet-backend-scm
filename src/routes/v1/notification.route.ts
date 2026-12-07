import { Router } from "express";
import {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  deleteNotification,
  deleteNotifications,
  registerFcmToken,
  unregisterFcmToken,
} from "../../controllers/notification.controller";
import { authenticate } from "../../middlewares/auth";
import { validate } from "../../middlewares/validation";
import {
  notificationIdParamsSchema,
  listNotificationsSchema,
  registerFcmTokenSchema,
  unregisterFcmTokenSchema,
  deleteNotificationsSchema,
} from "../../validations/notification.validation";

const router = Router();

router.get(
  "/",
  authenticate,
  validate(listNotificationsSchema),
  getNotifications,
);

router.get(
  "/unread-count",
  authenticate,
  getUnreadCount,
);

router.patch(
  "/:notificationId/read",
  authenticate,
  validate(notificationIdParamsSchema),
  markAsRead,
);

router.post(
  "/mark-all-read",
  authenticate,
  markAllAsRead,
);

router.post(
  "/delete",
  authenticate,
  validate(deleteNotificationsSchema),
  deleteNotifications,
);

router.delete(
  "/:notificationId",
  authenticate,
  validate(notificationIdParamsSchema),
  deleteNotification,
);

router.post(
  "/fcm-token",
  authenticate,
  validate(registerFcmTokenSchema),
  registerFcmToken,
);

router.post(
  "/fcm-token/unregister",
  authenticate,
  validate(unregisterFcmTokenSchema),
  unregisterFcmToken,
);

export default router;
