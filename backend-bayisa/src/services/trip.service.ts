import axios from "axios";
import { randomUUID } from "crypto";
import httpStatus from "http-status";
import prisma from "../config/prisma";
import config from "../config/config";
import type {
  TripView,
  TripPhotoView,
  UpdateTripStatusInput,
  PickupConfirmInput,
  DeliveryConfirmInput,
  UploadUrlInput,
  UploadUrlResult,
  DriverLocation,
  TripListView,
  TripListQuery,
  TripListResponse,
  TripRouteResponse,
  UserRole,
  TripStatus,
} from "../types";
import { matchingService, geolocationService } from "../modules/driver-matching-engine";
import { socketEmitters, getIO, tripRoom, driverRoom } from "../modules/driver-matching-engine/sockets/matching.socket";
import s3Service from "./storage/s3.service";
import CustomError from "../utils/customError";
import logger from "../config/logger";
import * as notificationService from "./notification.service";
import * as paymentService from "./payment.service";

type TripRecord = any;

const TRIP_SELECT = {
  id: true,
  freightRequestId: true,
  assignedDriverUserId: true,
  assignedVehicleId: true,
  status: true,
  scheduledPickupAt: true,
  startedAt: true,
  completedAt: true,
  pickupConfirmedAt: true,
  deliveryConfirmedAt: true,
  createdAt: true,
  updatedAt: true,
  photos: {
    select: {
      id: true,
      photoType: true,
      imageUrl: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  },
  freightRequest: {
    select: {
      customerUserId: true,
      estimatedPrice: true,
      pickupLocation: {
        select: {
          label: true,
          latitude: true,
          longitude: true,
        },
      },
      dropoffLocation: {
        select: {
          label: true,
          latitude: true,
          longitude: true,
        },
      },
    },
  },
} as const;

const TRIP_LIST_SELECT = {
  id: true,
  freightRequestId: true,
  assignedDriverUserId: true,
  assignedVehicleId: true,
  status: true,
  scheduledPickupAt: true,
  startedAt: true,
  completedAt: true,
  pickupConfirmedAt: true,
  deliveryConfirmedAt: true,
  createdAt: true,
  updatedAt: true,
      freightRequest: {
        select: {
          id: true,
          cargoType: true,
          cargoDescription: true,
          weightKg: true,
          truckType: true,
          estimatedPrice: true,
          customerConfirmedAt: true,
          customerUserId: true,
          contractPdfUrl: true,
          photos: { select: { imageUrl: true } },
          customer: {
        select: {
          fullName: true,
          phone: true,
          profileImageUrl: true,
        },
      },
      pickupLocation: {
        select: {
          label: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          region: true,
          latitude: true,
          longitude: true,
        },
      },
      dropoffLocation: {
        select: {
          label: true,
          addressLine1: true,
          addressLine2: true,
          city: true,
          region: true,
          latitude: true,
          longitude: true,
        },
      },
    },
  },
  photos: {
    select: {
      id: true,
      photoType: true,
      imageUrl: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  },
} as const;

const PRE_PICKUP_STATUSES = new Set(["assigned"]);

// Once the cargo is on board the driver has driven pickup -> current position,
// so that leg can be described as road geometry instead of a straight line.
const POST_PICKUP_STATUSES = new Set([
  "cargo_picked",
  "in_transit",
  "arrived_at_dropoff",
  "delivered",
]);

const VALID_TRANSITIONS: Record<string, string[]> = {
  scheduled: ["assigned", "cancelled"],
  assigned: ["cargo_picked"],
  cargo_picked: ["in_transit", "arrived_at_dropoff"],
  in_transit: ["arrived_at_dropoff", "delivered"],
  arrived_at_dropoff: ["delivered"],
};

const toTripView = (trip: TripRecord): TripView => ({
  id: trip.id,
  freightRequestId: trip.freightRequestId,
  assignedDriverUserId: trip.assignedDriverUserId,
  assignedVehicleId: trip.assignedVehicleId,
  status: trip.status,
  startedAt: trip.startedAt,
  completedAt: trip.completedAt,
  pickupConfirmedAt: trip.pickupConfirmedAt,
  deliveryConfirmedAt: trip.deliveryConfirmedAt,
  photos: (trip.photos as TripPhotoView[]).map((p) => ({
    id: p.id,
    photoType: p.photoType,
    imageUrl: p.imageUrl,
    createdAt: p.createdAt,
  })),
  createdAt: trip.createdAt,
  updatedAt: trip.updatedAt,
});

const getTripOrThrow = async (tripId: string): Promise<TripRecord> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: TRIP_SELECT,
  });

  if (!trip) {
    throw new CustomError(httpStatus.NOT_FOUND, "Trip not found");
  }

  return trip;
};

export const getTripById = async (
  userId: string,
  tripId: string,
): Promise<TripListView> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    select: TRIP_LIST_SELECT,
  });

  if (!trip) {
    throw new CustomError(httpStatus.NOT_FOUND, "Trip not found");
  }

  const isDriver = trip.assignedDriverUserId === userId;
  const customerUserId = trip.freightRequest?.customerUserId;
  const isCustomer = customerUserId === userId;

  if (!isDriver && !isCustomer) {
    throw new CustomError(httpStatus.FORBIDDEN, "You are not part of this trip");
  }

  return toTripListView(trip);
};

/**
 * Trips still running. A dispute here is always timely (no-show, bad service,
 * cargo damage discovered mid-route), so the age window does not apply.
 */
const IN_PROGRESS_TRIP_STATUSES = new Set([
  "scheduled",
  "assigned",
  "driver_arriving",
  "cargo_picked",
  "in_transit",
  "arrived_at_dropoff",
]);

/** How long after a trip reaches a terminal state a dispute may still be filed. */
export const DISPUTE_WINDOW_DAYS = 2;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Resolve the instant the dispute window starts, or null while the trip is still
 * in progress. deliveryConfirmedAt is the owner-confirmed anchor; the fallbacks
 * cover terminal trips that never recorded a delivery confirmation.
 */
const resolveDisputeWindowStart = (trip: TripRecord): Date | null => {
  if (IN_PROGRESS_TRIP_STATUSES.has(trip.status)) return null;

  const anchor =
    trip.deliveryConfirmedAt ?? trip.completedAt ?? trip.updatedAt ?? null;
  if (!anchor) return null;

  return new Date(new Date(anchor).getTime() + DISPUTE_WINDOW_DAYS * MS_PER_DAY);
};

export const reportDispute = async (
  userId: string,
  tripId: string,
  data: { reason: string; description?: string },
) => {
  const trip = await getTripOrThrow(tripId);

  const isDriver = trip.assignedDriverUserId === userId;
  const isCustomer = trip.freightRequest?.customerUserId === userId;

  if (!isDriver && !isCustomer) {
    throw new CustomError(httpStatus.FORBIDDEN, "You are not part of this trip");
  }

  // Server-side window enforcement. The apps also hide/disable expired entry
  // points, but the endpoint is the control point — a hidden button is bypassable.
  const windowClosesAt = resolveDisputeWindowStart(trip);
  if (windowClosesAt && new Date() > windowClosesAt) {
    throw new CustomError(
      httpStatus.GONE,
      `The ${DISPUTE_WINDOW_DAYS}-day dispute window for this trip has closed. Contact support if you still need help.`,
    );
  }

  // Double-tap / retry-after-timeout must not create a second live dispute.
  const existing = await prisma.dispute.findFirst({
    where: {
      tripId: trip.id,
      openedById: userId,
      status: { in: ["open", "investigating"] },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });

  if (existing) {
    throw new CustomError(
      httpStatus.CONFLICT,
      "You already have an open dispute on this trip.",
    );
  }

  const dispute = await prisma.dispute.create({
    data: {
      tripId: trip.id,
      driverId: trip.assignedDriverUserId,
      customerId: trip.freightRequest?.customerUserId,
      // Record who actually filed. driverId/customerId above are the trip parties,
      // so without this the complainant is unrecoverable and the admin dashboard
      // misattributes every dispute to the customer.
      openedById: userId,
      openedByRole: isDriver ? "driver" : "customer",
      // reason is a stable category key; the free text lives in description.
      reason: data.reason,
      description: data.description ?? null,
      status: "open",
    },
  });

  return dispute;
};

export const updateTripStatus = async (
  driverUserId: string,
  tripId: string,
  payload: UpdateTripStatusInput,
): Promise<TripView> => {
  const trip = await getTripOrThrow(tripId);

  if (trip.assignedDriverUserId !== driverUserId) {
    throw new CustomError(httpStatus.FORBIDDEN, "Only the assigned driver can update trip status");
  }

  const allowedNext = VALID_TRANSITIONS[trip.status];
  if (!allowedNext || !allowedNext.includes(payload.status)) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Cannot transition from ${trip.status} to ${payload.status}`,
    );
  }

  const requiresPhotos = payload.status === "cargo_picked" || payload.status === "delivered";
  if (requiresPhotos && (!payload.photoUrls || payload.photoUrls.length === 0)) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `${payload.status} requires at least one evidence photo`,
    );
  }

  // Refund-first cancellation (mirrors the customer-facing cancel path): the
  // trip/FR must NOT be marked cancelled unless the refund can be initiated,
  // otherwise the customer is left paid-but-cancelled with no recovery. On
  // `refund_failed` we abort here so nothing is committed and the caller can
  // retry. `matchingService.cancel()` refunds first and only mutates state when
  // the refund succeeded (or there was nothing to refund).
  if (payload.status === "cancelled") {
    const cancelResult = await matchingService.cancel(trip.freightRequestId);
    if (!cancelResult.cancelled) {
      throw new CustomError(
        httpStatus.BAD_GATEWAY,
        "Cancellation could not complete — refund is pending. Please retry shortly.",
      );
    }
  }

  const now = new Date();
  const photoType = payload.status === "cargo_picked" ? "pickup" : payload.status === "delivered" ? "delivery" : null;

  const result = await prisma.$transaction(async (tx: any) => {
    const updateData: any = { status: payload.status };

    if (payload.status === "cargo_picked") {
      updateData.startedAt = now;
      updateData.pickupConfirmedAt = now;
    }

    if (payload.status === "delivered") {
      updateData.completedAt = now;
      updateData.deliveryConfirmedAt = now;
    }

    await tx.trip.update({
      where: { id: tripId },
      data: updateData,
    });

    if (payload.photoUrls && payload.photoUrls.length > 0 && photoType) {
      await tx.tripPhoto.createMany({
        data: payload.photoUrls.map((url) => ({
          tripId,
          photoType,
          imageUrl: url,
        })),
      });
    }

    if (payload.status === "cargo_picked") {
      await tx.freightRequest.update({
        where: { id: trip.freightRequestId },
        data: { status: "in_transit" },
      });
    }

    if (payload.status === "delivered") {
      await tx.freightRequest.update({
        where: { id: trip.freightRequestId },
        data: { status: "delivered" },
      });
    }

    if (payload.status === "assigned") {
      await tx.freightRequest.update({
        where: { id: trip.freightRequestId },
        data: { status: "driver_assigned" },
      });
    }

    if (payload.status === "cancelled") {
      await tx.freightRequest.update({
        where: { id: trip.freightRequestId },
        data: { status: "cancelled" },
      });
    }

    return tx.trip.findUnique({
      where: { id: tripId },
      select: TRIP_SELECT,
    });
  });

  if (payload.status === "delivered") {
    try {
      await matchingService.handleTripCompleted(driverUserId);
    } catch (err) {
      logger.error({ err, tripId }, "Failed to handle trip completion");
    }

    if (result) {
      try {
        const amount = result.freightRequest?.estimatedPrice ?? 0;
        if (amount > 0) {
          await paymentService.processDeliveryPayment(tripId, driverUserId, amount);
        }
      } catch (err) {
        logger.error({ err, tripId }, "Failed to process delivery payment");
      }
    }
  }

  if (payload.status === "cancelled") {
    // Refund-first cancellation already ran before the transaction (see above);
    // no further action needed here.
    logger.info({ tripId, freightRequestId: trip.freightRequestId }, "Trip marked cancelled");
  }

  try {
    getIO().to(tripRoom(tripId)).to(driverRoom(trip.assignedDriverUserId)).emit("tripStatusUpdate", {
      tripId,
      status: payload.status,
    });
  } catch (err) {
    logger.warn({ err, tripId }, "Failed to emit trip status socket event");
  }

  return toTripView(result);
};

export const confirmPickup = async (
  driverUserId: string,
  tripId: string,
  payload: PickupConfirmInput,
): Promise<TripView> => {
  const trip = await getTripOrThrow(tripId);

  if (trip.assignedDriverUserId !== driverUserId) {
    throw new CustomError(httpStatus.FORBIDDEN, "Only the assigned driver can confirm pickup");
  }

  if (trip.status !== "assigned") {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Cannot confirm pickup in status ${trip.status}. Trip must be in "assigned" status.`,
    );
  }

  const now = new Date();

  const result = await prisma.$transaction(async (tx: any) => {
    await tx.trip.update({
      where: { id: tripId },
      data: {
        status: "cargo_picked",
        startedAt: now,
        pickupConfirmedAt: now,
      },
    });

    await tx.tripPhoto.createMany({
      data: payload.photoUrls.map((url) => ({
        tripId,
        photoType: "pickup",
        imageUrl: url,
      })),
    });

    await tx.freightRequest.update({
      where: { id: trip.freightRequestId },
      data: { status: "in_transit" },
    });

    return tx.trip.findUnique({
      where: { id: tripId },
      select: TRIP_SELECT,
    });
  });

  try {
    getIO().to(tripRoom(tripId)).to(driverRoom(trip.assignedDriverUserId)).emit("tripStatusUpdate", {
      tripId,
      status: "cargo_picked",
    });
  } catch (err) {
    logger.warn({ err, tripId }, "Failed to emit trip status socket event");
  }

  notificationService.createNotification(
    trip.freightRequest.customerUserId,
    "push_title_cargo_picked_up",
    "push_body_cargo_picked_up",
    "trip_update",
    { tripId, freightRequestId: trip.freightRequestId, shipmentId: trip.freightRequestId },
  );

  return toTripView(result);
};

export const confirmDelivery = async (
  driverUserId: string,
  tripId: string,
  payload: DeliveryConfirmInput,
): Promise<TripView> => {
  const trip = await getTripOrThrow(tripId);

  if (trip.assignedDriverUserId !== driverUserId) {
    throw new CustomError(httpStatus.FORBIDDEN, "Only the assigned driver can confirm delivery");
  }

  if (trip.status !== "in_transit" && trip.status !== "arrived_at_dropoff") {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Cannot confirm delivery in status ${trip.status}. Trip must be "in_transit" or "arrived_at_dropoff".`,
    );
  }

  const now = new Date();

  const result = await prisma.$transaction(async (tx: any) => {
    await tx.trip.update({
      where: { id: tripId },
      data: {
        status: "delivered",
        completedAt: now,
        deliveryConfirmedAt: now,
      },
    });

    await tx.tripPhoto.createMany({
      data: payload.photoUrls.map((url) => ({
        tripId,
        photoType: "delivery",
        imageUrl: url,
      })),
    });

    await tx.freightRequest.update({
      where: { id: trip.freightRequestId },
      data: { status: "delivered" },
    });

    return tx.trip.findUnique({
      where: { id: tripId },
      select: TRIP_SELECT,
    });
  });

  try {
    await matchingService.handleTripCompleted(driverUserId, undefined, trip.freightRequestId);
  } catch (err) {
    logger.error({ err, tripId }, "Failed to handle trip completion");
  }

  if (!result) {
    logger.warn({ tripId }, "Trip record vanished during confirmDelivery transaction");
    throw new CustomError(httpStatus.INTERNAL_SERVER_ERROR, "Failed to confirm delivery");
  }

  try {
    const amount = result.freightRequest?.estimatedPrice ?? 0;
    if (amount > 0) {
      await paymentService.processDeliveryPayment(tripId, driverUserId, amount);
    }
  } catch (err) {
    logger.error({ err, tripId }, "Failed to process delivery payment");
  }

  try {
    getIO().to(tripRoom(tripId)).to(driverRoom(trip.assignedDriverUserId)).emit("tripStatusUpdate", {
      tripId,
      status: "delivered",
    });
  } catch (err) {
    logger.warn({ err, tripId }, "Failed to emit trip status socket event");
  }

  notificationService.createNotification(
    trip.freightRequest.customerUserId,
    "push_title_delivery_confirmed",
    "push_body_delivery_confirmed",
    "trip_update",
    { tripId, freightRequestId: trip.freightRequestId, shipmentId: trip.freightRequestId },
  );

  return toTripView(result);
};

export const getTripPhotos = async (
  userId: string,
  tripId: string,
): Promise<{ pickup: TripPhotoView[]; delivery: TripPhotoView[] }> => {
  const trip = await getTripOrThrow(tripId);

  const isDriver = trip.assignedDriverUserId === userId;
  const freightRequest = await prisma.freightRequest.findUnique({
    where: { id: trip.freightRequestId },
    select: { customerUserId: true },
  });
  const isCustomer = freightRequest?.customerUserId === userId;

  if (!isDriver && !isCustomer) {
    throw new CustomError(httpStatus.FORBIDDEN, "You are not part of this trip");
  }

  const photos = trip.photos as TripPhotoView[];
  return {
    pickup: photos.filter((p) => p.photoType === "pickup"),
    delivery: photos.filter((p) => p.photoType === "delivery"),
  };
};

/**
 * Extensions allowed for presigned photo uploads, keyed by the MIME type the
 * caller declared. The extension is derived from this map and NEVER taken from
 * the caller-supplied filename, so an attacker cannot influence how a stored
 * object is interpreted by a browser or CDN even if the upload bypasses the
 * declared content type.
 */
const PRESIGNED_PHOTO_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
};

const PRESIGNED_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PRESIGNED_PHOTO_URL_TTL_SECONDS = 600;

export const generatePhotoUploadUrl = async (
  userId: string,
  payload: UploadUrlInput,
): Promise<UploadUrlResult> => {
  const s3conf = config.contracts.s3;
  if (!s3conf?.endpoint || !s3conf?.bucket) {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "S3 storage is not configured",
    );
  }

  const normalizedMime = payload.contentType.trim().toLowerCase();
  const extension = PRESIGNED_PHOTO_EXTENSIONS[normalizedMime];
  if (!extension) {
    throw new CustomError(
      httpStatus.UNSUPPORTED_MEDIA_TYPE,
      "Unsupported photo content type",
    );
  }

  // Keep a readable stem for support/debugging, but the extension is ours.
  // Path separators, traversal dots and shell metacharacters are collapsed so the
  // key is a single flat segment that can never escape its prefix.
  const stem = payload.fileName
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, 60);

  // Scope the key to the uploader so one account cannot overwrite or enumerate
  // another account's objects.
  const unique = randomUUID();
  const key = `trip-photos/${userId}/${Date.now()}_${unique}_${stem || "photo"}.${extension}`;

  try {
    const result = await s3Service.generateUploadUrl(
      s3conf.bucket,
      key,
      normalizedMime,
      PRESIGNED_PHOTO_URL_TTL_SECONDS,
      PRESIGNED_PHOTO_MAX_BYTES,
    );
    return { ...result, expiresIn: PRESIGNED_PHOTO_URL_TTL_SECONDS };
  } catch (err) {
    logger.error({ err }, "Failed to generate presigned upload URL");
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Failed to generate upload URL",
    );
  }
};

export const getDriverLocation = async (
  userId: string,
  tripId: string,
): Promise<DriverLocation> => {
  const trip = await getTripOrThrow(tripId);

  const isDriver = trip.assignedDriverUserId === userId;
  const freightRequest = await prisma.freightRequest.findUnique({
    where: { id: trip.freightRequestId },
    select: { customerUserId: true },
  });
  const isCustomer = freightRequest?.customerUserId === userId;

  if (!isDriver && !isCustomer) {
    throw new CustomError(httpStatus.FORBIDDEN, "You are not part of this trip");
  }

  const snapshot = await geolocationService.getLatestLocation(
    trip.assignedDriverUserId,
  );

  if (!snapshot) {
    throw new CustomError(httpStatus.NOT_FOUND, "Driver location not available");
  }

  return {
    latitude: snapshot.latitude,
    longitude: snapshot.longitude,
    timestamp: snapshot.timestamp,
    headingDegrees: snapshot.headingDegrees,
    speedMetersPerSecond: snapshot.speedMetersPerSecond,
    accuracyMeters: snapshot.accuracyMeters,
  };
};

export const getTripRoute = async (
  userId: string,
  tripId: string,
  originLat?: number,
  originLng?: number,
  callerRole?: UserRole,
): Promise<TripRouteResponse> => {
  const trip = await getTripOrThrow(tripId);

  const isDriver = trip.assignedDriverUserId === userId;
  const freightRequest = trip.freightRequest;
  const isCustomer = freightRequest?.customerUserId === userId;
  const isAdmin = callerRole === "admin";

  if (!isDriver && !isCustomer && !isAdmin) {
    throw new CustomError(httpStatus.FORBIDDEN, "You are not part of this trip");
  }

  const origin = {
    latitude: originLat ?? freightRequest?.pickupLocation?.latitude ?? 0,
    longitude: originLng ?? freightRequest?.pickupLocation?.longitude ?? 0,
  };
  const destination = {
    latitude: freightRequest?.dropoffLocation?.latitude ?? 0,
    longitude: freightRequest?.dropoffLocation?.longitude ?? 0,
  };

  if (origin.latitude == null || origin.longitude == null ||
      destination.latitude == null || destination.longitude == null ||
      (origin.latitude === 0 && origin.longitude === 0) ||
      (destination.latitude === 0 && destination.longitude === 0)) {
    const missingOrigin = origin.latitude === 0 && origin.longitude === 0;
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      missingOrigin ? "Origin coordinates not available" : "Destination coordinates not available",
    );
  }

  // Route through pickup as a waypoint when the trip is pre-pickup
  // and the driver's current location differs from pickup coordinates.
  // This shows: driver → pickup → destination instead of just driver → destination.
  const pickup = freightRequest?.pickupLocation;
  const pickupIsValid = pickup != null && (pickup.latitude !== 0 || pickup.longitude !== 0);
  const isPrePickup = PRE_PICKUP_STATUSES.has(trip.status);
  const originDiffersFromPickup = originLat != null && originLng != null && pickupIsValid && (
    Math.abs(originLat - pickup.latitude) > 0.0001 ||
    Math.abs(originLng - pickup.longitude) > 0.0001
  );
  const needsPickupWaypoint = isPrePickup && originDiffersFromPickup;

  const osrmBaseUrl = config.osrm.baseUrl;

  type Point = { latitude: number; longitude: number };
  type OsrmResult = {
    polyline: [number, number][];
    distanceKm: number;
    durationMin: number;
  };

  const fetchOsrmRoute = async (
    from: Point,
    to: Point,
    via?: Point | null,
  ): Promise<OsrmResult | null> => {
    if (!osrmBaseUrl) return null;

    const waypointCoords = via
      ? `${from.longitude},${from.latitude};${via.longitude},${via.latitude};${to.longitude},${to.latitude}`
      : `${from.longitude},${from.latitude};${to.longitude},${to.latitude}`;

    try {
      const { data } = await axios.get(
        `${osrmBaseUrl}/route/v1/driving/${waypointCoords}`,
        {
          params: {
            geometries: "geojson",
            overview: "full",
          },
          headers: { "User-Agent": "YeneChinet/1.0" },
          timeout: 5000,
        },
      );

      const osrmRoute = (data as any)?.routes?.[0] as any | undefined;
      if (osrmRoute?.geometry?.coordinates?.length > 0) {
        return {
          polyline: osrmRoute.geometry.coordinates.map(
            (coord: number[]) => [coord[1], coord[0]] as [number, number],
          ),
          distanceKm: Math.round((osrmRoute.distance ?? 0) / 10) / 100,
          durationMin: Math.round((osrmRoute.duration ?? 0) / 60),
        };
      }
      return null;
    } catch (err) {
      logger.warn({ err, tripId, source: "osrm_driving" }, "OSRM routing call failed");
      return null;
    }
  };

  /**
   * Geometry for the leg already driven (pickup -> driver). Returned only when
   * that leg actually exists: cargo picked up, driver position known, and the
   * driver genuinely past the pickup point. Callers must not substitute a
   * straight line here — that is what made the map show a bogus direct line
   * beside a real road route.
   */
  const buildTraversedLeg = async (): Promise<
    Pick<TripRouteResponse, "traversedPolyline" | "traversedSource"> | Record<string, never>
  > => {
    const driverOriginKnown = originLat != null && originLng != null;
    if (!POST_PICKUP_STATUSES.has(trip.status)) return {};
    if (!driverOriginKnown || !pickupIsValid || !originDiffersFromPickup) return {};

    const osrmLeg = await fetchOsrmRoute(pickup!, origin);
    if (osrmLeg) {
      return { traversedPolyline: osrmLeg.polyline, traversedSource: "osrm_driving" };
    }

    return {
      traversedPolyline: [
        [pickup!.latitude, pickup!.longitude],
        [origin.latitude, origin.longitude],
      ],
      traversedSource: "haversine_fallback",
    };
  };

  const osrmRoute = await fetchOsrmRoute(
    origin,
    destination,
    needsPickupWaypoint ? pickup : null,
  );

  if (osrmRoute) {
    return {
      polyline: osrmRoute.polyline,
      distanceKm: osrmRoute.distanceKm,
      durationMin: osrmRoute.durationMin,
      source: "osrm_driving",
      ...(await buildTraversedLeg()),
    };
  }

  let distanceKm: number;
  let polyline: [number, number][];

  if (needsPickupWaypoint) {
    const leg1 = computeHaversineKm(origin.latitude, origin.longitude, pickup.latitude, pickup.longitude) ?? 0;
    const leg2 = computeHaversineKm(pickup.latitude, pickup.longitude, destination.latitude, destination.longitude) ?? 0;
    distanceKm = leg1 + leg2;
    polyline = [
      [origin.latitude, origin.longitude],
      [pickup.latitude, pickup.longitude],
      [destination.latitude, destination.longitude],
    ];
  } else {
    distanceKm = computeHaversineKm(
      origin.latitude, origin.longitude,
      destination.latitude, destination.longitude,
    ) ?? 0;
    polyline = [[origin.latitude, origin.longitude], [destination.latitude, destination.longitude]];
  }

  return {
    polyline,
    distanceKm,
    durationMin: Math.round(distanceKm * 2),
    source: "haversine_fallback",
    ...(await buildTraversedLeg()),
  };
};

const toTripListView = (trip: any): TripListView => {
  const fr = trip.freightRequest;
  const pickupPhotos = (trip.photos || []).filter((p: any) => p.photoType === "pickup");
  const deliveryPhotos = (trip.photos || []).filter((p: any) => p.photoType === "delivery");
  const signaturePhotos = (trip.photos || []).filter((p: any) => p.photoType === "signature");

  return {
    id: trip.id,
    shipmentId: trip.freightRequestId,
    driverId: trip.assignedDriverUserId,
    status: trip.status,
    scheduledPickupAt: trip.scheduledPickupAt,
    pickupAddress: fr?.pickupLocation?.addressLine1 ?? "",
    pickupLabel: fr?.pickupLocation?.label ?? null,
    pickupAddressLine1: fr?.pickupLocation?.addressLine1 ?? "",
    pickupAddressLine2: fr?.pickupLocation?.addressLine2 ?? null,
    pickupCity: fr?.pickupLocation?.city ?? null,
    pickupRegion: fr?.pickupLocation?.region ?? null,
    dropoffAddress: fr?.dropoffLocation?.addressLine1 ?? "",
    dropoffLabel: fr?.dropoffLocation?.label ?? null,
    dropoffAddressLine1: fr?.dropoffLocation?.addressLine1 ?? "",
    dropoffAddressLine2: fr?.dropoffLocation?.addressLine2 ?? null,
    dropoffCity: fr?.dropoffLocation?.city ?? null,
    dropoffRegion: fr?.dropoffLocation?.region ?? null,
    pickupLat: fr?.pickupLocation?.latitude ?? 0,
    pickupLng: fr?.pickupLocation?.longitude ?? 0,
    dropoffLat: fr?.dropoffLocation?.latitude ?? 0,
    dropoffLng: fr?.dropoffLocation?.longitude ?? 0,
    cargoType: fr?.cargoType ?? null,
    cargoDescription: fr?.cargoDescription ?? null,
    weightKg: fr?.weightKg ?? null,
    vehicleType: fr?.truckType ?? null,
    estimatedPrice: fr?.estimatedPrice ?? null,
    distanceKm: computeHaversineKm(
      fr?.pickupLocation?.latitude ?? 0,
      fr?.pickupLocation?.longitude ?? 0,
      fr?.dropoffLocation?.latitude ?? 0,
      fr?.dropoffLocation?.longitude ?? 0,
    ),
    customerName: fr?.customer?.fullName ?? null,
    customerPhone: fr?.customer?.phone ?? null,
    customerPhotoUrl: fr?.customer?.profileImageUrl ?? null,
    createdAt: trip.createdAt,
    startedAt: trip.startedAt,
    completedAt: trip.completedAt,
    pickupConfirmedAt: trip.pickupConfirmedAt,
    deliveryConfirmedAt: trip.deliveryConfirmedAt,
    pickupPhotoUrl: pickupPhotos.length > 0 ? pickupPhotos[0].imageUrl : null,
    dropoffPhotoUrl: deliveryPhotos.length > 0 ? deliveryPhotos[0].imageUrl : null,
    signatureUrl: signaturePhotos.length > 0 ? signaturePhotos[0].imageUrl : null,
    trackingPoints: 0,
    customerConfirmed: fr != null && fr.customerConfirmedAt != null,
    contractUrl: fr?.contractPdfUrl ?? null,
    cargoPhotos: (fr?.photos || []).map((p: any) => p.imageUrl).filter(Boolean),
  };
};

function computeHaversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number | null {
  if (lat1 === 0 && lng1 === 0) return null;
  if (lat2 === 0 && lng2 === 0) return null;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export const activateScheduledTrip = async (
  userId: string,
  tripId: string,
): Promise<TripView> => {
  const trip = await prisma.trip.findUnique({
    where: { id: tripId },
    include: { freightRequest: { select: { customerUserId: true } } },
  });

  if (!trip) throw new CustomError(httpStatus.NOT_FOUND, "Trip not found");
  if (trip.status !== "scheduled") throw new CustomError(httpStatus.CONFLICT, "Trip is not in scheduled status");
  if (trip.assignedDriverUserId !== userId) throw new CustomError(httpStatus.FORBIDDEN, "Not your trip");

  const scheduledPickup = trip.scheduledPickupAt?.getTime() ?? 0;
  if (scheduledPickup > Date.now() + 30 * 60 * 1000) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Too early to activate — pickup time not yet reached");
  }

  const [updated] = await prisma.$transaction(async (tx: any) => {
    const result = await tx.trip.updateMany({
      where: { id: tripId, status: "scheduled" },
      data: { status: "assigned" },
    });
    if (result.count === 0) {
      throw new CustomError(httpStatus.CONFLICT, "Trip was already cancelled or activated");
    }
    await tx.freightRequest.update({
      where: { id: trip.freightRequestId },
      data: { status: "driver_assigned", scheduleType: "instant" },
    });
    const u = await tx.trip.findUnique({ where: { id: tripId }, select: TRIP_SELECT });
    return [u!];
  }) as [TripRecord];

  const fr = trip.freightRequest;
  if (fr?.customerUserId) {
    await notificationService.createNotification(
      fr.customerUserId,
      "push_title_driver_on_the_way",
      "push_body_driver_on_the_way",
      "trip_activated",
      { tripId, freightRequestId: updated.freightRequestId },
    );
  }

  await notificationService.createNotification(
    userId,
    "push_title_scheduled_starting",
    "push_body_scheduled_starting",
    "trip_activated",
    { tripId },
  );

  socketEmitters.tripActivated(trip.freightRequestId, {
    tripId,
    status: "assigned",
  });

  return toTripView(updated);
};

export const getMyTrips = async (
  userId: string,
  query: TripListQuery,
): Promise<TripListResponse> => {
  const page = Math.max(query.page ?? 1, 1);
  const limit = Math.min(Math.max(query.limit ?? 20, 1), 100);
  const skip = (page - 1) * limit;

  const where: any = { assignedDriverUserId: userId };

  // Route validation coerces this to a validated enum array; the string branch
  // keeps the service usable from non-HTTP callers and tests.
  const requested = Array.isArray(query.status)
    ? query.status
    : query.status
      ? String(query.status).split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean)
      : [];

  const ACTIVE_TRIP_STATUSES: TripStatus[] = [
    "scheduled",
    "assigned",
    "driver_arriving",
    "cargo_picked",
    "in_transit",
    "arrived_at_dropoff",
  ];

  const statuses = requested.flatMap((entry) =>
    entry === "active" ? ACTIVE_TRIP_STATUSES : [entry as TripStatus],
  );

  if (statuses.length > 0) {
    where.status = { in: statuses };
  }

  const [trips, total] = await Promise.all([
    prisma.trip.findMany({
      where,
      select: TRIP_LIST_SELECT,
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.trip.count({ where }),
  ]);

  return {
    trips: trips.map(toTripListView),
    total,
    page,
    limit,
    hasMore: skip + limit < total,
  };
};
