import logger from "../../../../config/logger";
import prisma from "../../../../config/prisma";
import * as appNotificationService from "../../../../services/notification.service";
import * as fcmService from "../../../../services/fcm.service";
import { getRedisClient } from "../../queue/redis";
import { socketEmitters } from "../../sockets/matching.socket";
import type { DriverNotificationPayload, ShipmentNotificationSummary, CustomerNotificationEvent, NotificationResult } from "../../types";
import { DRIVER_OFFER_WAIT_SECONDS } from "../../config/scoring.config";
import { REDIS_KEYS } from "../../utils/constants";

const redis = getRedisClient();

function notifiedKey(shipmentId: string): string {
  return `${REDIS_KEYS.NOTIFIED_PREFIX}${shipmentId}`;
}

export class NotificationService {
  async clearNotifiedDrivers(shipmentId: string): Promise<void> {
    try {
      await redis.del(notifiedKey(shipmentId));
    } catch (error) {
      logger.error({ error, shipmentId }, "Failed to clear notified drivers");
    }
  }

  async getNotifiedDrivers(shipmentId: string): Promise<string[]> {
    try {
      const raw = await redis.sMembers(notifiedKey(shipmentId));
      return raw ?? [];
    } catch (error) {
      logger.error({ error, shipmentId }, "Failed to get notified drivers");
      return [];
    }
  }

  async markNotified(shipmentId: string, driverId: string): Promise<void> {
    try {
      await redis.sAdd(notifiedKey(shipmentId), driverId);
      await redis.expire(notifiedKey(shipmentId), DRIVER_OFFER_WAIT_SECONDS + 30);
    } catch (error) {
      logger.error({ error, shipmentId, driverId }, "Failed to mark notified");
    }
  }

  async bulkMarkNotified(shipmentId: string, driverIds: string[]): Promise<void> {
    if (driverIds.length === 0) return;
    try {
      const pipeline = redis.multi();
      for (const id of driverIds) {
        pipeline.sAdd(notifiedKey(shipmentId), id);
      }
      pipeline.expire(notifiedKey(shipmentId), DRIVER_OFFER_WAIT_SECONDS + 30);
      await pipeline.exec();
    } catch (error) {
      logger.error({ error, shipmentId, count: driverIds.length }, "Failed to bulk mark notified");
    }
  }

  async notifyDrivers(
    drivers: DriverNotificationPayload[],
    shipment: ShipmentNotificationSummary,
  ): Promise<NotificationResult[]> {
    const results: NotificationResult[] = [];

    // Respect each driver's notification opt-out (mirrors `fcmService.sendToUser`).
    // Disabled drivers are skipped entirely (no push, no SMS fallback).
    let allowedIds = new Set<string>();
    try {
      const rows = await prisma.user.findMany({
        where: { id: { in: drivers.map((d) => d.driverId) }, notificationsEnabled: true },
        select: { id: true },
      });
      allowedIds = new Set(rows.map((r: { id: string }) => r.id));
    } catch (err) {
      logger.error({ err }, "Failed to load driver notification preferences — sending to all");
      allowedIds = new Set(drivers.map((d) => d.driverId));
    }

    for (const driver of drivers) {
      if (!allowedIds.has(driver.driverId)) {
        logger.info({ driverId: driver.driverId }, "Skipping job-offer push — notifications disabled by driver");
        results.push({
          driverId: driver.driverId,
          userId: driver.userId,
          firebaseCloudMessagingDelivered: false,
          shortMessageServiceFallbackUsed: false,
          error: "notifications_disabled",
        });
        continue;
      }

      socketEmitters.offerNew(driver.userId, {
        shipmentId: shipment.shipmentId,
        type: "new_offer",
      });

      try {
        logger.info(
          {
            driverId: driver.driverId,
            shipmentId: shipment.shipmentId,
            earningsEthiopianBirr: shipment.estimatedPriceEthiopianBirr,
            distanceKilometers: Math.round(driver.distanceToPickupKilometers * 10) / 10,
            estimatedTravelTimeSeconds: driver.estimatedTravelTimeSeconds,
            cargoType: shipment.cargoType,
            score: Math.round(driver.score * 100) / 100,
            countdownSeconds: DRIVER_OFFER_WAIT_SECONDS,
          },
          "Firebase Cloud Messaging notify driver",
        );

        const delivered = await fcmService.sendToUser(
          driver.userId,
          "New Job Offer",
          `${shipment.cargoType} from ${shipment.pickupZone} to ${shipment.destinationZone}`,
          {
            shipmentId: shipment.shipmentId,
            type: "new_offer",
            distance: String(Math.round(driver.distanceToPickupKilometers)),
            price: String(shipment.estimatedPriceEthiopianBirr),
          },
          { highPriority: true },
        );

        if (delivered > 0) {
          results.push({ driverId: driver.driverId, userId: driver.userId, firebaseCloudMessagingDelivered: true, shortMessageServiceFallbackUsed: false });
        } else {
          throw new Error("FCM delivery failed");
        }
      } catch (error) {
        logger.warn({ error, driverId: driver.driverId }, "Firebase Cloud Messaging failed, sending SMS");
        try {
          await this.shortMessageServiceFallback(driver.phoneNumber, shipment);
          results.push({ driverId: driver.driverId, userId: driver.userId, firebaseCloudMessagingDelivered: false, shortMessageServiceFallbackUsed: true });
        } catch (smsError) {
          logger.error({ error: smsError, driverId: driver.driverId }, "SMS fallback also failed");
          results.push({ driverId: driver.driverId, userId: driver.userId, firebaseCloudMessagingDelivered: false, shortMessageServiceFallbackUsed: false, error: "FCM+SMS failed" });
        }
      }
    }

    return results;
  }

  async sendJobTaken(driverId: string, shipmentId: string): Promise<void> {
    logger.info({ driverId, shipmentId }, "Notifying driver: job taken by another");
  }

  async notifyCustomer(shipmentId: string, event: CustomerNotificationEvent): Promise<void> {
    logger.info({ shipmentId, eventType: event.eventType }, "Customer notification");
    
    // Collapse repeated "Searching for Drivers..." pushes into one per burst.
    // The matching engine fires one `search_expanding` per radius expansion
    // (matcher.ts), so without a throttle the customer gets ~5 notifications
    // within seconds. A 5-minute TTL key per shipment allows one notification
    // per re-match burst while still letting a later legitimate search notify.
    if (event.eventType === "search_expanding") {
      try {
        const throttled = await redis.set(
          `${REDIS_KEYS.SEARCH_EXPANDING_PREFIX}${shipmentId}`,
          "1",
          {
            NX: true,
            PX: 5 * 60 * 1000,
          },
        );
        if (!throttled) {
          logger.debug({ shipmentId }, "Search-expanding notification suppressed (throttled)");
          return;
        }
      } catch (err) {
        // Redis down/error must never block a real notification — send anyway.
        logger.warn({ err, shipmentId }, "Search-expanding throttle check failed; sending notification");
      }
    }

    try {
      const shipment = await prisma.freightRequest.findUnique({
        where: { id: shipmentId },
        select: { customerUserId: true },
      });

      if (!shipment) return;

      let title = "Update on your shipment";
      let body = event.message || "Your shipment status has changed.";

      if (event.eventType === "driver_assigned") {
        title = "Driver Assigned!";
        body = `Driver ${event.driverName} has been assigned to your shipment.`;
      } else if (event.eventType === "no_driver_found") {
        title = "No Driver Available";
        body = event.message || "No driver is currently available. Please try again later.";
      } else if (event.eventType === "search_expanding") {
        title = "Searching for Drivers...";
        body = event.message || "We are expanding the search area to find a driver.";
      }

      await appNotificationService.createNotification(
        shipment.customerUserId,
        title,
        body,
        "trip_update",
        { shipmentId, eventType: event.eventType }
      );
    } catch (err) {
      logger.error({ err, shipmentId }, "Failed to send customer notification from matching engine");
    }
  }

  async shortMessageServiceFallback(phoneNumber: string, shipment: ShipmentNotificationSummary): Promise<void> {
    const message = `🚛 Job available! ${shipment.cargoType} from ${shipment.pickupZone} to ${shipment.destinationZone}. ${shipment.estimatedPriceEthiopianBirr} ETB. Respond in app.`;
    logger.info({ phoneNumber, message }, "SMS fallback sent");
  }

  async broadcastDriversOnlineUpdate(count: number): Promise<void> {
    logger.info({ onlineDrivers: count }, "Online driver count updated");
  }
}

export const notificationService = new NotificationService();
