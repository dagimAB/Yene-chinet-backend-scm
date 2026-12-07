import { getRedisClient } from "../../queue/redis";
import logger from "../../../../config/logger";
import { DRIVER_COOLDOWN_MINUTES, MAXIMUM_HOURLY_JOBS, DAILY_REJECTION_LIMIT } from "../../config/scoring.config";
import { REDIS_KEYS } from "../../utils/constants";

const redis = getRedisClient();

export class DriverFairnessService {
  async isInCooldown(driverUserId: string): Promise<boolean> {
    try {
      const exists = await redis.exists(`${REDIS_KEYS.DRIVER_COOLDOWN}${driverUserId}`);
      return exists === 1;
    } catch {
      return false;
    }
  }

  async setCooldown(driverUserId: string): Promise<void> {
    await redis.set(`${REDIS_KEYS.DRIVER_COOLDOWN}${driverUserId}`, "1", {
      EX: DRIVER_COOLDOWN_MINUTES * 60,
    });
  }

  async getHourlyJobCount(driverUserId: string): Promise<number> {
    try {
      const key = `${REDIS_KEYS.HOURLY_JOBS}${driverUserId}`;
      const count = await redis.get(key);
      return count ? parseInt(count, 10) : 0;
    } catch {
      return 0;
    }
  }

  async incrementHourlyJobs(driverUserId: string): Promise<number> {
    const key = `${REDIS_KEYS.HOURLY_JOBS}${driverUserId}`;
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 3600);
    }
    return count;
  }

  async isRateLimited(driverUserId: string): Promise<boolean> {
    const hourly = await this.getHourlyJobCount(driverUserId);
    return hourly >= MAXIMUM_HOURLY_JOBS;
  }

  async recordAccepted(driverUserId: string): Promise<void> {
    const count = await this.incrementHourlyJobs(driverUserId);
    await this.setCooldown(driverUserId);
    logger.info({ driverUserId, hourlyJobs: count }, "Driver accepted — fairness counters updated");

    if (count >= MAXIMUM_HOURLY_JOBS) {
      logger.warn({ driverUserId, count }, "Driver reached hourly job limit");
    }
  }

  async recordRejection(driverUserId: string): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    const rejectKey = `rejections:${today}:${driverUserId}`;
    const count = await redis.incr(rejectKey);
    if (count === 1) {
      await redis.expire(rejectKey, 86400);
    }

    if (count > DAILY_REJECTION_LIMIT) {
      logger.warn({ driverUserId, rejectionCount: count }, "High rejection rate flagged");
    }
  }

  async recordTimeout(driverUserId: string): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    const timeoutKey = `timeouts:${today}:${driverUserId}`;
    const count = await redis.incr(timeoutKey);
    if (count === 1) {
      await redis.expire(timeoutKey, 86400);
    }

    if (count > 3) {
      logger.warn({ driverUserId, timeoutCount: count }, "High timeout rate flagged");
    }
  }

  async getRejectionCountToday(driverUserId: string): Promise<number> {
    const today = new Date().toISOString().slice(0, 10);
    const count = await redis.get(`rejections:${today}:${driverUserId}`);
    return count ? parseInt(count, 10) : 0;
  }

  async getOnlineDriverCount(): Promise<number> {
    try {
      const count = await redis.sCard(REDIS_KEYS.DRIVER_ONLINE);
      return count ?? 0;
    } catch {
      return 0;
    }
  }
}

export const driverFairnessService = new DriverFairnessService();
