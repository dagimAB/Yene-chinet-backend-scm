import httpStatus from "http-status";
import type { Request, Response } from "express";
import * as notificationService from "../services/notification.service";
import * as fcmTokenService from "../services/fcm-token.service";
import asyncHandler from "../utils/asyncHandler";
import { buildSuccessResponse, buildErrorResponse } from "../utils/http.helper";

interface AuthenticatedRequest extends Request {
  user: Express.AuthenticatedUser;
}

export const getNotifications = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const page = Math.max(parseInt(req.query.page as string, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit as string, 10) || 20, 1), 100);
    const result = await notificationService.getNotifications(
      authReq.user.id,
      { page, limit },
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Notifications fetched successfully"),
      );
  },
);

export const getUnreadCount = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const result = await notificationService.getUnreadCount(
      authReq.user.id,
    );

    return res
      .status(httpStatus.OK)
      .json(
        buildSuccessResponse(result, "Unread count fetched successfully"),
      );
  },
);

export const markAsRead = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const notificationId = req.params.notificationId as string | undefined;
    if (!notificationId) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ success: false, message: "notificationId is required" });
    }
    await notificationService.markAsRead(
      authReq.user.id,
      notificationId,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, "Notification marked as read"));
  },
);

export const markAllAsRead = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    await notificationService.markAllAsRead(authReq.user.id);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, "All notifications marked as read"));
  },
);

export const deleteNotification = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const notificationId = req.params.notificationId as string | undefined;
    if (!notificationId) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json({ success: false, message: "notificationId is required" });
    }
    await notificationService.deleteNotification(
      authReq.user.id,
      notificationId,
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, "Notification deleted successfully"));
  },
);

export const deleteNotifications = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const ids = (req.body?.ids ?? []) as string[];
    const result = await notificationService.deleteNotifications(authReq.user.id, ids);

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, `${result.count} notification(s) deleted successfully`));
  },
);

export const registerFcmToken = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const { token, deviceType } = req.body as {
      token: string;
      deviceType?: string;
    };

    if (!token || token.length < 20) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json(buildErrorResponse("Invalid FCM token"));
    }

    await fcmTokenService.registerToken(
      authReq.user.id,
      token,
      deviceType ?? "unknown",
    );

    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, "FCM token registered"));
  },
);

export const unregisterFcmToken = asyncHandler(
  async (req: Request, res: Response) => {
    const authReq = req as AuthenticatedRequest;
    const { token } = req.body as { token: string };

    if (!token || token.length < 20) {
      return res
        .status(httpStatus.BAD_REQUEST)
        .json(buildErrorResponse("Invalid FCM token"));
    }

    await fcmTokenService.removeToken(token, authReq.user.id);
    return res
      .status(httpStatus.OK)
      .json(buildSuccessResponse(null, "FCM token removed"));
  },
);
