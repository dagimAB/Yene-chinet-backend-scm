import { Prisma } from "@prisma/client";
import httpStatus from "http-status";
import prisma from "../config/prisma";
import config from "../config/config";
import type {
  CreateShipmentInput,
  ShipmentLocationInput,
  ShipmentLocationView,
  ShipmentTrackingView,
  ShipmentView,
  SubmitRatingInput,
} from "../types";
import { generateShipmentContract } from "./pdf.service";
import { enqueueScheduledMatch, enqueueScheduledReminder } from "../modules/driver-matching-engine/queue/matching.queue";
import { getIO, shipmentRoom } from "../modules/driver-matching-engine/sockets/matching.socket";
import s3Service from "./storage/s3.service";
import logger from "../config/logger";
import CustomError from "../utils/customError";
import * as notificationService from "./notification.service";
import { getQuote as getShipmentQuote } from "../modules/pricing";
import { LEGACY_TRUCK_TO_CATEGORY } from "../modules/pricing/types/pricing.types";
import type { QuoteResult } from "../modules/pricing/types/pricing.types";

type ShipmentStatus =
  | "pending"
  | "scheduled"
  | "matching"
  | "matching_failed"
  | "driver_assigned"
  | "in_transit"
  | "delivered"
  | "completed"
  | "cancelled";

const SHIPMENT_SELECT = {
  id: true,
  requestNo: true,
  customerUserId: true,
  cargoType: true,
  truckType: true,
  deliveryUrgency: true,
  pickupSchedule: true,
  scheduleType: true,
  scheduledAt: true,
  pickupWindowEnd: true,
  cargoDescription: true,
  weightKg: true,
  volumeM3: true,
  fragile: true,
  requiresLiftgate: true,
  contractPdfUrl: true,
  estimatedPrice: true,
  totalPrice: true,
  serviceFee: true,
  platformFee: true,
  vatAmount: true,
  distanceKm: true,
  breakdown: true,
  minimumFareApplied: true,
  currency: true,
  status: true,
  customerConfirmedAt: true,
  createdAt: true,
  updatedAt: true,
  pickupLocation: {
    select: {
      id: true,
      label: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      region: true,
      country: true,
      postalCode: true,
      latitude: true,
      longitude: true,
    },
  },
  dropoffLocation: {
    select: {
      id: true,
      label: true,
      addressLine1: true,
      addressLine2: true,
      city: true,
      region: true,
      country: true,
      postalCode: true,
      latitude: true,
      longitude: true,
    },
  },
  photos: {
    select: {
      id: true,
      imageUrl: true,
      createdAt: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  },
  trip: {
    select: {
      id: true,
      status: true,
      startedAt: true,
      completedAt: true,
      pickupConfirmedAt: true,
      deliveryConfirmedAt: true,
      assignedDriver: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          driverProfile: {
            select: {
              ratingAvg: true,
            },
          },
        },
      },
      assignedVehicle: {
        select: {
          id: true,
          plateNumber: true,
          vehicleType: true,
          brand: true,
          model: true,
          imageUrl: true,
        },
      },
      photos: {
        select: {
          id: true,
          photoType: true,
          imageUrl: true,
          createdAt: true,
        },
        orderBy: {
          createdAt: "asc",
        },
      },
    },
  },
} as const;

type ShipmentRecord = any;

type ShipmentPhotoRecord = {
  id: string;
  imageUrl: string;
  createdAt: Date;
};

const getShipmentPhotoDelegate = (
  db: any,
): any => {
  const delegate = (db as Record<string, unknown>)["shipmentPhoto"];

  if (!delegate) {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Prisma ShipmentPhoto delegate is not available. Run prisma generate and restart the server.",
    );
  }

  return delegate;
};

const toShipmentStatus = (status: string): ShipmentStatus => {
  switch (status) {
    case "pending":
    case "scheduled":
    case "matching":
    case "matching_failed":
    case "driver_assigned":
    case "in_transit":
    case "delivered":
    case "cancelled":
      return status;
    case "draft":
      return "pending";
    case "pending_matching":
    case "offered":
      return "matching";
    case "assigned":
      return "driver_assigned";
    case "completed":
      return "completed";
    default:
      return "pending";
  }
};

const toLocationView = (
  location: ShipmentRecord["pickupLocation"],
): ShipmentLocationView => ({
  id: location.id,
  label: location.label,
  addressLine1: location.addressLine1,
  addressLine2: location.addressLine2,
  city: location.city,
  region: location.region,
  country: location.country,
  postalCode: location.postalCode,
  latitude: location.latitude,
  longitude: location.longitude,
});

const toShipmentView = (shipment: ShipmentRecord): ShipmentView => {
  const tripPhotos = (shipment.trip?.photos ?? []) as Array<{
    photoType: string;
    imageUrl: string;
  }>;

  return {
    id: shipment.id,
    requestNo: shipment.requestNo,
    customerUserId: shipment.customerUserId,
    cargoType: shipment.cargoType,
    truckType: shipment.truckType,
    deliveryUrgency: shipment.deliveryUrgency,
    pickupSchedule: shipment.pickupSchedule,
    scheduleType: shipment.scheduleType,
    scheduledAt: shipment.scheduledAt,
    pickupWindowEnd: shipment.pickupWindowEnd,
    cargoDescription: shipment.cargoDescription,
    weightKg: shipment.weightKg,
    volumeM3: shipment.volumeM3,
    fragile: shipment.fragile,
    requiresLiftgate: shipment.requiresLiftgate,
    estimatedPrice: shipment.estimatedPrice,
    totalPrice: shipment.totalPrice,
    serviceFee: shipment.serviceFee,
    platformFee: shipment.platformFee ?? null,
    vatAmount: shipment.vatAmount ?? null,
    distanceKm: shipment.distanceKm ?? null,
    breakdown: shipment.breakdown ?? null,
    minimumFareApplied: shipment.minimumFareApplied ?? false,
    currency: shipment.currency,
    status: shipment.customerConfirmedAt ? "completed" : toShipmentStatus(String(shipment.status)),
    pickup: toLocationView(shipment.pickupLocation),
    destination: toLocationView(shipment.dropoffLocation),
    cargoPhotos: (shipment.photos as ShipmentPhotoRecord[]).map((photo) => ({
      id: photo.id,
      imageUrl: photo.imageUrl,
      createdAt: photo.createdAt,
    })),
    createdAt: shipment.createdAt,
    updatedAt: shipment.updatedAt,
    customerConfirmedAt: shipment.customerConfirmedAt,
    pickupConfirmedAt: shipment.trip?.pickupConfirmedAt ?? null,
    deliveryConfirmedAt: shipment.trip?.deliveryConfirmedAt ?? null,
    pickupPhotoUrls: tripPhotos
      .filter((p) => p.photoType === "pickup")
      .map((p) => p.imageUrl),
    deliveryPhotoUrls: tripPhotos
      .filter((p) => p.photoType === "delivery")
      .map((p) => p.imageUrl),
    driver: shipment.trip?.assignedDriver
      ? {
          id: shipment.trip.assignedDriver.id,
          fullName: shipment.trip.assignedDriver.fullName,
          phone: shipment.trip.assignedDriver.phone,
          ratingAvg: shipment.trip.assignedDriver.driverProfile?.ratingAvg ?? 0,
        }
      : null,
    vehicle: shipment.trip?.assignedVehicle
      ? {
          id: shipment.trip.assignedVehicle.id,
          plateNumber: shipment.trip.assignedVehicle.plateNumber,
          vehicleType: shipment.trip.assignedVehicle.vehicleType,
          brand: shipment.trip.assignedVehicle.brand,
          model: shipment.trip.assignedVehicle.model,
          imageUrl: shipment.trip.assignedVehicle.imageUrl,
        }
      : null,
    contractPdfUrl: shipment.contractPdfUrl ?? null,
    tripId: shipment.trip?.id ?? null,
  };
};

const toTrackingView = (shipment: ShipmentRecord): ShipmentTrackingView => {
  const tripPhotos = (shipment.trip?.photos ?? []) as Array<{
    photoType: string;
    imageUrl: string;
  }>;

  return {
    shipmentId: shipment.id,
    requestNo: shipment.requestNo,
    status: shipment.customerConfirmedAt ? "completed" : toShipmentStatus(String(shipment.status)),
    estimatedPrice: shipment.estimatedPrice,
    totalPrice: shipment.totalPrice,
    serviceFee: shipment.serviceFee,
    currency: shipment.currency,
    contractPdfUrl: shipment.contractPdfUrl,
    pickup: toLocationView(shipment.pickupLocation),
    destination: toLocationView(shipment.dropoffLocation),
    driver: shipment.trip?.assignedDriver
      ? {
          id: shipment.trip.assignedDriver.id,
          fullName: shipment.trip.assignedDriver.fullName,
          phone: shipment.trip.assignedDriver.phone,
          ratingAvg: shipment.trip.assignedDriver.driverProfile?.ratingAvg ?? 0,
        }
      : null,
    vehicle: shipment.trip?.assignedVehicle
      ? {
          id: shipment.trip.assignedVehicle.id,
          plateNumber: shipment.trip.assignedVehicle.plateNumber,
          vehicleType: shipment.trip.assignedVehicle.vehicleType,
          brand: shipment.trip.assignedVehicle.brand,
          model: shipment.trip.assignedVehicle.model,
          imageUrl: shipment.trip.assignedVehicle.imageUrl,
        }
      : null,
    trip: shipment.trip
      ? {
          id: shipment.trip.id,
          status: String(shipment.trip.status),
          startedAt: shipment.trip.startedAt,
          completedAt: shipment.trip.completedAt,
          pickupConfirmedAt: shipment.trip.pickupConfirmedAt,
          deliveryConfirmedAt: shipment.trip.deliveryConfirmedAt,
        }
      : null,
    pickupPhotoUrls: tripPhotos
      .filter((p) => p.photoType === "pickup")
      .map((p) => p.imageUrl),
    deliveryPhotoUrls: tripPhotos
      .filter((p) => p.photoType === "delivery")
      .map((p) => p.imageUrl),
    updatedAt: shipment.updatedAt,
  };
};

export const VAT_RATE = 0.15;

/// Platform service fee as a fraction of the base freight price.
/// Update this single constant to change the fee rate; used by
/// `estimateServiceFee` and reflected in every estimate/total.
export const SERVICE_FEE_RATE = 0.05;

/// Compute the platform service fee for a given base freight price.
export const estimateServiceFee = (basePrice: number): number =>
  Number((basePrice * SERVICE_FEE_RATE).toFixed(2));

export const estimatePrice = (input: CreateShipmentInput): number => {
  const weightComponent = (input.weightKg ?? 0) * 4.5;
  const volumeComponent = (input.volumeM3 ?? 0) * 850;
  const fragileFee = input.fragile ? 300 : 0;
  const liftgateFee = input.requiresLiftgate ? 250 : 0;
  const baseFee = 500;

  return Number(
    (
      baseFee +
      weightComponent +
      volumeComponent +
      fragileFee +
      liftgateFee
    ).toFixed(2),
  );
};

export const estimateTotalPrice = (basePrice: number): number =>
  Number(
    (
      basePrice * (1 + VAT_RATE) +
      estimateServiceFee(basePrice)
    ).toFixed(2),
  );

export const getLegacyPriceEstimate = async (input: {
  weightKg?: number | null;
  volumeM3?: number | null;
  fragile?: boolean;
  requiresLiftgate?: boolean;
  truckType?: string;
  vehicleCategory?: string;
  distanceKm?: number;
  items?: any[];
}): Promise<{
  baseFreight: number;
  taxesSurcharges: number;
  serviceFee: number;
  total: number;
  currency: string;
}> => {
  if (input.items && input.items.length > 0) {
    try {
      const quoteResult = (await getShipmentQuote({
        vehicleCategory: input.vehicleCategory,
        truckType: input.truckType as any,
        distanceKm: input.distanceKm ?? 0,
        items: input.items,
        fragile: input.fragile,
        requiresLiftgate: input.requiresLiftgate,
      })) as QuoteResult;

      const baseFreight = Number(
        (
          quoteResult.breakdown.base +
          quoteResult.breakdown.distance +
          quoteResult.breakdown.items.reduce((s: number, it: any) => s + (it.lineTotal ?? 0), 0) +
          quoteResult.breakdown.services +
          quoteResult.breakdown.adjustments +
          quoteResult.breakdown.seasonal -
          quoteResult.breakdown.discounts
        ).toFixed(2),
      );

      return {
        baseFreight,
        taxesSurcharges: quoteResult.breakdown.vat,
        serviceFee: quoteResult.breakdown.platformFee,
        total: quoteResult.breakdown.total,
        currency: "ETB",
      };
    } catch (err) {
      logger.warn({ err }, "Legacy estimate quote failed; using baseline fallback");
    }
  }

  const baseFreight = estimatePrice(input as any);
  const taxesSurcharges = Number((baseFreight * VAT_RATE).toFixed(2));
  const serviceFee = estimateServiceFee(baseFreight);

  return {
    baseFreight,
    taxesSurcharges,
    serviceFee,
    total: Number((baseFreight + taxesSurcharges + serviceFee).toFixed(2)),
    currency: "ETB",
  };
};

const buildLocationCreateInput = (location: ShipmentLocationInput) => ({
  label: location.label ?? null,
  addressLine1: location.addressLine1?.trim() || location.label?.trim() || location.city?.trim() || "N/A",
  addressLine2: location.addressLine2 ?? null,
  city: location.city ?? null,
  region: location.region ?? null,
  country: location.country || "Ethiopia",
  postalCode: location.postalCode ?? null,
  latitude: location.latitude,
  longitude: location.longitude,
});

const generateRequestNo = (): string => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const randomPart = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `SHP-${timestamp}-${randomPart}`;
};

const getShipmentRecordOrThrow = async (
  shipmentId: string,
  customerUserId: string,
): Promise<ShipmentRecord> => {
  const shipment = await prisma.freightRequest.findFirst({
    where: {
      id: shipmentId,
      customerUserId,
    },
    select: SHIPMENT_SELECT,
  });

  if (!shipment) {
    throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
  }

  return shipment;
};

const assertMinimumVolumeForShipment = async (
  payload: CreateShipmentInput,
): Promise<void> => {
  if (payload.items?.length) return;

  const requestedCode =
    payload.vehicleCategory?.trim().toUpperCase() ||
    (payload.truckType
      ? LEGACY_TRUCK_TO_CATEGORY[payload.truckType.trim().toUpperCase()]
      : undefined);
  if (!requestedCode) return;

  const vehicle = await prisma.vehicleCategory.findUnique({
    where: { code: requestedCode },
    select: {
      name: true,
      minimumVolumeM3: true,
      minimumVolumeEnforcement: true,
    },
  });

  if (
    !vehicle ||
    vehicle.minimumVolumeM3 == null ||
    vehicle.minimumVolumeEnforcement !== "BLOCK"
  ) {
    return;
  }

  const volumeM3 = payload.volumeM3 ?? 0;
  if (volumeM3 <= 0) {
    throw new CustomError(
      httpStatus.UNPROCESSABLE_ENTITY,
      `volumeM3 is required for ${vehicle.name} shipments with a minimum of ${vehicle.minimumVolumeM3} m3`,
    );
  }
  if (volumeM3 < vehicle.minimumVolumeM3) {
    throw new CustomError(
      httpStatus.UNPROCESSABLE_ENTITY,
      `${vehicle.name} requires at least ${vehicle.minimumVolumeM3} m3; current load is ${volumeM3} m3`,
    );
  }
};

const priceShipmentWithEngine = async (
  payload: CreateShipmentInput,
): Promise<QuoteResult> => {
  const result = (await getShipmentQuote({
    vehicleCategory: payload.vehicleCategory,
    truckType: payload.truckType ?? undefined,
    distanceKm: payload.distanceKm,
    items: payload.items ?? [],
    services: payload.services,
    fragile: payload.fragile,
    requiresLiftgate: payload.requiresLiftgate,
    roadCondition: payload.roadCondition,
    seasonal: payload.seasonal,
    discount: payload.discount,
    vehicleCapacityKg: payload.vehicleCapacityKg,
    vehicleCapacityM3: payload.vehicleCapacityM3,
  })) as QuoteResult;

  if (result.status !== "OK") {
    throw new CustomError(
      httpStatus.UNPROCESSABLE_ENTITY,
      result.warnings.join(" ") ||
        "The shipment cannot be priced automatically; manual review is required",
    );
  }

  return result;
};

export const createShipment = async (
  customerUserId: string,
  payload: CreateShipmentInput,
): Promise<ShipmentView> => {
  await assertMinimumVolumeForShipment(payload);

  const priced = payload.items?.length
    ? await priceShipmentWithEngine(payload)
    : null;

  const estimatedPrice = priced
    ? priced.breakdown.subtotal
    : estimatePrice(payload);
  const totalPrice = priced
    ? priced.breakdown.total
    : estimateTotalPrice(estimatedPrice);
  const serviceFee = priced
    ? priced.breakdown.platformFee
    : estimateServiceFee(estimatedPrice);

  const shipment = await prisma.$transaction(
    async (tx: any) => {
      const pickupLocation = await tx.location.create({
        data: buildLocationCreateInput(payload.pickup),
      });

      const dropoffLocation = await tx.location.create({
        data: buildLocationCreateInput(payload.destination),
      });

      const rawScheduleType = payload.scheduleType ?? "instant";
      const now = new Date();
      const withinWindow = !!payload.pickupSchedule &&
        payload.pickupSchedule.getTime() - Date.now() < config.scheduledShipment.minHours * 3600_000;
      const isScheduled = rawScheduleType === "scheduled" && !withinWindow;

      if (rawScheduleType === "scheduled" && withinWindow) {
        logger.info(
          { pickupSchedule: payload.pickupSchedule, minHours: config.scheduledShipment.minHours },
          "Scheduled pickup less than minHours — converting to instant",
        );
      }

      const scheduleType = isScheduled ? "scheduled" : "instant";
       const scheduledAt = isScheduled ? (payload.pickupSchedule ?? now) : null;
      const pickupWindowEnd = isScheduled && payload.pickupSchedule
        ? (payload.pickupWindowEnd ?? new Date(payload.pickupSchedule.getTime() + 30 * 60_000))
        : null;

      const freightRequest = await tx.freightRequest.create({
        data: {
          requestNo: generateRequestNo(),
          customerUserId,
          pickupLocationId: pickupLocation.id,
          dropoffLocationId: dropoffLocation.id,
          cargoType: payload.cargoType,
          truckType: payload.truckType ?? null,
          deliveryUrgency: payload.deliveryUrgency ?? null,
          pickupSchedule: payload.pickupSchedule ?? null,
          scheduleType,
          scheduledAt,
          pickupWindowEnd,
          cargoDescription: payload.cargoDescription ?? null,
          weightKg: payload.weightKg ?? null,
          volumeM3: payload.volumeM3 ?? null,
          fragile: payload.fragile ?? false,
          requiresLiftgate: payload.requiresLiftgate ?? false,
          estimatedPrice,
          totalPrice,
          serviceFee,
          currency: "ETB",
          status: (isScheduled ? "scheduled" : "pending") as any,
          ...(priced
            ? {
                platformFee: priced.breakdown.platformFee,
                vatAmount: priced.breakdown.vat,
                distanceKm: priced.distanceKm,
                breakdown:
                  priced.breakdown as unknown as any,
                minimumFareApplied: priced.breakdown.minimumApplied,
                pricingVersionId: priced.pricingVersionId,
                vehicleCategoryId: priced.vehicleCategory?.id ?? null,
              }
            : {}),
        },
        select: {
          id: true,
        },
      });

      if (priced && payload.items?.length) {
        await tx.freightRequestItem.createMany({
          data: payload.items.map((item, index) => {
            const line = priced.breakdown.items[index];
            return {
              freightRequestId: freightRequest.id,
              materialCategoryId: item.materialCategoryId,
              unitId: item.unitId,
              quantity: item.quantity,
              appliedRate: line?.appliedRate ?? null,
              lineTotal: line?.lineTotal ?? null,
              rateSource: (line?.rateSource ?? null) as any,
            };
          }),
        });
      }

      if (payload.cargoPhotos?.length) {
        await getShipmentPhotoDelegate(tx).createMany({
          data: payload.cargoPhotos.map((imageUrl) => ({
            freightRequestId: freightRequest.id,
            imageUrl,
          })),
        });
      }

      const createdShipment = await tx.freightRequest.findUnique({
        where: { id: freightRequest.id },
        select: SHIPMENT_SELECT,
      });

      if (!createdShipment) {
        throw new CustomError(
          httpStatus.NOT_FOUND,
          "Shipment not found after creation",
        );
      }

      return createdShipment;
    },
  );

  const shipmentView = toShipmentView(shipment);

  // Fire-and-forget PDF generation: do not block shipment creation.
  (async () => {
    try {
      const url = await generateShipmentContract(shipmentView);
      await prisma.freightRequest.update({
        where: { id: shipmentView.id },
        data: { contractPdfUrl: url },
      });
    } catch (err) {
      logger.error({ err }, "Failed to generate shipment contract PDF");
    }
  })();

  // For scheduled shipments (≥3h), enqueue emergency fallback job at T-30min
  if (shipmentView.scheduleType === "scheduled" && shipmentView.pickupSchedule) {
    try {
      const pickupTime = new Date(shipmentView.pickupSchedule).getTime();
      const runAt = pickupTime - config.scheduledShipment.emergencyFallbackHeadroomMinutes * 60 * 1000;
      if (runAt > Date.now()) {
        void enqueueScheduledMatch(shipmentView.id, runAt);
      }

      // Enqueue T-24h reminder
      const reminderAt = pickupTime - 24 * 60 * 60 * 1000;
      if (reminderAt > Date.now()) {
        void enqueueScheduledReminder(shipmentView.id, reminderAt);
      }
    } catch (err) {
      logger.error({ err }, "Failed to enqueue scheduled shipment jobs");
    }

    // Notify customer that scheduled shipment was created
    notificationService.createNotification(
      customerUserId,
      "push_title_scheduled_created",
      "push_body_scheduled_created",
      "shipment_update",
      { freightRequestId: shipmentView.id, shipmentId: shipmentView.id },
    );
  }

  return shipmentView;
};

export const listMyShipments = async (
  customerUserId: string,
  status?: string,
): Promise<ShipmentView[]> => {
  const where: any = { customerUserId };
  if (status) {
    if (status === "active") {
      where.status = { in: ["matching", "driver_assigned", "in_transit"] };
    } else {
      where.status = status;
    }
  }
  const shipments = await prisma.freightRequest.findMany({
    where,
    orderBy: {
      createdAt: "desc",
    },
    select: SHIPMENT_SELECT,
  });

  return shipments.map(toShipmentView);
};

export const getShipmentById = async (
  customerUserId: string,
  shipmentId: string,
): Promise<ShipmentView> => {
  const shipment = await getShipmentRecordOrThrow(shipmentId, customerUserId);
  return toShipmentView(shipment);
};

export const trackShipment = async (
  customerUserId: string,
  shipmentId: string,
): Promise<ShipmentTrackingView> => {
  const shipment = await getShipmentRecordOrThrow(shipmentId, customerUserId);
  return toTrackingView(shipment);
};

export const customerConfirmReceipt = async (
  customerUserId: string,
  shipmentId: string,
): Promise<ShipmentView> => {
  const shipment = await prisma.freightRequest.findFirst({
    where: { id: shipmentId, customerUserId },
      select: {
        id: true,
        status: true,
        customerConfirmedAt: true,
        estimatedPrice: true,
        trip: { select: { id: true, assignedDriverUserId: true } },
      },
  });

  if (!shipment) {
    throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
  }

  if (shipment.status !== "delivered" && shipment.status !== "completed") {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Can only confirm receipt or rate for delivered shipments",
    );
  }

  // Idempotency: reject a second confirmation so the driver is never credited twice.
  if (shipment.customerConfirmedAt) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Shipment receipt has already been confirmed",
    );
  }

  const updated = await prisma.$transaction(async (tx: any) => {
    // Atomic: only confirm if not already confirmed, closing the race between
    // concurrent requests so the driver is credited exactly once.
    const confirmResult = await tx.freightRequest.updateMany({
      where: { id: shipmentId, customerConfirmedAt: null },
      data: { customerConfirmedAt: new Date() },
    });

    if (confirmResult.count === 0) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        "Shipment receipt has already been confirmed",
      );
    }

    return tx.freightRequest.findUnique({
      where: { id: shipmentId },
      select: SHIPMENT_SELECT,
    });
  });

  // Credit the driver now that the customer has accepted the shipment and the
  // contract PDF is being generated. processDeliveryPayment is idempotent per-trip
  // and mirrors the trip-delivered trigger in trip.service, so this is a safe
  // fallback for when a payment was captured after delivery was marked. Runs after
  // the confirm commit to avoid a nested interactive transaction.
  const tripId = shipment.trip?.id;
  const driverId = shipment.trip?.assignedDriverUserId;
  const amount = shipment.estimatedPrice ?? 0;
  if (tripId && driverId && amount > 0) {
    try {
      const { processDeliveryPayment } = await import("./payment.service");
      await processDeliveryPayment(tripId, driverId, amount);
    } catch (err) {
      logger.error({ err, tripId }, "Failed to process payout on customer confirm");
    }
  }

  let view = toShipmentView(updated);

  // Emit socket event so all sessions see the completed status in real-time
  try {
    const io = getIO();
    io.to(shipmentRoom(shipmentId)).emit("tripStatusUpdate", {
      tripId: shipment.trip?.id,
      status: "completed",
    });
    if (shipment.trip?.assignedDriverUserId) {
      io.to(`driver:${shipment.trip.assignedDriverUserId}`).emit("tripStatusUpdate", {
        tripId: shipment.trip.id,
        status: "completed",
      });
    }
  } catch (_) {
    // Socket emission is non-critical
  }
  try {
    const url = await generateShipmentContract(view);
    const finalUpdated = await prisma.freightRequest.update({
      where: { id: shipmentId },
      data: { contractPdfUrl: url },
      select: SHIPMENT_SELECT,
    });
    view = toShipmentView(finalUpdated);
  } catch (err) {
    logger.error({ err }, "Failed to generate final contract PDF on customer confirm");
  }

  if (shipment.trip?.assignedDriverUserId) {
    notificationService.createNotification(
      shipment.trip.assignedDriverUserId,
      "push_title_receipt_confirmed",
      "push_body_receipt_confirmed",
      "shipment_update",
      { shipmentId, freightRequestId: shipmentId, route: "/delivery-pending-confirmation", tripId: updated.trip?.id ?? shipment.trip.id },
    );
  }

  return view;
};

export const submitRating = async (
  customerUserId: string,
  shipmentId: string,
  input: SubmitRatingInput,
): Promise<void> => {
  const shipment = await prisma.freightRequest.findFirst({
    where: { id: shipmentId, customerUserId },
    select: {
      id: true,
      status: true,
      trip: {
        select: {
          id: true,
          assignedDriverUserId: true,
        },
      },
    },
  });

  if (!shipment) {
    throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
  }

  if (!shipment.trip) {
    throw new CustomError(httpStatus.BAD_REQUEST, "No trip associated with this shipment");
  }

  if (shipment.status !== "delivered" && shipment.status !== "completed") {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      "Can only rate delivered or completed shipments",
    );
  }

  const driverUserId = shipment.trip.assignedDriverUserId;
  if (!driverUserId) {
    throw new CustomError(httpStatus.BAD_REQUEST, "No driver assigned to this trip");
  }

  const existingReview = await prisma.review.findFirst({
    where: { tripId: shipment.trip.id, reviewerUserId: customerUserId },
    select: { id: true },
  });

  if (existingReview) {
    throw new CustomError(httpStatus.CONFLICT, "You have already reviewed this shipment");
  }

  const avgRating = Math.round(
    (input.overallRating + input.punctualityRating + input.cargoSafetyRating) / 3,
  );

  await prisma.$transaction(async (tx: any) => {
    await tx.review.create({
      data: {
        tripId: shipment.trip!.id,
        reviewerUserId: customerUserId,
        reviewedUserId: driverUserId,
        rating: avgRating,
        reviewText: input.feedback ?? null,
      },
    });

    const aggregate = await tx.review.aggregate({
      where: { reviewedUserId: driverUserId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await tx.driverProfile.update({
      where: { userId: driverUserId },
      data: {
        ratingAvg: aggregate._avg.rating ?? 0,
        ratingCount: aggregate._count.rating,
      },
    });
  });

  notificationService.createNotification(
    driverUserId,
    "push_title_new_rating",
    "push_body_new_rating",
    "rating",
    { shipmentId, tripId: shipment.trip!.id, rating: String(avgRating) },
  );
};

export const getShipmentContractUrl = async (
  customerUserId: string,
  shipmentId: string,
): Promise<string | null> => {
  const shipment = await prisma.freightRequest.findFirst({
    where: { id: shipmentId, customerUserId },
    select: { contractPdfUrl: true },
  });
  if (!shipment)
    throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");
  return shipment.contractPdfUrl ?? null;
};

export const getShipmentContractPresigned = async (
  customerUserId: string,
  shipmentId: string,
): Promise<string> => {
  const shipment = await prisma.freightRequest.findFirst({
    where: { id: shipmentId, customerUserId },
    select: { id: true },
  });

  if (!shipment)
    throw new CustomError(httpStatus.NOT_FOUND, "Shipment not found");

  const record = await (prisma as any).contractPdf.findFirst({
    where: { freightRequestId: shipmentId },
    orderBy: { createdAt: "desc" },
  });
  if (!record)
    throw new CustomError(httpStatus.NOT_FOUND, "Contract PDF not found");

  const s3conf = config.contracts.s3 || {};
  if (s3conf.endpoint && s3conf.bucket) {
    // attempt to create presigned url if S3 configured
    try {
      return await s3Service.presignGetObject(record.bucket, record.key, 60);
    } catch (err) {
      console.error("Failed to presign S3 object:", err);
    }
  }

  // fallback to stored URL
  return record.url;
};

export const getActiveShipmentCount = async (userId: string): Promise<number> => {
  return prisma.freightRequest.count({
    where: {
      customerUserId: userId,
      status: { in: ["driver_assigned", "in_transit"] },
    },
  });
};
