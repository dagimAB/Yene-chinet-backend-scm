import { getRedisClient } from "../../queue/redis";
import { assertFiniteGeographicCoordinate } from "../../utils/geo";
import { LOCATION_STALE_THRESHOLD_MILLISECONDS, REDIS_LOCATION_TIME_TO_LIVE_SECONDS } from "../../config/scoring.config";
import type { DriverLocationSnapshot } from "../../types/geo.types";
import logger from "../../../../config/logger";
import prisma from "../../../../config/prisma";

const redis = getRedisClient();

function locationKey(driverUserId: string): string {
  return `location:driver:${driverUserId}`;
}

const GEO_INDEX_KEY = "drivers:geo";

const ONLINE_DRIVERS_KEY = "driver:online";

const PRESENCE_KEY = "driver:presence";

/** Great-circle distance (km) between two WGS84 coordinates. */
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export class GeolocationService {
  async setLatestLocation(driverUserId: string, snapshot: DriverLocationSnapshot): Promise<void> {
    assertFiniteGeographicCoordinate(snapshot);
    const payload = {
      lat: snapshot.latitude,
      lng: snapshot.longitude,
      ts: snapshot.timestamp,
      heading: snapshot.headingDegrees,
      speed: snapshot.speedMetersPerSecond,
      accuracy: snapshot.accuracyMeters,
      source: snapshot.source ?? "app_device",
    };

    await Promise.all([
      redis.set(locationKey(driverUserId), JSON.stringify(payload), { EX: REDIS_LOCATION_TIME_TO_LIVE_SECONDS }),
      redis.geoAdd(GEO_INDEX_KEY, { longitude: snapshot.longitude, latitude: snapshot.latitude, member: driverUserId }),
    ]);
  }

  async getLatestLocation(driverUserId: string): Promise<DriverLocationSnapshot | null> {
    const value = await redis.get(locationKey(driverUserId));
    if (!value) return null;
    const parsed = JSON.parse(value) as any;
    return {
      latitude: parsed.lat,
      longitude: parsed.lng,
      timestamp: parsed.ts,
      headingDegrees: parsed.heading,
      speedMetersPerSecond: parsed.speed,
      accuracyMeters: parsed.accuracy,
      source: parsed.source,
    };
  }

  async getFreshLocation(driverUserId: string): Promise<{ latitude: number; longitude: number } | null> {
    const snapshot = await this.getLatestLocation(driverUserId);
    if (!snapshot) return null;
    if (Date.now() - snapshot.timestamp > LOCATION_STALE_THRESHOLD_MILLISECONDS) return null;
    return { latitude: snapshot.latitude, longitude: snapshot.longitude };
  }

  async isLocationFresh(driverUserId: string): Promise<boolean> {
    const location = await this.getFreshLocation(driverUserId);
    return location !== null;
  }

  async getDriversInRadius(
    latitude: number,
    longitude: number,
    radiusKilometers: number,
    limit: number = 200,
  ): Promise<{ member: string; distance: number; coordinates: { longitude: number; latitude: number } }[]> {
    try {
      const [results, onlineMembers] = await Promise.all([
        redis.geoRadiusWith(
          GEO_INDEX_KEY,
          { longitude, latitude },
          radiusKilometers,
          "km",
          ["WITHDIST", "WITHCOORD"] as any,
          { SORT: "ASC", COUNT: Math.max(limit * 5, 50) },
        ),
        redis.sMembers(ONLINE_DRIVERS_KEY),
      ]);
      const onlineSet = new Set(onlineMembers);

      const filtered: { member: string; distance: number; coordinates: { longitude: number; latitude: number } }[] = [];
      for (const result of results as any[]) {
        const member = String(result.member ?? result);
        // Only genuinely online drivers should count as "nearby". GEO members
        // have no TTL and linger after drivers go offline, so intersect with
        // the `driver:online` set to keep counts consistent with home.
        if (!onlineSet.has(member)) continue;

        const coordinates = {
          longitude: Number(result.coordinates?.longitude ?? result.longitude ?? 0),
          latitude: Number(result.coordinates?.latitude ?? result.latitude ?? 0),
        };
        const rawDistance = Number(result.distance ?? 0);
        // The redis client can return plain member strings, in which case the
        // distance is lost; recompute from coordinates instead of reporting 0.
        const distance =
          rawDistance > 0
            ? rawDistance
            : haversineKm(latitude, longitude, coordinates.latitude, coordinates.longitude);

        filtered.push({ member, distance, coordinates });
      }

      return filtered.slice(0, limit);
    } catch (error) {
      logger.error({ error, latitude, longitude, radiusKilometers }, "Redis GEO search failed");
      return [];
    }
  }

  async removeDriverFromGeoIndex(driverUserId: string): Promise<void> {
    try {
      await redis.zRem(GEO_INDEX_KEY, driverUserId);
    } catch (error) {
      logger.error({ error, driverUserId }, "Failed to remove driver from GEO index");
    }
  }

  async setDriverOnline(driverUserId: string): Promise<void> {
    const pipeline = redis.multi();
    pipeline.sAdd(ONLINE_DRIVERS_KEY, driverUserId);
    pipeline.zAdd(PRESENCE_KEY, { score: Date.now(), value: driverUserId });
    await pipeline.exec();
    await this.seedGeoIndexFromLastLocation(driverUserId);
    try {
      await prisma.driverProfile.updateMany({
        where: { userId: driverUserId },
        data: { onlineStatus: true },
      });
    } catch (error) {
      logger.error({ error, driverUserId }, "Failed to update driverProfile onlineStatus to true");
    }
  }

  /**
   * Re-populates the GEO index from the driver's last-known location so that a
   * driver who comes online while stationary (and therefore isn't producing
   * fresh position-stream events) still appears in nearby-driver searches.
   * Silently no-ops when there is no fresh location on record.
   */
  async seedGeoIndexFromLastLocation(driverUserId: string): Promise<void> {
    try {
      const location = await this.getLatestLocation(driverUserId);
      if (!location) return;
      if (Date.now() - location.timestamp > LOCATION_STALE_THRESHOLD_MILLISECONDS) return;
      assertFiniteGeographicCoordinate(location);
      await redis.geoAdd(GEO_INDEX_KEY, {
        longitude: location.longitude,
        latitude: location.latitude,
        member: driverUserId,
      });
    } catch (error) {
      logger.debug({ error, driverUserId }, "Failed to seed GEO index from last location");
    }
  }

  async setDriverOffline(driverUserId: string): Promise<void> {
    const pipeline = redis.multi();
    pipeline.sRem(ONLINE_DRIVERS_KEY, driverUserId);
    pipeline.zRem(PRESENCE_KEY, driverUserId);
    await pipeline.exec();
    await this.removeDriverFromGeoIndex(driverUserId);
    try {
      await prisma.driverProfile.updateMany({
        where: { userId: driverUserId },
        data: { onlineStatus: false },
      });
    } catch (error) {
      logger.error({ error, driverUserId }, "Failed to update driverProfile onlineStatus to false");
    }
  }

  async touchPresence(driverUserId: string): Promise<void> {
    await redis.zAdd(PRESENCE_KEY, { score: Date.now(), value: driverUserId }, { XX: true });
  }

  async sweepStalePresence(
    staleThresholdMilliseconds: number = LOCATION_STALE_THRESHOLD_MILLISECONDS,
  ): Promise<string[]> {
    try {
      const cutoff = Date.now() - staleThresholdMilliseconds;
      const [onlineMembers, presenceMembers, stale] = await Promise.all([
        redis.sMembers(ONLINE_DRIVERS_KEY),
        redis.zRange(PRESENCE_KEY, 0, -1),
        redis.zRangeByScore(PRESENCE_KEY, "-inf", cutoff),
      ]);
      const presenceSet = new Set(presenceMembers);

      const staleRemovals = stale.map(async (driverUserId) => {
        try {
          await this.setDriverOffline(driverUserId);
        } catch (error) {
          logger.error({ error, driverUserId }, "Failed to sweep stale driver presence");
        }
      });

      const ghosts = onlineMembers.filter((driverUserId) => !presenceSet.has(driverUserId));
      const ghostRemovals = ghosts.map(async (driverUserId) => {
        try {
          await this.setDriverOffline(driverUserId);
        } catch (error) {
          logger.error({ error, driverUserId }, "Failed to reconcile ghost online member");
        }
      });

      await Promise.all([...staleRemovals, ...ghostRemovals]);

      if (stale.length > 0 || ghosts.length > 0) {
        logger.info(
          { staleDriverUserIds: stale, ghostDriverUserIds: ghosts, count: stale.length + ghosts.length },
          "Swept stale/ghost driver presence",
        );
      }
      return stale;
    } catch (error) {
      logger.error({ error }, "Driver presence sweep failed");
      return [];
    }
  }

  async isDriverOnline(driverUserId: string): Promise<boolean> {
    try {
      const result = await redis.sIsMember(ONLINE_DRIVERS_KEY, driverUserId);
      return result === 1;
    } catch {
      return false;
    }
  }

  async getOnlineDriverCount(): Promise<number> {
    try {
      return await redis.sCard(ONLINE_DRIVERS_KEY);
    } catch {
      return 0;
    }
  }

  async getOnlineDriverUserIds(): Promise<Set<string>> {
    try {
      const members = await redis.sMembers(ONLINE_DRIVERS_KEY);
      return new Set(members);
    } catch {
      return new Set();
    }
  }

  /**
   * Current positions of every online driver, read in a single round trip.
   * Used to seed the admin live-telematics map on page load so it does not sit
   * empty until the next `gps:update` tick. Entries without a stored position or
   * whose position has aged past the staleness threshold are dropped rather than
   * plotted at a stale coordinate.
   */
  async getFleetSnapshot(): Promise<
    { driverUserId: string; latitude: number; longitude: number; timestamp: number }[]
  > {
    try {
      const onlineMembers = await redis.sMembers(ONLINE_DRIVERS_KEY);
      if (onlineMembers.length === 0) return [];

      const values = await redis.mGet(onlineMembers.map((driverUserId) => locationKey(driverUserId)));

      const snapshot: { driverUserId: string; latitude: number; longitude: number; timestamp: number }[] = [];
      for (const [index, driverUserId] of onlineMembers.entries()) {
        const value = values[index];
        if (!value) continue;

        const parsed = JSON.parse(value) as { lat?: unknown; lng?: unknown; ts?: unknown };
        const latitude = Number(parsed.lat);
        const longitude = Number(parsed.lng);
        const timestamp = Number(parsed.ts);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(timestamp)) continue;
        if (Date.now() - timestamp > LOCATION_STALE_THRESHOLD_MILLISECONDS) continue;

        snapshot.push({ driverUserId, latitude, longitude, timestamp });
      }
      return snapshot;
    } catch (error) {
      logger.error({ error }, "Redis live fleet snapshot failed");
      return [];
    }
  }

  async bulkSetLatestLocation(snapshots: { driverUserId: string; snapshot: DriverLocationSnapshot }[]): Promise<void> {
    const pipeline = redis.multi();
    for (const { driverUserId, snapshot } of snapshots) {
      assertFiniteGeographicCoordinate(snapshot);
      const payload = {
        lat: snapshot.latitude,
        lng: snapshot.longitude,
        ts: snapshot.timestamp,
        heading: snapshot.headingDegrees,
        speed: snapshot.speedMetersPerSecond,
        accuracy: snapshot.accuracyMeters,
        source: snapshot.source ?? "app_device",
      };
      pipeline.set(locationKey(driverUserId), JSON.stringify(payload), { EX: REDIS_LOCATION_TIME_TO_LIVE_SECONDS });
      pipeline.geoAdd(GEO_INDEX_KEY, { longitude: snapshot.longitude, latitude: snapshot.latitude, member: driverUserId });
    }
    await pipeline.exec();
  }
}

export const geolocationService = new GeolocationService();
