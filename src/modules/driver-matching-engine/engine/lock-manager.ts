import { randomUUID } from "crypto";
import { getRedisClient } from "../queue/redis";
import logger from "../../../config/logger";
import { REDIS_LOCK_TIME_TO_LIVE_MILLISECONDS } from "../config/scoring.config";
import { REDIS_KEYS } from "../utils/constants";

const inMemoryLocks = new Map<string, { token: string; expiresAt: number }>();

export class LockManager {
  async acquireLock(
    resource: string,
    timeToLiveMilliseconds: number = REDIS_LOCK_TIME_TO_LIVE_MILLISECONDS,
    retryCount: number = 3,
    retryDelayMilliseconds: number = 200,
  ): Promise<{ token: string; acquired: boolean }> {
    const redis = getRedisClient();
    const lockKey = `${REDIS_KEYS.LOCK_PREFIX}${resource}`;
    const token = randomUUID();

    for (let attempt = 0; attempt < retryCount; attempt++) {
      try {
        const result = await redis.set(lockKey, token, {
          NX: true,
          PX: timeToLiveMilliseconds,
        });
        if (result === "OK") {
          return { token, acquired: true };
        }
        if (attempt < retryCount - 1) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMilliseconds * Math.pow(2, attempt)));
        }
      } catch (error) {
        // Fallback to in-memory locking when Redis is down or in local dev
        logger.warn({ error: (error as any)?.message, resource }, "Redis lock unavailable, using memory lock fallback");
        const now = Date.now();
        const existing = inMemoryLocks.get(lockKey);
        if (!existing || existing.expiresAt <= now) {
          inMemoryLocks.set(lockKey, { token, expiresAt: now + timeToLiveMilliseconds });
          return { token, acquired: true };
        }
        if (attempt < retryCount - 1) {
          await new Promise((resolve) => setTimeout(resolve, retryDelayMilliseconds));
        }
      }
    }

    return { token: "", acquired: false };
  }

  async releaseLock(resource: string, token: string): Promise<boolean> {
    const lockKey = `${REDIS_KEYS.LOCK_PREFIX}${resource}`;
    const mem = inMemoryLocks.get(lockKey);
    if (mem && mem.token === token) {
      inMemoryLocks.delete(lockKey);
    }

    const redis = getRedisClient();
    try {
      const script = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("DEL", KEYS[1])
        else
          return 0
        end
      `;
      const result = await redis.eval(script, {
        keys: [lockKey],
        arguments: [token],
      });
      return result === 1;
    } catch (error) {
      return true;
    }
  }

  async acquireShipmentLock(
    shipmentId: string,
  ): Promise<{ token: string; acquired: boolean }> {
    return this.acquireLock(`shipment:${shipmentId}`, REDIS_LOCK_TIME_TO_LIVE_MILLISECONDS);
  }

  async acquireDriverLock(
    driverId: string,
  ): Promise<{ token: string; acquired: boolean }> {
    return this.acquireLock(`driver:${driverId}`, REDIS_LOCK_TIME_TO_LIVE_MILLISECONDS);
  }

  async isLocked(resource: string): Promise<boolean> {
    const redis = getRedisClient();
    const exists = await redis.exists(`${REDIS_KEYS.LOCK_PREFIX}${resource}`);
    return exists === 1;
  }

  async extendLock(resource: string, token: string, timeToLiveMilliseconds: number): Promise<boolean> {
    const redis = getRedisClient();
    const lockKey = `${REDIS_KEYS.LOCK_PREFIX}${resource}`;
    try {
      const script = `
        if redis.call("GET", KEYS[1]) == ARGV[1] then
          return redis.call("PEXPIRE", KEYS[1], ARGV[2])
        else
          return 0
        end
      `;
      const result = await redis.eval(script, {
        keys: [lockKey],
        arguments: [token, String(timeToLiveMilliseconds)],
      });
      return result === 1;
    } catch (error) {
      logger.error({ error, resource }, "Lock extend error");
      return false;
    }
  }
}

export const lockManager = new LockManager();
