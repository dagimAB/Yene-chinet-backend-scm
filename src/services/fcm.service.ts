import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getMessaging, FirebaseMessagingError, type AndroidConfig } from "firebase-admin/messaging";
import path from "path";
import fs from "fs/promises";
import config from "../config/config";
import logger from "../config/logger";
import prisma from "../config/prisma";
import * as fcmTokenService from "./fcm-token.service";

let initPromise: Promise<boolean> | null = null;

const HIGH_IMPORTANCE_CHANNEL_ID = "high_importance_channel";

export interface FcmSendOptions {
  highPriority?: boolean;
}

export const ensureInit = async (): Promise<boolean> => {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const serviceAccountJson = config.firebase.serviceAccountJson;
    const serviceAccountPath = config.firebase.serviceAccountPath;

    try {
      let serviceAccount: Record<string, unknown>;
      if (serviceAccountJson) {
        serviceAccount = JSON.parse(serviceAccountJson);
      } else if (serviceAccountPath) {
        const resolvedPath = path.resolve(process.cwd(), serviceAccountPath);
        const raw = await fs.readFile(resolvedPath, "utf-8");
        serviceAccount = JSON.parse(raw);
      } else {
        logger.warn(
          "FCM: neither FIREBASE_SERVICE_ACCOUNT_JSON nor FIREBASE_SERVICE_ACCOUNT_PATH set — push notifications disabled",
        );
        return false;
      }

      if (getApps().length === 0) {
        initializeApp({ credential: cert(serviceAccount) });
      }
      logger.info("Firebase Admin SDK initialized successfully");
      return true;
    } catch (err) {
      logger.error({ err }, "FCM: Failed to initialize Firebase Admin SDK");
      return false;
    }
  })();

  return initPromise;
};

const maskToken = (token: string): string => {
  if (token.length <= 8) return "***";
  return `${token.slice(0, 4)}...${token.slice(-4)}`;
};

export const sendToDevice = async (
  token: string,
  title: string,
  body: string,
  data?: Record<string, string>,
  options?: FcmSendOptions,
): Promise<boolean> => {
  if (!(await ensureInit())) return false;

  const android: AndroidConfig | undefined = options?.highPriority
    ? {
        priority: "high",
        notification: {
          channelId: HIGH_IMPORTANCE_CHANNEL_ID,
          sound: "default",
          defaultSound: true,
          defaultVibrateTimings: true,
          priority: "max",
          visibility: "public",
        },
      }
    : undefined;

  try {
    await getMessaging().send({
      token,
      notification: { title, body },
      data: data ?? {},
      ...(android ? { android } : {}),
    });
    return true;
  } catch (error: unknown) {
    const fcmError = error as FirebaseMessagingError;
    if (fcmError.code === "messaging/registration-token-not-registered") {
      try {
        await fcmTokenService.removeToken(token);
      } catch (cleanupErr) {
        logger.error(
          { err: cleanupErr, token: maskToken(token) },
          "FCM: Failed to cleanup unregistered token",
        );
      }
    } else {
      logger.error(
        { err: error, token: maskToken(token) },
        "FCM: Failed to send to device",
      );
    }
    return false;
  }
};

export const sendToUser = async (
  userId: string,
  title: string,
  body: string,
  data?: Record<string, string>,
  options?: FcmSendOptions,
): Promise<number> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { notificationsEnabled: true },
  });

  // Respect the user's notification opt-out. In-app notifications are still
  // created; only the push delivery is skipped.
  if (user && user.notificationsEnabled === false) {
    logger.warn({ userId, title }, "FCM: Skipping push — notifications disabled by user");
    return 0;
  }

  const tokens = await fcmTokenService.getTokensByUser(userId);
  if (tokens.length === 0) {
    logger.warn({ userId, title }, "FCM: No tokens found for user");
    return 0;
  }

  const results = await Promise.allSettled(
    tokens.map((token) => sendToDevice(token, title, body, data, options)),
  );
  const sentCount = results.filter((r) => r.status === "fulfilled" && r.value).length;
  if (sentCount < tokens.length) {
    logger.warn(
      { userId, title, sentCount, totalTokens: tokens.length },
      "FCM: Some devices not reached",
    );
  }
  return sentCount;
};
