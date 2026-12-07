import axios from "axios";
import config from "../../../../config/config";
import { getRedisClient } from "../../queue/redis";
import { assertFiniteGeographicCoordinate, serializeGeographicCoordinate, calculateDistanceKilometers } from "../../utils/geo";
import type { TravelTimeEstimate } from "../../types/geo.types";
import type { GeographicCoordinate } from "../../utils/geo";
import logger from "../../../../config/logger";

const redis = getRedisClient();

function cacheKey(parts: string[]): string {
  return `travelTime:${parts.join(":")}`;
}

async function getOrSetJson<T>(key: string, timeToLiveSeconds: number, factory: () => Promise<T>): Promise<T> {
  const cached = await redis.get(key);
  if (cached) {
    return JSON.parse(cached) as T;
  }
  const value = await factory();
  await redis.set(key, JSON.stringify(value), { EX: timeToLiveSeconds });
  return value;
}

export class TravelTimeService {
  private readonly osrmBaseUrl = config.osrm.baseUrl;

  private haversineFallback(origin: GeographicCoordinate, destination: GeographicCoordinate): TravelTimeEstimate {
    const distanceKm = calculateDistanceKilometers(origin.latitude, origin.longitude, destination.latitude, destination.longitude);
    return {
      durationSeconds: Math.round(distanceKm * 120),
      distanceMeters: Math.round(distanceKm * 1000),
      fromCache: false,
      source: "haversine_approximation",
    };
  }

  async getTravelTime(origin: GeographicCoordinate, destination: GeographicCoordinate): Promise<TravelTimeEstimate> {
    assertFiniteGeographicCoordinate(origin);
    assertFiniteGeographicCoordinate(destination);

    const key = cacheKey(["route", serializeGeographicCoordinate(origin), serializeGeographicCoordinate(destination)]);

    try {
      return await getOrSetJson(key, 60, async () => {
        if (this.osrmBaseUrl) {
          try {
            const { data } = await axios.get(
              `${this.osrmBaseUrl}/route/v1/driving/${origin.longitude},${origin.latitude};${destination.longitude},${destination.latitude}`,
              {
                params: { overview: "false" },
                headers: { "User-Agent": "YeneChinet/1.0" },
                timeout: 5000,
              },
            );

            const route = (data as any)?.routes?.[0];
            const distance = Number(route?.distance) || 0;
            const duration = Number(route?.duration) || 0;

            if (distance > 0 && duration > 0) {
              return { durationSeconds: Math.round(duration), distanceMeters: Math.round(distance), fromCache: false, source: "osrm_route_api" };
            }
          } catch {
            // fall through to haversine approximation
          }
        }

        return this.haversineFallback(origin, destination);
      });
    } catch (error) {
      logger.error({ error, origin, destination }, "Travel time calculation failed");
      return this.haversineFallback(origin, destination);
    }
  }

  async getTravelTimeSeconds(origin: GeographicCoordinate, destination: GeographicCoordinate): Promise<number> {
    const result = await this.getTravelTime(origin, destination);
    return result.durationSeconds;
  }

  async bulkGetTravelTime(
    origins: GeographicCoordinate[],
    destination: GeographicCoordinate,
  ): Promise<Map<string, TravelTimeEstimate>> {
    const results = new Map<string, TravelTimeEstimate>();
    const batchSize = 10;
    for (let batchIndex = 0; batchIndex < origins.length; batchIndex += batchSize) {
      const batch = origins.slice(batchIndex, batchIndex + batchSize);
      const batchResults = await Promise.allSettled(
        batch.map((origin) => this.getTravelTime(origin, destination)),
      );
      batch.forEach((origin, originIndex) => {
        const key = serializeGeographicCoordinate(origin);
        const result = batchResults[originIndex];
        if (result.status === "fulfilled") {
          results.set(key, result.value);
        } else {
          results.set(key, this.haversineFallback(origin, destination));
        }
      });
    }
    return results;
  }
}

export const travelTimeService = new TravelTimeService();
