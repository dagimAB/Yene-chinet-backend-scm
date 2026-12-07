import bcrypt from "bcrypt";
import httpStatus from "http-status";
import prisma from "../config/prisma";
import CustomError from "../utils/customError";
import { generateAuthTokens, revokeToken } from "./token.service";
import * as fcmService from "./fcm.service";
import { syncDriverEligibility } from "./driver.service";
import logger from "../config/logger";
import { geolocationService } from "../modules/driver-matching-engine/services/geo";
import { LOCATION_STALE_THRESHOLD_MILLISECONDS } from "../modules/driver-matching-engine/config/scoring.config";
import { ACTIVE_TRIP_STATUSES, type TripStatus } from "../types";
import { socketEmitters } from "../modules/driver-matching-engine/sockets/matching.socket";

export interface PaginationQuery {
  page?: number;
  limit?: number;
}

export interface PaginatedResult<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

const getPaginationMeta = (total: number, page = 1, limit = 20) => ({
  total,
  page,
  limit,
  totalPages: Math.ceil(total / (limit || 1)) || 1,
});

export const logAdminAudit = async (
  adminUserId: string,
  action: string,
  targetType?: string,
  targetId?: string,
  metadata?: any,
): Promise<void> => {
  try {
    await prisma.adminAuditLog.create({
      data: {
        adminUserId,
        action,
        targetType: targetType || null,
        targetId: targetId || null,
        metadata: metadata ? metadata : undefined,
      },
    });
  } catch (err) {
    logger.error({ err, adminUserId, action }, "Failed to create AdminAuditLog");
  }
};

/* ==========================================================================
   MODULE 1: Foundation & Authentication
   ========================================================================== */

export const adminLogin = async (payload: {
  email: string;
  password: string;
}) => {
  const admin = await prisma.user.findFirst({
    where: {
      email: payload.email,
      role: "admin",
      deletedAt: null,
    },
  });

  if (!admin) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid admin credentials");
  }

  const isPasswordValid = await bcrypt.compare(payload.password, admin.passwordHash);
  if (!isPasswordValid) {
    throw new CustomError(httpStatus.UNAUTHORIZED, "Invalid admin credentials");
  }

  if (admin.status === "suspended") {
    throw new CustomError(httpStatus.FORBIDDEN, "Admin account is suspended");
  }

  await prisma.user.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });

  const tokens = await generateAuthTokens(admin.id);
  await logAdminAudit(admin.id, "ADMIN_LOGIN", "User", admin.id);

  return {
    user: {
      id: admin.id,
      fullName: admin.fullName,
      email: admin.email,
      phone: admin.phone,
      role: admin.role,
      status: admin.status,
    },
    tokens,
  };
};

export const adminLogout = async (refreshToken?: string, adminUserId?: string) => {
  if (refreshToken) {
    await revokeToken(refreshToken);
  }
  if (adminUserId) {
    await logAdminAudit(adminUserId, "ADMIN_LOGOUT", "User", adminUserId);
  }
  return { loggedOut: true };
};

/* ==========================================================================
   MODULE 2: Core User & Organization Management
   ========================================================================== */

export const getUsers = async (query: {
  page?: number;
  limit?: number;
  role?: string;
  status?: string;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    deletedAt: null,
    ...(query.role ? { role: query.role as any } : {}),
    ...(query.status ? { status: query.status as any } : {}),
    ...(query.search
      ? {
          OR: [
            { email: { contains: query.search, mode: "insensitive" } },
            { phone: { contains: query.search } },
            { fullName: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        role: true,
        status: true,
        profileImageUrl: true,
        lastLoginAt: true,
        createdAt: true,
        updatedAt: true,
        walletAccount: {
          select: { id: true, balance: true, currency: true },
        },
        customerProfile: true,
        driverProfile: true,
        companyProfile: true,
      },
    }),
  ]);

  return {
    data: users,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getUserById = async (id: string) => {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    include: {
      walletAccount: true,
      customerProfile: { include: { defaultLocation: true } },
      driverProfile: { include: { activeVehicle: true, organization: true } },
      companyProfile: true,
      addressLocation: true,
      documents: true,
    },
  });

  if (!user) {
    throw new CustomError(httpStatus.NOT_FOUND, "User not found");
  }

  const { passwordHash: _, ...safeUser } = user;
  return safeUser;
};

export const updateUserStatus = async (
  id: string,
  status: any,
  adminUserId: string,
) => {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
  });

  if (!user) {
    throw new CustomError(httpStatus.NOT_FOUND, "User not found");
  }

  const updatedUser = await prisma.user.update({
    where: { id },
    data: { status },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      role: true,
      status: true,
      updatedAt: true,
    },
  });

  await logAdminAudit(adminUserId, "UPDATE_USER_STATUS", "User", id, {
    previousStatus: user.status,
    newStatus: status,
  });

  return updatedUser;
};

export const getCustomers = async (query: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    deletedAt: null,
    OR: [
      { role: "customer" },
      { customerProfile: { isNot: null } },
    ],
    ...(query.search
      ? {
          OR: [
            { email: { contains: query.search, mode: "insensitive" } },
            { phone: { contains: query.search } },
            { fullName: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, customers] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        role: true,
        status: true,
        profileImageUrl: true,
        createdAt: true,
        customerProfile: { include: { defaultLocation: true } },
        walletAccount: { select: { balance: true, currency: true } },
        _count: { select: { freightRequests: true } },
      },
    }),
  ]);

  return {
    data: customers,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getCustomerRequests = async (
  customerId: string,
  query: { page?: number; limit?: number; status?: string },
): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    customerUserId: customerId,
    ...(query.status ? { status: query.status as any } : {}),
  };

  const [total, requests] = await Promise.all([
    prisma.freightRequest.count({ where }),
    prisma.freightRequest.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        pickupLocation: true,
        dropoffLocation: true,
        trip: true,
      },
    }),
  ]);

  return {
    data: requests,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getOrganizations = async (query: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = query.search
    ? { name: { contains: query.search, mode: "insensitive" } }
    : {};

  const [total, organizations] = await Promise.all([
    prisma.organization.count({ where }),
    prisma.organization.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        createdBy: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
        _count: {
          select: { driverProfiles: true, vehicles: true, members: true },
        },
      },
    }),
  ]);

  return {
    data: organizations,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getOrganizationById = async (id: string) => {
  const org = await prisma.organization.findUnique({
    where: { id },
    include: {
      createdBy: {
        select: { id: true, fullName: true, email: true, phone: true },
      },
      driverProfiles: {
        include: {
          user: {
            select: { id: true, fullName: true, email: true, phone: true, status: true },
          },
          activeVehicle: true,
        },
      },
      vehicles: true,
      members: {
        include: {
          user: {
            select: { id: true, fullName: true, email: true, phone: true },
          },
        },
      },
    },
  });

  if (!org) {
    throw new CustomError(httpStatus.NOT_FOUND, "Organization not found");
  }

  return org;
};

export const getCompanies = async (query: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = query.search
    ? {
        OR: [
          { companyName: { contains: query.search, mode: "insensitive" } },
          { tinNumber: { contains: query.search } },
          { user: { fullName: { contains: query.search, mode: "insensitive" } } },
        ],
      }
    : {};

  const [total, companies] = await Promise.all([
    prisma.companyProfile.count({ where }),
    prisma.companyProfile.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            role: true,
            status: true,
            createdAt: true,
          },
        },
      },
    }),
  ]);

  return {
    data: companies,
    meta: getPaginationMeta(total, page, limit),
  };
};

/* ==========================================================================
   MODULE 3: Driver & Fleet Operations
   ========================================================================== */

const parseBooleanQuery = (val: any): boolean | undefined => {
  if (val === true || val === "true") return true;
  if (val === false || val === "false") return false;
  return undefined;
};

export const getDrivers = async (query: {
  page?: number;
  limit?: number;
  approvalStatus?: any;
  onlineStatus?: any;
  isEligibleForMatching?: any;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const onlineStatus = parseBooleanQuery(query.onlineStatus);
  const isEligibleForMatching = parseBooleanQuery(query.isEligibleForMatching);

  const where: any = {
    ...(query.approvalStatus ? { approvalStatus: query.approvalStatus } : {}),
    ...(onlineStatus !== undefined ? { onlineStatus } : {}),
    ...(isEligibleForMatching !== undefined ? { isEligibleForMatching } : {}),
    ...(query.search
      ? {
          user: {
            OR: [
              { fullName: { contains: query.search, mode: "insensitive" } },
              { phone: { contains: query.search } },
              { email: { contains: query.search, mode: "insensitive" } },
            ],
          },
        }
      : {}),
  };

  const [total, drivers] = await Promise.all([
    prisma.driverProfile.count({ where }),
    prisma.driverProfile.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            status: true,
            profileImageUrl: true,
            createdAt: true,
            walletAccount: { select: { balance: true, currency: true } },
          },
        },
        activeVehicle: true,
        organization: true,
      },
    }),
  ]);

  return {
    data: drivers,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getLiveFleet = async (): Promise<
  { driverId: string; lat: number; lng: number; isOnline: boolean; activeTripId: string | null; updatedAt: string }[]
> => {
  type FleetPosition = { lat: number; lng: number; timestamp: number; isOnline: boolean };
  const byDriver = new Map<string, FleetPosition>();

  // `getFleetSnapshot` only reads the `driver:online` set, so every entry it
  // returns is online by construction.
  for (const position of await geolocationService.getFleetSnapshot()) {
    byDriver.set(position.driverUserId, {
      lat: position.latitude,
      lng: position.longitude,
      timestamp: position.timestamp,
      isOnline: true,
    });
  }

  const activeTrips = await prisma.trip.findMany({
    where: { status: { in: ACTIVE_TRIP_STATUSES } },
    select: { id: true, assignedDriverUserId: true },
  });

  const activeTripByDriver = new Map<string, string>();
  for (const trip of activeTrips) {
    if (trip.assignedDriverUserId) activeTripByDriver.set(trip.assignedDriverUserId, trip.id);
  }

  // A driver mid-trip can drop out of the online set (app reported offline)
  // while still broadcasting GPS, so backfill any trip driver the online
  // snapshot did not cover from their last stored position.
  await Promise.all(
    [...activeTripByDriver.keys()]
      .filter((driverId) => !byDriver.has(driverId))
      .map(async (driverId) => {
        const snapshot = await geolocationService.getLatestLocation(driverId);
        if (!snapshot) return;
        if (Date.now() - snapshot.timestamp > LOCATION_STALE_THRESHOLD_MILLISECONDS) return;
        byDriver.set(driverId, {
          lat: snapshot.latitude,
          lng: snapshot.longitude,
          timestamp: snapshot.timestamp,
          isOnline: false,
        });
      }),
  );

  return [...byDriver.entries()].map(([driverId, position]) => ({
    driverId,
    lat: position.lat,
    lng: position.lng,
    isOnline: position.isOnline,
    activeTripId: activeTripByDriver.get(driverId) ?? null,
    updatedAt: new Date(position.timestamp).toISOString(),
  }));
};

export const getDriverById = async (driverUserId: string) => {
  const driver = await prisma.driverProfile.findUnique({
    where: { userId: driverUserId },
    include: {
      user: {
        include: {
          walletAccount: true,
          documents: true,
          vehiclesDriving: true,
        },
      },
      activeVehicle: { include: { documents: true } },
      organization: true,
    },
  });

  if (!driver) {
    throw new CustomError(httpStatus.NOT_FOUND, "Driver profile not found");
  }

  return driver;
};

export const updateDriver = async (
  driverUserId: string,
  data: {
    isEligibleForMatching?: boolean;
    penaltyBalance?: number;
    organizationId?: string | null;
    approvalStatus?: any;
  },
  adminUserId: string,
) => {
  const driver = await prisma.driverProfile.findUnique({
    where: { userId: driverUserId },
  });

  if (!driver) {
    throw new CustomError(httpStatus.NOT_FOUND, "Driver profile not found");
  }

  const updatedDriver = await prisma.driverProfile.update({
    where: { userId: driverUserId },
    data: {
      ...(data.isEligibleForMatching !== undefined
        ? { isEligibleForMatching: data.isEligibleForMatching }
        : {}),
      ...(data.penaltyBalance !== undefined
        ? { penaltyBalance: data.penaltyBalance }
        : {}),
      ...(data.organizationId !== undefined
        ? { organizationId: data.organizationId }
        : {}),
      ...(data.approvalStatus !== undefined
        ? { approvalStatus: data.approvalStatus }
        : {}),
    },
    include: {
      user: {
        select: { id: true, fullName: true, phone: true, email: true, status: true },
      },
      activeVehicle: true,
      organization: true,
    },
  });

  await logAdminAudit(adminUserId, "UPDATE_DRIVER_PROFILE", "DriverProfile", driverUserId, {
    changes: data,
  });

  return updatedDriver;
};

export const getDriverAnalytics = async (driverUserId: string) => {
  const driver = await prisma.driverProfile.findUnique({
    where: { userId: driverUserId },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          walletAccount: true,
        },
      },
    },
  });

  if (!driver) {
    throw new CustomError(httpStatus.NOT_FOUND, "Driver profile not found");
  }

  const [completedTrips, cancelledTrips, earningsAggregate] = await Promise.all([
    prisma.trip.count({
      where: { assignedDriverUserId: driverUserId, status: "delivered" },
    }),
    prisma.trip.count({
      where: { assignedDriverUserId: driverUserId, status: "cancelled" },
    }),
    driver.user.walletAccount
      ? prisma.transaction.aggregate({
          where: {
            walletId: driver.user.walletAccount.id,
            type: "credit",
            category: "trip_earning",
          },
          _sum: { amount: true },
        })
      : { _sum: { amount: 0 } },
  ]);

  const acceptanceRate =
    driver.totalOfferedJobs > 0
      ? Number(((driver.acceptedJobs / driver.totalOfferedJobs) * 100).toFixed(1))
      : 0;

  return {
    driverUserId,
    driverName: driver.user.fullName,
    ratingAvg: driver.ratingAvg,
    ratingCount: driver.ratingCount,
    penaltyBalance: driver.penaltyBalance,
    isEligibleForMatching: driver.isEligibleForMatching,
    approvalStatus: driver.approvalStatus,
    onlineStatus: driver.onlineStatus,
    activeDispute: driver.activeDispute,
    completedTrips,
    cancelledTrips,
    totalOfferedJobs: driver.totalOfferedJobs,
    acceptedJobs: driver.acceptedJobs,
    acceptanceRate,
    totalEarnings: earningsAggregate._sum.amount || 0,
    walletBalance: driver.user.walletAccount?.balance || 0,
  };
};

/* ==========================================================================
   MODULE 4: KYC & Document Verification
   ========================================================================== */

export const getUserDocuments = async (query: {
  page?: number;
  limit?: number;
  status?: any;
  type?: any;
  userId?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.userId ? { userId: query.userId } : {}),
  };

  const [total, documents] = await Promise.all([
    prisma.userDocument.count({ where }),
    prisma.userDocument.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            role: true,
            status: true,
            driverProfile: {
              select: { approvalStatus: true, nationalIdNumber: true, licenseNumber: true },
            },
          },
        },
      },
    }),
  ]);

  return {
    data: documents,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const reviewUserDocument = async (
  documentId: string,
  data: { status: any; rejectionReason?: string },
  adminUserId: string,
) => {
  const document = await prisma.userDocument.findUnique({
    where: { id: documentId },
    include: { user: { include: { driverProfile: true } } },
  });

  if (!document) {
    throw new CustomError(httpStatus.NOT_FOUND, "User document not found");
  }

  const updatedDocument = await prisma.$transaction(async (tx: any) => {
    const doc = await tx.userDocument.update({
      where: { id: documentId },
      data: {
        status: data.status,
        rejectionReason: data.status === "rejected" ? data.rejectionReason || "Document rejected" : null,
      },
    });

    const profile = document.user.driverProfile;
    if (profile) {
      if (data.status === "approved") {
        const notApprovedCount = await tx.userDocument.count({
          where: {
            userId: document.userId,
            status: { not: "approved" },
            id: { not: documentId },
          },
        });

        // Finalize verification only when EVERY user document is approved —
        // a rejected doc must block verification until it is re-submitted.
        if (notApprovedCount === 0 && profile.approvalStatus !== "verified") {
          await tx.driverProfile.update({
            where: { userId: document.userId },
            data: { approvalStatus: "verified" },
          });
          await tx.user.update({
            where: { id: document.userId },
            data: { status: "verified" },
          });
        }
      } else if (data.status === "rejected") {
        await tx.driverProfile.update({
          where: { userId: document.userId },
          data: { approvalStatus: "rejected" },
        });
      } else if (data.status === "pending" && profile.approvalStatus === "rejected") {
        // Re-opening a rejected document puts the driver back in the review queue.
        await tx.driverProfile.update({
          where: { userId: document.userId },
          data: { approvalStatus: "pending" },
        });
      }
    }

    return doc;
  });

  if (document.user.driverProfile) {
    // Recompute matching eligibility from the combined user + vehicle document state.
    await syncDriverEligibility(document.userId);
  }

  await logAdminAudit(adminUserId, "REVIEW_USER_DOCUMENT", "UserDocument", documentId, {
    status: data.status,
    userId: document.userId,
    rejectionReason: data.rejectionReason,
  });

  return updatedDocument;
};

export const getVehicleDocuments = async (query: {
  page?: number;
  limit?: number;
  status?: any;
  type?: any;
  vehicleId?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.type ? { type: query.type } : {}),
    ...(query.vehicleId ? { vehicleId: query.vehicleId } : {}),
  };

  if (query.status === "expired") {
    where.OR = [{ status: "expired" }, { status: "approved", expiresAt: { lt: new Date() } }];
  } else if (query.status) {
    where.status = query.status;
  }

  const [total, documents] = await Promise.all([
    prisma.vehicleDocument.count({ where }),
    prisma.vehicleDocument.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        vehicle: {
          include: {
            owner: { select: { id: true, fullName: true, phone: true, email: true } },
            currentDriver: { select: { id: true, fullName: true, phone: true, email: true } },
          },
        },
      },
    }),
  ]);

  return {
    data: documents,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const reviewVehicleDocument = async (
  documentId: string,
  data: { status: any; expiresAt?: string | null; rejectionReason?: string },
  adminUserId: string,
) => {
  const document = await prisma.vehicleDocument.findUnique({
    where: { id: documentId },
    include: {
      vehicle: {
        select: { ownerUserId: true, currentDriverUserId: true },
      },
    },
  });

  if (!document) {
    throw new CustomError(httpStatus.NOT_FOUND, "Vehicle document not found");
  }

  const driverIds = [document.vehicle.ownerUserId, document.vehicle.currentDriverUserId]
    .filter((id: string | null | undefined): id is string => Boolean(id));
  const uniqueDriverIds = [...new Set(driverIds)];

  const updatedDocument = await prisma.$transaction(async (tx: any) => {
    const doc = await tx.vehicleDocument.update({
      where: { id: documentId },
      data: {
        status: data.status,
        rejectionReason: data.status === "rejected" ? data.rejectionReason || "Document rejected" : null,
        ...(data.expiresAt !== undefined
          ? { expiresAt: data.expiresAt ? new Date(data.expiresAt) : null }
          : {}),
      },
    });

    for (const driverId of uniqueDriverIds) {
      if (data.status === "rejected") {
        const profile = await tx.driverProfile.findUnique({
          where: { userId: driverId },
          select: { approvalStatus: true },
        });
        if (profile?.approvalStatus === "verified") {
          await tx.driverProfile.update({
            where: { userId: driverId },
            data: { approvalStatus: "rejected" },
          });
        }
      } else if (data.status === "pending") {
        // Re-opening a rejected vehicle document re-enters the review queue.
        await tx.driverProfile.updateMany({
          where: { userId: driverId, approvalStatus: "rejected" },
          data: { approvalStatus: "pending" },
        });
      }
    }

    return doc;
  });

  for (const driverId of uniqueDriverIds) {
    await syncDriverEligibility(driverId);
  }

  await logAdminAudit(adminUserId, "REVIEW_VEHICLE_DOCUMENT", "VehicleDocument", documentId, {
    status: data.status,
    vehicleId: document.vehicleId,
    expiresAt: data.expiresAt,
    rejectionReason: data.rejectionReason,
  });

  return updatedDocument;
};

/* ==========================================================================
   MODULE 5: Vehicle Management & Fleet
   ========================================================================== */

export const getVehicles = async (query: {
  page?: number;
  limit?: number;
  vehicleType?: any;
  status?: any;
  organizationId?: string;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.vehicleType ? { vehicleType: query.vehicleType } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.organizationId ? { organizationId: query.organizationId } : {}),
    ...(query.search
      ? {
          OR: [
            { plateNumber: { contains: query.search, mode: "insensitive" } },
            { brand: { contains: query.search, mode: "insensitive" } },
            { model: { contains: query.search, mode: "insensitive" } },
            { vin: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, vehicles] = await Promise.all([
    prisma.vehicle.count({ where }),
    prisma.vehicle.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        owner: { select: { id: true, fullName: true, phone: true, email: true } },
        currentDriver: { select: { id: true, fullName: true, phone: true, email: true } },
        organization: true,
        documents: true,
      },
    }),
  ]);

  return {
    data: vehicles,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getVehicleById = async (id: string) => {
  const vehicle = await prisma.vehicle.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, fullName: true, phone: true, email: true } },
      currentDriver: { select: { id: true, fullName: true, phone: true, email: true } },
      organization: true,
      documents: true,
      driverProfiles: {
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true } },
        },
      },
      trips: {
        take: 10,
        orderBy: { createdAt: "desc" },
        include: { freightRequest: true },
      },
    },
  });

  if (!vehicle) {
    throw new CustomError(httpStatus.NOT_FOUND, "Vehicle not found");
  }

  return vehicle;
};

export const updateVehicleStatus = async (
  id: string,
  status: any,
  adminUserId: string,
) => {
  const vehicle = await prisma.vehicle.findUnique({ where: { id } });
  if (!vehicle) {
    throw new CustomError(httpStatus.NOT_FOUND, "Vehicle not found");
  }

  const updatedVehicle = await prisma.vehicle.update({
    where: { id },
    data: { status },
  });

  await logAdminAudit(adminUserId, "UPDATE_VEHICLE_STATUS", "Vehicle", id, {
    previousStatus: vehicle.status,
    newStatus: status,
  });

  return updatedVehicle;
};

/* ==========================================================================
   MODULE 6: Shipment & Trip Tracking
   ========================================================================== */

export const getFreightRequests = async (query: {
  page?: number;
  limit?: number;
  status?: any;
  cargoType?: string;
  search?: string;
  startDate?: string;
  endDate?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.cargoType ? { cargoType: { contains: query.cargoType, mode: "insensitive" } } : {}),
    ...(query.startDate || query.endDate
      ? {
          createdAt: {
            ...(query.startDate ? { gte: new Date(query.startDate) } : {}),
            ...(query.endDate ? { lte: new Date(query.endDate) } : {}),
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            { requestNo: { contains: query.search, mode: "insensitive" } },
            { cargoDescription: { contains: query.search, mode: "insensitive" } },
            { customer: { fullName: { contains: query.search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [total, requests] = await Promise.all([
    prisma.freightRequest.count({ where }),
    prisma.freightRequest.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { id: true, fullName: true, phone: true, email: true } },
        pickupLocation: true,
        dropoffLocation: true,
        trip: {
          include: {
            assignedDriver: { select: { id: true, fullName: true, phone: true } },
          },
        },
      },
    }),
  ]);

  return {
    data: requests,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getFreightRequestById = async (id: string) => {
  const request = await prisma.freightRequest.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, fullName: true, phone: true, email: true } },
      pickupLocation: true,
      dropoffLocation: true,
      matchLogs: { orderBy: { createdAt: "desc" } },
      driverOffers: {
        include: {
          driver: { select: { id: true, fullName: true, phone: true } },
          vehicle: true,
        },
      },
      photos: true,
      contractPdfs: true,
      payments: true,
      trip: {
        include: {
          assignedDriver: { select: { id: true, fullName: true, phone: true } },
          assignedVehicle: true,
          photos: true,
          reviews: true,
          payment: true,
        },
      },
    },
  });

  if (!request) {
    throw new CustomError(httpStatus.NOT_FOUND, "Freight request not found");
  }

  return request;
};

export const cancelFreightRequest = async (
  id: string,
  reason = "Cancelled by admin",
  adminUserId: string,
) => {
  const request = await prisma.freightRequest.findUnique({
    where: { id },
    include: { trip: true },
  });

  if (!request) {
    throw new CustomError(httpStatus.NOT_FOUND, "Freight request not found");
  }

  if (request.status === "delivered" || request.status === "cancelled") {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Cannot cancel request in ${request.status} status`,
    );
  }

  const activeOffers = await prisma.driverOffer.findMany({
    where: { freightRequestId: id, status: { in: ["candidate", "sent", "viewed"] } },
    select: { id: true, driverUserId: true },
  });

  const updatedRequest = await prisma.$transaction(async (tx: any) => {
    const updated = await tx.freightRequest.update({
      where: { id },
      data: { status: "cancelled" },
    });

    await tx.matchingRun.updateMany({
      where: { freightRequestId: id, status: { in: ["queued", "running"] } },
      data: { status: "cancelled", failureReason: reason },
    });

    await tx.driverOffer.updateMany({
      where: { freightRequestId: id, status: { in: ["candidate", "sent", "viewed"] } },
      data: { status: "withdrawn", respondedAt: new Date() },
    });

    if (request.trip && request.trip.status !== "delivered") {
      await tx.trip.update({
        where: { id: request.trip.id },
        data: { status: "cancelled" },
      });
    }

    return updated;
  });

  for (const offer of activeOffers) {
    try {
      socketEmitters.offerWithdrawn(offer.driverUserId, {
        offerId: offer.id,
        freightRequestId: id,
      });
    } catch {
      // non-fatal
    }
  }

  await logAdminAudit(adminUserId, "CANCEL_FREIGHT_REQUEST", "FreightRequest", id, {
    reason,
    previousStatus: request.status,
  });

  return updatedRequest;
};

export const getTrips = async (query: {
  page?: number;
  limit?: number;
  status?: string | string[];
  driverId?: string;
  vehicleId?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  // Route validation now writes back a validated enum array. The string branch
  // remains for non-HTTP callers; unknown values are dropped so a typo can never
  // widen or silently break the query.
  const ADMIN_TRIP_STATUSES = new Set<TripStatus>([
    "scheduled",
    "assigned",
    "driver_arriving",
    "cargo_picked",
    "in_transit",
    "arrived_at_dropoff",
    "delivered",
    "cancelled",
  ]);

  const requestedStatuses = (
    Array.isArray(query.status) ? query.status : query.status ? [query.status] : []
  )
    .flatMap((entry) => String(entry).split(","))
    .map((entry) => entry.trim().toLowerCase() as TripStatus)
    .filter((entry): entry is TripStatus => ADMIN_TRIP_STATUSES.has(entry));

  const where: any = {
    ...(requestedStatuses.length === 1
      ? { status: requestedStatuses[0] }
      : requestedStatuses.length > 1
        ? { status: { in: requestedStatuses } }
        : {}),
    ...(query.driverId ? { assignedDriverUserId: query.driverId } : {}),
    ...(query.vehicleId ? { assignedVehicleId: query.vehicleId } : {}),
  };

  const [total, trips] = await Promise.all([
    prisma.trip.count({ where }),
    prisma.trip.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        freightRequest: {
          include: {
            customer: { select: { id: true, fullName: true, phone: true, email: true } },
            pickupLocation: true,
            dropoffLocation: true,
          },
        },
        assignedDriver: { select: { id: true, fullName: true, phone: true, email: true } },
        assignedVehicle: true,
        payment: true,
      },
    }),
  ]);

  return {
    data: trips,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getTripById = async (id: string) => {
  const trip = await prisma.trip.findUnique({
    where: { id },
    include: {
      freightRequest: {
        include: {
          customer: { select: { id: true, fullName: true, phone: true, email: true } },
          pickupLocation: true,
          dropoffLocation: true,
        },
      },
      assignedDriver: { select: { id: true, fullName: true, phone: true, email: true } },
      assignedVehicle: true,
      payment: true,
      photos: true,
      reviews: true,
      disputes: true,
    },
  });

  if (!trip) {
    throw new CustomError(httpStatus.NOT_FOUND, "Trip not found");
  }

  return trip;
};

/* ==========================================================================
   MODULE 7: Financial Controls & Disputes
   ========================================================================== */

export const getWallets = async (query: {
  page?: number;
  limit?: number;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = query.search
    ? {
        user: {
          OR: [
            { fullName: { contains: query.search, mode: "insensitive" } },
            { email: { contains: query.search, mode: "insensitive" } },
            { phone: { contains: query.search } },
          ],
        },
      }
    : {};

  const [total, wallets] = await Promise.all([
    prisma.walletAccount.count({ where }),
    prisma.walletAccount.findMany({
      where,
      skip,
      take: limit,
      orderBy: { updatedAt: "desc" },
      include: {
        user: {
          select: { id: true, fullName: true, phone: true, email: true, role: true },
        },
      },
    }),
  ]);

  return {
    data: wallets,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const getTransactions = async (query: {
  page?: number;
  limit?: number;
  type?: any;
  category?: any;
  walletId?: string;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.type ? { type: query.type } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.walletId ? { walletId: query.walletId } : {}),
    ...(query.search
      ? {
          OR: [
            { description: { contains: query.search, mode: "insensitive" } },
            { reference: { contains: query.search, mode: "insensitive" } },
            {
              wallet: {
                user: {
                  OR: [
                    { fullName: { contains: query.search, mode: "insensitive" } },
                    { phone: { contains: query.search } },
                  ],
                },
              },
            },
          ],
        }
      : {}),
  };

  const [total, transactions] = await Promise.all([
    prisma.transaction.count({ where }),
    prisma.transaction.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        wallet: {
          include: {
            user: { select: { id: true, fullName: true, phone: true, email: true } },
          },
        },
      },
    }),
  ]);

  return {
    data: transactions,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const adjustWallet = async (
  userId: string,
  data: {
    amount: number;
    type: "credit" | "debit";
    category: "trip_earning" | "withdrawal" | "bonus" | "refund";
    description: string;
  },
  adminUserId: string,
) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { walletAccount: true },
  });

  if (!user) {
    throw new CustomError(httpStatus.NOT_FOUND, "User not found");
  }

  const result = await prisma.$transaction(async (tx: any) => {
    let wallet = user.walletAccount;
    if (!wallet) {
      wallet = await tx.walletAccount.create({
        data: { userId, balance: 0 },
      });
    }

    if (data.type === "debit" && wallet.balance < data.amount) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `Insufficient wallet balance. Current balance is ${wallet.balance}`,
      );
    }

    const updatedWallet = await tx.walletAccount.update({
      where: { id: wallet.id },
      data: {
        balance:
          data.type === "credit"
            ? { increment: data.amount }
            : { decrement: data.amount },
      },
    });

    const transaction = await tx.transaction.create({
      data: {
        walletId: wallet.id,
        amount: data.amount,
        type: data.type,
        category: data.category,
        description: data.description,
        reference: `ADMIN_ADJ_${Date.now()}`,
      },
    });

    await tx.adminAuditLog.create({
      data: {
        adminUserId,
        action: "MANUAL_WALLET_ADJUSTMENT",
        targetType: "WalletAccount",
        targetId: wallet.id,
        metadata: {
          userId,
          amount: data.amount,
          type: data.type,
          category: data.category,
          description: data.description,
          previousBalance: wallet.balance,
          newBalance: updatedWallet.balance,
        },
      },
    });

    return { wallet: updatedWallet, transaction };
  });

  return result;
};

export const getWithdrawals = async (query: {
  page?: number;
  limit?: number;
  status?: any;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = query.status
    ? { status: query.status }
    : {};

  const [total, withdrawals] = await Promise.all([
    prisma.withdrawalRequest.count({ where }),
    prisma.withdrawalRequest.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        driver: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            walletAccount: true,
          },
        },
      },
    }),
  ]);

  return {
    data: withdrawals,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const reviewWithdrawal = async (
  id: string,
  data: {
    status: "approved" | "rejected" | "paid";
    bankReference?: string;
    transactionId?: string;
    rejectionReason?: string;
  },
  adminUserId: string,
) => {
  const withdrawal = await prisma.withdrawalRequest.findUnique({
    where: { id },
    include: { driver: { include: { walletAccount: true } } },
  });

  if (!withdrawal) {
    throw new CustomError(httpStatus.NOT_FOUND, "Withdrawal request not found");
  }

  if (withdrawal.status === data.status) {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Withdrawal request is already ${data.status}`,
    );
  }

  // Bank transfers are evidenced by a bank reference number; mobile money
  // payouts are evidenced by the provider transaction ID. The method lives on
  // the withdrawal record, so the requirement is enforced here rather than in
  // the request schema, which only sees the submitted body.
  const isMobileMoney = withdrawal.method === "mobile_money";
  const referenceLabel = isMobileMoney ? "Transaction ID" : "Bank reference number";

  if (data.status === "approved" || data.status === "paid") {
    const provided = isMobileMoney ? data.transactionId : data.bankReference;
    const existing = isMobileMoney ? withdrawal.transactionId : withdrawal.bankReference;
    if (!(provided?.trim() || existing?.trim())) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `${referenceLabel} is required when ${
          data.status === "approved" ? "approving" : "marking as paid"
        } a ${isMobileMoney ? "mobile money" : "bank"} payout`,
      );
    }
  }

  // Only the field matching the payout method is written from the request; the
  // other is preserved so switching methods mid-review cannot corrupt history.
  const nextBankReference = isMobileMoney
    ? withdrawal.bankReference
    : data.bankReference?.trim() || withdrawal.bankReference;
  const nextTransactionId = isMobileMoney
    ? data.transactionId?.trim() || withdrawal.transactionId
    : withdrawal.transactionId;

  if (data.status === "approved") {
    if (withdrawal.status !== "pending") {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `Only pending withdrawals can be approved (current status: ${withdrawal.status})`,
      );
    }

    const wallet = withdrawal.driver?.walletAccount;
    if (!wallet) {
      throw new CustomError(httpStatus.BAD_REQUEST, "Driver wallet not found");
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const updatedWallet = await tx.walletAccount.updateMany({
        where: { id: wallet.id, balance: { gte: withdrawal.amount } },
        data: { balance: { decrement: withdrawal.amount } },
      });

      if (updatedWallet.count === 0) {
        throw new CustomError(
          httpStatus.BAD_REQUEST,
          "Insufficient wallet balance to approve this withdrawal",
        );
      }

      const transaction = await tx.transaction.create({
        data: {
          walletId: wallet.id,
          amount: withdrawal.amount,
          type: "debit",
          category: "withdrawal",
          description: `Withdrawal payout WD_${id}`,
          reference: `WD_${id}`,
        },
      });

      const casResult = await tx.withdrawalRequest.updateMany({
        where: { id, status: "pending" },
        data: {
          status: "approved",
          bankReference: nextBankReference,
          transactionId: nextTransactionId,
          rejectionReason: null,
          processedAt: new Date(),
        },
      });

      if (casResult.count === 0) {
        throw new CustomError(
          httpStatus.CONFLICT,
          "Withdrawal was already processed by another request",
        );
      }

      const updatedWithdrawal = await tx.withdrawalRequest.findUnique({
        where: { id },
      });

      return { updatedWithdrawal, transaction };
    });

    await logAdminAudit(adminUserId, "PROCESS_WITHDRAWAL", "WithdrawalRequest", id, {
      status: "approved",
      amount: withdrawal.amount,
      driverId: withdrawal.driverId,
      method: withdrawal.method,
      bankReference: nextBankReference,
      transactionId: nextTransactionId,
      walletTransactionId: result.transaction.id,
    });

    return result.updatedWithdrawal;
  }

  if (data.status === "paid") {
    if (withdrawal.status !== "approved") {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `Only approved withdrawals can be marked as paid (current status: ${withdrawal.status})`,
      );
    }

    const casResult = await prisma.withdrawalRequest.updateMany({
      where: { id, status: "approved" },
      data: {
        status: "paid",
        bankReference: nextBankReference,
        transactionId: nextTransactionId,
        processedAt: new Date(),
      },
    });

    if (casResult.count === 0) {
      throw new CustomError(
        httpStatus.CONFLICT,
        "Only approved withdrawals can be marked as paid",
      );
    }

    const updatedWithdrawal = await prisma.withdrawalRequest.findUnique({
      where: { id },
    });

    await logAdminAudit(adminUserId, "PROCESS_WITHDRAWAL", "WithdrawalRequest", id, {
      status: "paid",
      amount: withdrawal.amount,
      driverId: withdrawal.driverId,
      bankReference: updatedWithdrawal.bankReference,
      transactionId: updatedWithdrawal.transactionId,
    });

    return updatedWithdrawal;
  }

  if (withdrawal.status !== "pending") {
    throw new CustomError(
      httpStatus.BAD_REQUEST,
      `Only pending withdrawals can be rejected (current status: ${withdrawal.status})`,
    );
  }

  const casResult = await prisma.withdrawalRequest.updateMany({
    where: { id, status: "pending" },
    data: {
      status: "rejected",
      bankReference: nextBankReference,
      transactionId: nextTransactionId,
      rejectionReason: data.rejectionReason || "Withdrawal rejected",
      processedAt: new Date(),
    },
  });

  if (casResult.count === 0) {
    throw new CustomError(
      httpStatus.CONFLICT,
      "Withdrawal was already processed by another request",
    );
  }

  const updatedWithdrawal = await prisma.withdrawalRequest.findUnique({
    where: { id },
  });

  await logAdminAudit(adminUserId, "PROCESS_WITHDRAWAL", "WithdrawalRequest", id, {
    status: "rejected",
    amount: withdrawal.amount,
    driverId: withdrawal.driverId,
    method: withdrawal.method,
    bankReference: nextBankReference,
    transactionId: nextTransactionId,
    rejectionReason: data.rejectionReason,
  });

  return updatedWithdrawal;
};

export const getPayments = async (query: {
  page?: number;
  limit?: number;
  status?: any;
  method?: any;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.method ? { method: query.method } : {}),
    ...(query.search
      ? {
          OR: [
            { chapaTxRef: { contains: query.search, mode: "insensitive" } },
            { payer: { fullName: { contains: query.search, mode: "insensitive" } } },
            { payee: { fullName: { contains: query.search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [total, payments] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        payer: { select: { id: true, fullName: true, phone: true, email: true } },
        payee: { select: { id: true, fullName: true, phone: true, email: true } },
        trip: true,
        freightRequest: true,
      },
    }),
  ]);

  return {
    data: payments,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const syncPayment = async (id: string, adminUserId: string) => {
  const payment = await prisma.payment.findUnique({
    where: { id },
  });

  if (!payment) {
    throw new CustomError(httpStatus.NOT_FOUND, "Payment not found");
  }

  // If Chapa tx ref is present, we record sync event
  const updatedPayment = await prisma.payment.update({
    where: { id },
    data: {
      updatedAt: new Date(),
    },
  });

  await logAdminAudit(adminUserId, "SYNC_PAYMENT", "Payment", id, {
    chapaTxRef: payment.chapaTxRef,
    status: payment.status,
  });

  return updatedPayment;
};

export const getDisputes = async (query: {
  page?: number;
  limit?: number;
  status?: any;
  complainant?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const filters: any[] = [];
  if (query.status) filters.push({ status: query.status });
  if (query.complainant === "driver") filters.push({ openedByRole: "driver" });
  if (query.complainant === "customer") filters.push({ openedByRole: "customer" });
  const where: any = filters.length ? { AND: filters } : {};

  const [total, disputes] = await Promise.all([
    prisma.dispute.count({ where }),
    prisma.dispute.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        trip: {
          include: {
            freightRequest: true,
          },
        },
        driver: { select: { id: true, fullName: true, phone: true, email: true } },
        customer: { select: { id: true, fullName: true, phone: true, email: true } },
        openedBy: { select: { id: true, fullName: true, phone: true, email: true } },
      },
    }),
  ]);

  return {
    data: disputes,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const updateDispute = async (
  id: string,
  data: {
    status: any;
    resolutionNotes?: string;
  },
  adminUserId: string,
) => {
  const dispute = await prisma.dispute.findUnique({ where: { id } });
  if (!dispute) {
    throw new CustomError(httpStatus.NOT_FOUND, "Dispute not found");
  }

  const isResolved = data.status === "resolved" || data.status === "rejected";

  const updatedDispute = await prisma.dispute.update({
    where: { id },
    data: {
      status: data.status,
      resolutionNotes: data.resolutionNotes,
      resolvedAt: isResolved ? new Date() : null,
    },
  });

  await logAdminAudit(adminUserId, "UPDATE_DISPUTE", "Dispute", id, {
    status: data.status,
    resolutionNotes: data.resolutionNotes,
  });

  return updatedDispute;
};

/* ==========================================================================
   MODULE 8: Advanced Utilities, Analytics, Notifications & Settings
   ========================================================================== */

export const getMatchLogs = async (query: {
  page?: number;
  limit?: number;
  requestId?: string;
  driverUserId?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.requestId ? { freightRequestId: query.requestId } : {}),
    ...(query.driverUserId ? { driverUserId: query.driverUserId } : {}),
  };

  const [total, logs] = await Promise.all([
    prisma.matchLog.count({ where }),
    prisma.matchLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        freightRequest: {
          select: { requestNo: true, cargoType: true, status: true },
        },
      },
    }),
  ]);

  return {
    data: logs,
    meta: getPaginationMeta(total, page, limit),
  };
};

export const sendAdminNotification = async (
  data: {
    title: string;
    body: string;
    targetUserId?: string;
    role?: any;
    metadata?: Record<string, any>;
  },
  adminUserId: string,
) => {
  let targetUserIds: string[] = [];

  if (data.targetUserId) {
    const user = await prisma.user.findUnique({
      where: { id: data.targetUserId, deletedAt: null },
      select: { id: true },
    });
    if (!user) {
      throw new CustomError(httpStatus.NOT_FOUND, "Target user not found");
    }
    targetUserIds = [user.id];
  } else if (data.role) {
    const users = await prisma.user.findMany({
      where: { role: data.role, deletedAt: null },
      select: { id: true },
    });
    targetUserIds = users.map((u: { id: string }) => u.id);
  } else {
    // Broadcast to all active users
    const users = await prisma.user.findMany({
      where: { deletedAt: null },
      select: { id: true },
    });
    targetUserIds = users.map((u: { id: string }) => u.id);
  }

  if (targetUserIds.length === 0) {
    return { queuedCount: 0, message: "No recipient users found" };
  }

  // Create notifications in batches
  const notificationsData = targetUserIds.map((userId: string) => ({
    userId,
    title: data.title,
    body: data.body,
    type: "admin_announcement",
    status: "queued" as any,
    metadata: data.metadata ? (data.metadata as any) : undefined,
  }));

  await prisma.notification.createMany({
    data: notificationsData,
  });

  // Async trigger push notifications
  for (const userId of targetUserIds) {
    fcmService.sendToUser(userId, data.title, data.body).catch((err: unknown) => {
      logger.warn({ err, userId }, "FCM delivery failed for admin broadcast notification");
    });
  }

  await logAdminAudit(adminUserId, "SEND_NOTIFICATION", "Notification", undefined, {
    title: data.title,
    recipientCount: targetUserIds.length,
    targetUserId: data.targetUserId,
    role: data.role,
  });

  return {
    queuedCount: targetUserIds.length,
    message: `Notification queued for ${targetUserIds.length} user(s)`,
  };
};

export const getOverviewAnalytics = async (_range = "all") => {
  const [
    activeDrivers,
    totalDrivers,
    activeVehicles,
    totalVehicles,
    activeTrips,
    completedTrips,
    totalTrips,
    revenueAgg,
    serviceFeeAgg,
    pendingUserDocuments,
    pendingVehicleDocuments,
    pendingWithdrawals,
    openDisputes,
  ] = await Promise.all([
    prisma.driverProfile.count({ where: { onlineStatus: true } }),
    prisma.driverProfile.count(),
    prisma.vehicle.count({ where: { status: "active" } }),
    prisma.vehicle.count(),
    prisma.trip.count({ where: { status: "in_transit" } }),
    prisma.trip.count({ where: { status: "delivered" } }),
    prisma.trip.count(),
    prisma.payment.aggregate({
      where: { status: "paid" },
      _sum: { amount: true },
    }),
    prisma.freightRequest.aggregate({
      where: { status: "delivered" },
      _sum: { serviceFee: true },
    }),
    prisma.userDocument.count({ where: { status: "pending" } }),
    prisma.vehicleDocument.count({ where: { status: "pending" } }),
    prisma.withdrawalRequest.count({ where: { status: "pending" } }),
    prisma.dispute.count({ where: { status: "open" } }),
  ]);

  return {
    fleet: {
      activeDrivers,
      totalDrivers,
      activeVehicles,
      totalVehicles,
    },
    operations: {
      activeTrips,
      completedTrips,
      totalTrips,
    },
    financials: {
      totalRevenue: revenueAgg._sum.amount || 0,
      totalServiceFee: serviceFeeAgg._sum.serviceFee || 0,
      currency: "ETB",
    },
    pendingActions: {
      pendingUserDocuments,
      pendingVehicleDocuments,
      pendingWithdrawals,
      openDisputes,
    },
  };
};

export const getRevenueAnalytics = async (range = "30d") => {
  const days = range === "7d" ? 7 : range === "90d" ? 90 : range === "1y" ? 365 : 30;
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const payments = await prisma.payment.findMany({
    where: {
      status: "paid",
      createdAt: { gte: startDate },
    },
    select: {
      amount: true,
      createdAt: true,
    },
  });

  const dailyMap = new Map<string, number>();
  for (const payment of payments) {
    const dateKey = payment.createdAt.toISOString().split("T")[0];
    dailyMap.set(dateKey, (dailyMap.get(dateKey) || 0) + payment.amount);
  }

  const series = Array.from(dailyMap.entries()).map(([date, grossRevenue]) => ({
    date,
    grossRevenue,
    netPlatformFee: Number((grossRevenue * 0.1).toFixed(2)),
  }));

  return {
    range,
    totalRevenue: payments.reduce((acc: number, p: { amount: number }) => acc + p.amount, 0),
    dataPoints: series,
  };
};

const DEFAULT_SYSTEM_SETTINGS: Record<string, any> = {
  platformServiceFeePercentage: 10.0,
  maxMatchingRadiusKm: 15.0,
  baseFare: 150.0,
  perKmRate: 25.0,
  driverCancellationPenalty: 50.0,
  otpExpiryMinutes: 5,
};

export const getSystemSettings = async () => {
  const configs = await prisma.systemConfig.findMany();
  const settings: Record<string, any> = { ...DEFAULT_SYSTEM_SETTINGS };

  for (const item of configs) {
    settings[item.key] = item.value;
  }

  return settings;
};

export const updateSystemSettings = async (
  payload: Record<string, any>,
  adminUserId: string,
) => {
  const updates = Object.entries(payload);

  for (const [key, value] of updates) {
    await prisma.systemConfig.upsert({
      where: { key },
      create: {
        key,
        value: value as any,
      },
      update: {
        value: value as any,
      },
    });
  }

  await logAdminAudit(adminUserId, "UPDATE_SYSTEM_SETTINGS", "SystemConfig", undefined, {
    updatedKeys: Object.keys(payload),
    payload,
  });

  return getSystemSettings();
};

export const exportEntityData = async (
  entity: "users" | "drivers" | "transactions" | "trips" | "requests",
  format: "csv" | "json" = "csv",
) => {
  let records: any[] = [];

  switch (entity) {
    case "users":
      records = await prisma.user.findMany({
        where: { deletedAt: null },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });
      break;
    case "drivers":
      records = await prisma.driverProfile.findMany({
        include: {
          user: { select: { fullName: true, phone: true, email: true } },
        },
      });
      break;
    case "transactions":
      records = await prisma.transaction.findMany({
        include: { wallet: { select: { userId: true } } },
      });
      break;
    case "trips":
      records = await prisma.trip.findMany({
        select: {
          id: true,
          freightRequestId: true,
          assignedDriverUserId: true,
          assignedVehicleId: true,
          status: true,
          startedAt: true,
          completedAt: true,
          createdAt: true,
        },
      });
      break;
    case "requests":
      records = await prisma.freightRequest.findMany({
        select: {
          id: true,
          requestNo: true,
          customerUserId: true,
          cargoType: true,
          status: true,
          totalPrice: true,
          serviceFee: true,
          createdAt: true,
        },
      });
      break;
  }

  if (format === "json") {
    return { format, entity, count: records.length, content: JSON.stringify(records, null, 2) };
  }

  // Convert array of objects to CSV
  if (records.length === 0) {
    return { format: "csv", entity, count: 0, content: "" };
  }

  const headers = Object.keys(records[0]).join(",");
  const rows = records.map((row) =>
    Object.values(row)
      .map((val) => `"${String(val ?? "").replace(/"/g, '""')}"`)
      .join(","),
  );

  const csv = [headers, ...rows].join("\n");
  return { format: "csv", entity, count: records.length, content: csv };
};

export const getAuditLogs = async (query: {
  page?: number;
  limit?: number;
  adminUserId?: string;
  action?: string;
  search?: string;
}): Promise<PaginatedResult<any>> => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const where: any = {
    ...(query.adminUserId ? { adminUserId: query.adminUserId } : {}),
    ...(query.action ? { action: query.action } : {}),
    ...(query.search
      ? {
          OR: [
            { action: { contains: query.search, mode: "insensitive" } },
            { targetType: { contains: query.search, mode: "insensitive" } },
            { targetId: { contains: query.search } },
          ],
        }
      : {}),
  };

  const [total, logs] = await Promise.all([
    prisma.adminAuditLog.count({ where }),
    prisma.adminAuditLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        adminUser: {
          select: { id: true, fullName: true, email: true, phone: true },
        },
      },
    }),
  ]);

  return {
    data: logs,
    meta: getPaginationMeta(total, page, limit),
  };
};
