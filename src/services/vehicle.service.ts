import httpStatus from "http-status";

import prisma from "../config/prisma";
import { syncDriverEligibility } from "./driver.service";
import type {
  CreateVehicleInput,
  UpdateVehicleInput,
  UpdateVehicleStatusInput,
  VehicleView,
} from "../types";
import CustomError from "../utils/customError";

const VEHICLE_SELECT = {
  id: true,
  organizationId: true,
  ownerUserId: true,
  plateNumber: true,
  vin: true,
  imageUrl: true,
  documents: {
    select: {
      type: true,
      fileUrl: true,
      status: true,
    },
  },
  vehicleType: true,
  vehicleCategoryId: true,
  brand: true,
  model: true,
  year: true,
  capacityKg: true,
  capacityM3: true,
  status: true,
  currentDriverUserId: true,
  createdAt: true,
  updatedAt: true,
} as const;

// Derive type from the prisma instance — avoids importing the `Prisma` namespace
// which doesn't resolve correctly under ts-node with Prisma 7's exports map.
const _vehicleQuery = (id: string) =>
  prisma.vehicle.findFirst({ where: { id }, select: VEHICLE_SELECT });

type VehicleRecord = NonNullable<Awaited<ReturnType<typeof _vehicleQuery>>>;

type VehicleDocumentRecord = {
  type: "insurance" | "ownership" | "registration" | "inspection";
  fileUrl: string;
  status: string;
};

const getVehicleDocumentUrl = (
  documents: VehicleDocumentRecord[],
  type: "ownership" | "insurance",
): string | null => {
  const document = documents.find((item) => item.type === type);
  return document ? document.fileUrl : null;
};

const toVehicleView = (vehicle: VehicleRecord): VehicleView => ({
  id: vehicle.id,
  organizationId: vehicle.organizationId,
  ownerUserId: vehicle.ownerUserId,
  plateNumber: vehicle.plateNumber,
  vin: vehicle.vin,
  imageUrl: vehicle.imageUrl,
  ownershipFileUrl: getVehicleDocumentUrl(vehicle.documents, "ownership"),
  insuranceFileUrl: getVehicleDocumentUrl(vehicle.documents, "insurance"),
  vehicleType: vehicle.vehicleType,
  vehicleCategoryId: vehicle.vehicleCategoryId ?? null,
  brand: vehicle.brand,
  model: vehicle.model,
  year: vehicle.year,
  capacityKg: vehicle.capacityKg,
  capacityM3: vehicle.capacityM3,
  status: vehicle.status,
  currentDriverUserId: vehicle.currentDriverUserId,
  createdAt: vehicle.createdAt,
  updatedAt: vehicle.updatedAt,
});

const getVehicleDocumentDelegate = (db: any): any => {
  const delegate = (db as Record<string, unknown>)["vehicleDocument"];

  if (!delegate) {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Prisma VehicleDocument delegate is not available. Run prisma generate and restart the server.",
    );
  }

  return delegate;
};

const upsertVehicleDocument = async (
  db: any,
  vehicleId: string,
  type: "ownership" | "insurance",
  fileUrl?: string | null,
): Promise<void> => {
  if (fileUrl === undefined) {
    return;
  }

  const delegate = getVehicleDocumentDelegate(db);

  await delegate.deleteMany({
    where: {
      vehicleId,
      type,
    },
  });

  if (fileUrl === null) {
    return;
  }

  await delegate.create({
    data: {
      vehicleId,
      type,
      fileUrl,
      status: "pending",
    },
  });
};

const assertOrganizationExists = async (organizationId: string): Promise<void> => {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });

  if (!organization) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Organization not found");
  }
};

const assertDriverExists = async (driverUserId: string): Promise<void> => {
  const driverProfile = await prisma.driverProfile.findUnique({
    where: { userId: driverUserId },
    select: { userId: true },
  });

  if (!driverProfile) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Driver profile not found");
  }
};

const getOwnedVehicleOrThrow = async (
  vehicleId: string,
  ownerUserId: string,
  db: any = prisma,
): Promise<VehicleRecord> => {
  const vehicle = await db.vehicle.findFirst({
    where: {
      id: vehicleId,
      ownerUserId,
    },
    select: VEHICLE_SELECT,
  });

  if (!vehicle) {
    throw new CustomError(httpStatus.NOT_FOUND, "Vehicle not found");
  }

  return vehicle;
};

export const createVehicle = async (
  ownerUserId: string,
  payload: CreateVehicleInput,
): Promise<VehicleView> => {
  if (payload.organizationId) {
    await assertOrganizationExists(payload.organizationId);
  }

  if (payload.currentDriverUserId) {
    await assertDriverExists(payload.currentDriverUserId);
  }

  const CATEGORY_TO_LEGACY: Record<string, string> = {
    PICKUP: "PICKUP",
    VAN: "MINI_TRUCK",
    ISUZU: "MEDIUM_TRUCK",
    SINO_TRUCK: "HEAVY_TRUCK",
  };

  let vehicleType = payload.vehicleType;
  const vehicleCategoryId = payload.vehicleCategoryId ?? null;

  if (!vehicleType && vehicleCategoryId) {
    const category = await prisma.vehicleCategory.findUnique({
      where: { id: vehicleCategoryId },
    });
    if (!category) {
      throw new CustomError(httpStatus.BAD_REQUEST, "Unknown vehicle category");
    }
    const mapped = CATEGORY_TO_LEGACY[category.code];
    if (!mapped) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `No legacy vehicle type for category ${category.code}`,
      );
    }
    vehicleType = mapped as any;
  }

  if (!vehicleType) {
    throw new CustomError(httpStatus.BAD_REQUEST, "vehicleType is required");
  }

  const vehicle = await prisma.$transaction(async (tx: any) => {
    const createdVehicle = await tx.vehicle.create({
      data: {
        organizationId: payload.organizationId ?? null,
        ownerUserId,
        plateNumber: payload.plateNumber,
        vin: payload.vin ?? null,
        imageUrl: payload.imageUrl ?? null,
        vehicleType,
        vehicleCategoryId,
        brand: payload.brand ?? null,
        model: payload.model ?? null,
        year: payload.year ?? null,
        capacityKg: payload.capacityKg,
        capacityM3: payload.capacityM3 ?? null,
        currentDriverUserId: payload.currentDriverUserId ?? null,
      },
      select: {
        id: true,
      },
    });

    await upsertVehicleDocument(
      tx,
      createdVehicle.id,
      "ownership",
      payload.ownershipFileUrl,
    );
    await upsertVehicleDocument(
      tx,
      createdVehicle.id,
      "insurance",
      payload.insuranceFileUrl,
    );

    await tx.driverProfile.updateMany({
      where: { userId: ownerUserId, activeVehicleId: null },
      data: { activeVehicleId: createdVehicle.id },
    });

    await syncDriverEligibility(ownerUserId, tx);

    return getOwnedVehicleOrThrow(createdVehicle.id, ownerUserId, tx);
  });

  return toVehicleView(vehicle);
};

export const listMyVehicles = async (
  ownerUserId: string,
): Promise<VehicleView[]> => {
  const vehicles = await prisma.vehicle.findMany({
    where: {
      ownerUserId,
    },
    orderBy: {
      createdAt: "desc",
    },
    select: VEHICLE_SELECT,
  });

  return vehicles.map(toVehicleView);
};

export const getVehicleById = async (
  ownerUserId: string,
  vehicleId: string,
): Promise<VehicleView> => {
  const vehicle = await getOwnedVehicleOrThrow(vehicleId, ownerUserId);
  return toVehicleView(vehicle);
};

export const updateVehicle = async (
  ownerUserId: string,
  vehicleId: string,
  payload: UpdateVehicleInput,
): Promise<VehicleView> => {
  if (payload.organizationId) {
    await assertOrganizationExists(payload.organizationId);
  }

  if (payload.currentDriverUserId) {
    await assertDriverExists(payload.currentDriverUserId);
  }

  const vehicle = await prisma.$transaction(async (tx: any) => {
    await getOwnedVehicleOrThrow(vehicleId, ownerUserId, tx);

    await tx.vehicle.update({
      where: { id: vehicleId },
      data: {
        organizationId:
          payload.organizationId !== undefined ? payload.organizationId : undefined,
        plateNumber: payload.plateNumber,
        vin: payload.vin !== undefined ? payload.vin : undefined,
        imageUrl: payload.imageUrl !== undefined ? payload.imageUrl : undefined,
        vehicleType: payload.vehicleType,
        vehicleCategoryId:
          payload.vehicleCategoryId !== undefined
            ? payload.vehicleCategoryId
            : undefined,
        brand: payload.brand !== undefined ? payload.brand : undefined,
        model: payload.model !== undefined ? payload.model : undefined,
        year: payload.year !== undefined ? payload.year : undefined,
        capacityKg:
          payload.capacityKg !== undefined ? payload.capacityKg : undefined,
        capacityM3:
          payload.capacityM3 !== undefined ? payload.capacityM3 : undefined,
        status: payload.status,
        currentDriverUserId:
          payload.currentDriverUserId !== undefined
            ? payload.currentDriverUserId
            : undefined,
      },
      select: {
        id: true,
      },
    });

    await upsertVehicleDocument(
      tx,
      vehicleId,
      "ownership",
      payload.ownershipFileUrl,
    );
    await upsertVehicleDocument(
      tx,
      vehicleId,
      "insurance",
      payload.insuranceFileUrl,
    );

    return getOwnedVehicleOrThrow(vehicleId, ownerUserId, tx);
  });

  return toVehicleView(vehicle);
};

export const updateVehicleStatus = async (
  ownerUserId: string,
  vehicleId: string,
  payload: UpdateVehicleStatusInput,
): Promise<VehicleView> => {
  return updateVehicle(ownerUserId, vehicleId, payload);
};

export const deleteVehicle = async (
  ownerUserId: string,
  vehicleId: string,
): Promise<{ deleted: true; vehicleId: string }> => {
  await getOwnedVehicleOrThrow(vehicleId, ownerUserId);

  await prisma.$transaction(async (tx: typeof prisma) => {
    await tx.driverProfile.updateMany({
      where: { activeVehicleId: vehicleId },
      data: { activeVehicleId: null },
    });

    await tx.vehicle.delete({
      where: { id: vehicleId },
    });
  });

  return {
    deleted: true,
    vehicleId,
  };
};
