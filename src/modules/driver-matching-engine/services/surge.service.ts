import prisma from "../../../config/prisma";
import { getRedisClient } from "../queue/redis";
import { geolocationService } from "./geo";
import logger from "../../../config/logger";

const redis = getRedisClient();
const SURGE_KEY = "surge:global";

export class SurgeService {
  async detectAndMarkSurgeZones(): Promise<void> {
    try {
      const pending = await prisma.freightRequest.count({ where: { status: "pending" } });
      const onlineDrivers = await geolocationService.getOnlineDriverCount();

      const isSurge = pending > 20 && onlineDrivers < 5;
      if (isSurge) {
        await redis.set(SURGE_KEY, "1", { EX: 60 * 30 }); // mark surge for 30 minutes
        logger.info({ pending, onlineDrivers }, "Surge detected — global flag set");
      } else {
        await redis.del(SURGE_KEY);
      }
    } catch (err) {
      logger.error({ err }, "Failed to detect surge zones");
    }
  }

  async isGlobalSurge(): Promise<boolean> {
    try {
      const v = await redis.get(SURGE_KEY);
      return v === "1";
    } catch (err) {
      return false;
    }
  }
}

export const surgeService = new SurgeService();
