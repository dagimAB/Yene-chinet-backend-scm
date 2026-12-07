import type { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import config from "../../../config/config";
import logger from "../../../config/logger";
import prisma from "../../../config/prisma";
import { verifyToken } from "../../../services/token.service";
import { tokenTypes } from "../../../config/token";
import { ACTIVE_TRIP_STATUSES } from "../../../types/trip.types";
import { MATCHING_EVENTS } from "../utils/constants";
import { geolocationService } from "../services/geo";
import { getRedisClient } from "../queue/redis";

declare module "socket.io" {
  interface Socket {
    userId: string;
    userRole: string;
  }
}

let io: SocketIOServer | null = null;

let presenceSweepInterval: NodeJS.Timeout | null = null;

export function initSocket(httpServer: HttpServer): SocketIOServer {
  if (io) return io;

  io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.cors.origin,
      methods: config.cors.methods,
      credentials: config.cors.credentials,
    },
    pingInterval: 25000,
    pingTimeout: 10000,
    adapter: createAdapter(getRedisClient(), getRedisClient().duplicate()),
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token || typeof token !== "string") {
        return next(new Error("Authentication required"));
      }

      const tokenRecord = await verifyToken(token, tokenTypes.ACCESS);
      const user = await prisma.user.findUnique({
        where: { id: tokenRecord.userId },
        select: { role: true },
      });
      if (!user) {
        return next(new Error("User not found"));
      }
      socket.userId = tokenRecord.userId;
      socket.userRole = user.role;
      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    if (socket.userRole === "driver") {
      void (async () => {
        try {
          const profile = await prisma.driverProfile.findUnique({
            where: { userId: socket.userId },
            select: { onlineStatus: true },
          });
          if (profile?.onlineStatus) {
            await geolocationService.setDriverOnline(socket.userId);
          }
        } catch (error) {
          logger.debug({ error, userId: socket.userId }, "Connect-time presence sync failed");
        }
      })();
    }

    socket.on("join", (room: string) => {
      // Authorize room joins to prevent clients from eavesdropping on
      // other users' private rooms.
      const driverPrefix = "driver:";
      const tripPrefix = "trip:";
      const shipmentPrefix = "shipment:";
      const adminPrefix = "admin:";

      if (room.startsWith(driverPrefix)) {
        // Only the driver themselves may join their own driver room.
        const requestedId = room.slice(driverPrefix.length);
        if (socket.userRole !== "driver" || requestedId !== socket.userId) {
          logger.warn({ userId: socket.userId, room }, "Unauthorized driver room join attempt");
          return;
        }
      } else if (room.startsWith(tripPrefix)) {
        // Both the customer and the driver for this trip may join.
        if (socket.userRole !== "driver" && socket.userRole !== "customer" && socket.userRole !== "company" && socket.userRole !== "admin") {
          logger.warn({ userId: socket.userId, room, role: socket.userRole }, "Unauthorized trip room join attempt");
          return;
        }
      } else if (room.startsWith(shipmentPrefix)) {
        if (socket.userRole !== "customer" && socket.userRole !== "company" && socket.userRole !== "admin") {
          logger.warn({ userId: socket.userId, room, role: socket.userRole }, "Unauthorized shipment room join attempt");
          return;
        }
      } else if (room.startsWith(adminPrefix)) {
        if (!["admin", "super_admin", "operator"].includes(socket.userRole)) {
          logger.warn({ userId: socket.userId, room, role: socket.userRole }, "Unauthorized admin room join attempt");
          return;
        }
      } else {
        // Unknown room pattern — reject.
        logger.warn({ userId: socket.userId, room }, "Unknown room join attempt");
        return;
      }

      void socket.join(room);
    });

    socket.on("leave", (room: string) => {
      void socket.leave(room);
    });

    socket.on(MATCHING_EVENTS.GPS_UPDATE, async (payload: any) => {
      try {
        if (socket.userRole !== "driver") return;
        const driverUserId = socket.userId;
        const latitude = Number(payload?.lat);
        const longitude = Number(payload?.lng);
        const timestamp = payload?.ts ? Number(payload.ts) : Date.now();

        if (!driverUserId || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

        await geolocationService.setLatestLocation(driverUserId, {
          latitude, longitude, timestamp,
          headingDegrees: payload?.heading !== undefined ? Number(payload.heading) : undefined,
          speedMetersPerSecond: payload?.speed !== undefined ? Number(payload.speed) : undefined,
          accuracyMeters: payload?.accuracy !== undefined ? Number(payload.accuracy) : undefined,
          source: payload?.source ?? "app_device",
        });

        await geolocationService.touchPresence(driverUserId);

        const gpsData = {
          driverUserId,
          lat: latitude,
          lng: longitude,
          timestamp,
          heading: payload?.heading,
          speed: payload?.speed,
        };

        const tripId = payload?.tripId ? String(payload.tripId) : "";
        // Verify this trip actually belongs to this driver before broadcasting
        // to its room, so a malicious driver cannot inject location updates into
        // arbitrary trip rooms. The same ownership check decides whether the
        // admin fleet stream should mark this driver as en route, and a finished
        // trip must not keep a driver pinned to the En Route filter.
        let activeTripId: string | null = null;
        if (tripId) {
          const trip = await prisma.trip.findFirst({
            where: {
              id: tripId,
              assignedDriverUserId: driverUserId,
              status: { in: ACTIVE_TRIP_STATUSES },
            },
            select: { id: true },
          });
          if (trip) activeTripId = trip.id;
        }

        const isOnline = await geolocationService.isDriverOnline(driverUserId);

        const fleetData = {
          ...gpsData,
          isOnline,
          activeTripId,
        };

        // Broadcast to Admin Live Dispatch & Fleet Stream
        getIO().of("/admin-ws").emit("fleet_update", fleetData);
        getIO().to("admin:fleet").emit("fleet_update", fleetData);
        getIO().to("admin:dispatch").emit("fleet_update", fleetData);

        if (activeTripId) {
          getIO().to(tripRoom(activeTripId)).emit(MATCHING_EVENTS.DRIVER_LOCATION, gpsData);
        }
      } catch (error) {
        logger.debug({ error }, "Location update failed");
      }
    });

    socket.on(MATCHING_EVENTS.DRIVER_STATUS, async (payload: any) => {
      try {
        if (socket.userRole !== "driver") return;
        const driverUserId = socket.userId;
        const online = payload?.online === true;
        if (!driverUserId) return;
        if (online) {
          await geolocationService.setDriverOnline(driverUserId);
        } else {
          await geolocationService.setDriverOffline(driverUserId);
        }
        await prisma.driverProfile.update({
          where: { userId: driverUserId },
          data: { onlineStatus: online },
        });
        logger.info({ driverUserId, online }, "Driver status update");

        // Notify admin stream of driver status toggle
        const statusData = { driverUserId, online, timestamp: Date.now() };
        getIO().of("/admin-ws").emit("driver_status", statusData);
        getIO().to("admin:fleet").emit("driver_status", statusData);
      } catch (error) {
        logger.debug({ error }, "Driver status update failed");
      }
    });

    socket.on("disconnect", () => {
      // Availability is governed by the explicit DRIVER_STATUS toggle plus the
      // presence sweep below — NOT by the raw socket. Socket.IO auto-reconnects
      // clients, so hard-removing on disconnect would hide drivers during brief
      // blips. Stale presence (closed app / force quit) is pruned periodically.
    });
  });

  // Dedicated /admin-ws Namespace for Admin Dashboard Live Stream
  const adminNs = io.of("/admin-ws");
  adminNs.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization
          ? socket.handshake.headers.authorization.replace(/^Bearer\s+/i, "")
          : null);

      if (!token || typeof token !== "string") {
        return next(new Error("Authentication required for /admin-ws"));
      }

      const tokenRecord = await verifyToken(token, tokenTypes.ACCESS);
      const user = await prisma.user.findUnique({
        where: { id: tokenRecord.userId },
        select: { role: true, fullName: true },
      });

      if (!user || !["admin", "super_admin", "operator"].includes(user.role)) {
        return next(new Error("Forbidden: Admin or Operator access required"));
      }

      socket.userId = tokenRecord.userId;
      socket.userRole = user.role;
      next();
    } catch {
      next(new Error("Invalid or expired admin token"));
    }
  });

  adminNs.on("connection", (socket) => {
    logger.info(
      { userId: socket.userId, role: socket.userRole },
      "Admin connected to /admin-ws Live Stream",
    );

    socket.emit("connected", {
      status: "connected",
      message: "Connected to Yene-Chinet Admin Live Dispatch & Fleet Stream",
      timestamp: Date.now(),
    });
  });

  presenceSweepInterval = setInterval(() => {
    void geolocationService.sweepStalePresence().catch(() => {
      logger.warn("Presence sweep iteration failed");
    });
  }, 60_000);
  presenceSweepInterval.unref();

  return io;
}

export function stopPresenceSweep(): void {
  if (presenceSweepInterval) {
    clearInterval(presenceSweepInterval);
    presenceSweepInterval = null;
  }
}

export function getIO(): SocketIOServer {
  if (!io) throw new Error("Socket.IO not initialized");
  return io;
}

export function driverRoom(driverUserId: string): string {
  return `driver:${driverUserId}`;
}

export function tripRoom(tripId: string): string {
  return `trip:${tripId}`;
}

export function shipmentRoom(shipmentId: string): string {
  return `shipment:${shipmentId}`;
}

function broadcastToAdmin(event: string, payload: unknown): void {
  try {
    const ioInstance = getIO();
    const envelope = {
      event,
      payload,
      timestamp: Date.now(),
    };
    ioInstance.of("/admin-ws").emit("dispatch_event", envelope);
    ioInstance.of("/admin-ws").emit(event, payload);
    ioInstance.to("admin:dispatch").emit("dispatch_event", envelope);
    ioInstance.to("admin:dispatch").emit(event, payload);
  } catch {
    // Socket not ready yet or running in unit test
  }
}

export const socketEmitters = {
  offerNew(driverUserId: string, payload: unknown) {
    getIO().to(driverRoom(driverUserId)).emit(MATCHING_EVENTS.OFFER_NEW, payload);
    broadcastToAdmin(MATCHING_EVENTS.OFFER_NEW, { driverUserId, ...(payload as object) });
  },
  offerExpired(driverUserId: string, payload: unknown) {
    getIO().to(driverRoom(driverUserId)).emit(MATCHING_EVENTS.OFFER_EXPIRED, payload);
    broadcastToAdmin(MATCHING_EVENTS.OFFER_EXPIRED, { driverUserId, ...(payload as object) });
  },
  offerWithdrawn(driverUserId: string, payload: unknown) {
    getIO().to(driverRoom(driverUserId)).emit(MATCHING_EVENTS.OFFER_WITHDRAWN, payload);
    broadcastToAdmin(MATCHING_EVENTS.OFFER_WITHDRAWN, { driverUserId, ...(payload as object) });
  },
  driverAssigned(shipmentId: string, tripId: string, payload: unknown) {
    getIO().to(tripRoom(tripId)).emit(MATCHING_EVENTS.DRIVER_ASSIGNED, payload);
    getIO().to(shipmentRoom(shipmentId)).emit(MATCHING_EVENTS.DRIVER_ASSIGNED, payload);
    broadcastToAdmin(MATCHING_EVENTS.DRIVER_ASSIGNED, { shipmentId, tripId, ...(payload as object) });
  },
  matchingStarted(shipmentId: string, payload: unknown) {
    getIO().to(shipmentRoom(shipmentId)).emit(MATCHING_EVENTS.MATCHING_STARTED, payload);
    broadcastToAdmin(MATCHING_EVENTS.MATCHING_STARTED, { shipmentId, ...(payload as object) });
  },
  matchingFailed(shipmentId: string, payload: unknown) {
    getIO().to(shipmentRoom(shipmentId)).emit(MATCHING_EVENTS.MATCHING_FAILED, payload);
    broadcastToAdmin(MATCHING_EVENTS.MATCHING_FAILED, { shipmentId, ...(payload as object) });
  },
  matchBroadcast(drivers: string[], payload: unknown) {
    for (const driverId of drivers) {
      getIO().to(driverRoom(driverId)).emit(MATCHING_EVENTS.MATCH_BROADCAST, payload);
    }
    broadcastToAdmin(MATCHING_EVENTS.MATCH_BROADCAST, { drivers, ...(payload as object) });
  },
  tripActivated(shipmentId: string, payload: unknown) {
    getIO().to(shipmentRoom(shipmentId)).emit(MATCHING_EVENTS.TRIP_ACTIVATED, payload);
    broadcastToAdmin(MATCHING_EVENTS.TRIP_ACTIVATED, { shipmentId, ...(payload as object) });
  },
  emergencyNotify(shipmentId: string, payload: unknown) {
    getIO().to(shipmentRoom(shipmentId)).emit(MATCHING_EVENTS.EMERGENCY_NOTIFY, payload);
    broadcastToAdmin(MATCHING_EVENTS.EMERGENCY_NOTIFY, { shipmentId, ...(payload as object) });
  },
  scheduledReminder(shipmentId: string, payload: unknown) {
    getIO().to(shipmentRoom(shipmentId)).emit(MATCHING_EVENTS.SCHEDULED_REMINDER, payload);
    broadcastToAdmin(MATCHING_EVENTS.SCHEDULED_REMINDER, { shipmentId, ...(payload as object) });
  },
};
