import { createClient, type RedisClientType } from "redis";
import config from "../../../config/config";
import logger from "../../../config/logger";

let client: RedisClientType | null = null;

export function getRedisClient(): RedisClientType {
  if (client) return client;

  client = createClient({ url: config.redisUrl });

  client.on("error", (err) => {
    logger.error({ err }, "Redis client error");
  });

  client.on("connect", () => {
    logger.info("Redis client connected");
  });

  client.connect().catch((err) => {
    logger.error({ err }, "Redis initial connection failed");
  });

  return client;
}
