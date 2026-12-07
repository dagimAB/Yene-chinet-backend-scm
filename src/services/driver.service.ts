import httpStatus from "http-status";
import prisma from "../config/prisma";
import { Prisma } from "@prisma/client";
import type {
  DriverDocumentsInput,
  DriverProfileView,
  RegisterDriverInput,
  UpdateDriverInput,
  UpdateDriverStatusInput,
} from "../types";
import CustomError from "../utils/customError";
import { geolocationService } from "../modules/driver-matching-engine/services/geo";

const DRIVER_PROFILE_SELECT = {
  userId: true,
  organizationId: true,
  nationalIdNumber: true,
  licenseNumber: true,
  approvalStatus: true,
  onlineStatus: true,
  preferredLanguage: true,
  activeVehicleId: true,
  ratingAvg: true,
  ratingCount: true,
  completedTrips: true,
  createdAt: true,
  updatedAt: true,
  user: true,
} as const;

type DriverProfileRecord = any;

interface DriverDocumentRecord {
  type: "national_id" | "driver_license";
  side: "front" | "back";
  fileUrl: string;
  status: string;
  rejectionReason: string | null;
}

type DbClient = any;

const getUserDocumentDelegate = (db: DbClient): any => {
  const delegate = (db as Record<string, unknown>)["userDocument"];

  if (!delegate) {
    throw new CustomError(
      httpStatus.INTERNAL_SERVER_ERROR,
      "Prisma UserDocument delegate is not available. Run prisma generate and restart the server.",
    );
  }

  return delegate;
};

const toDriverProfileView = (
  profile: DriverProfileRecord,
  documents: DriverDocumentRecord[],
): DriverProfileView => ({
  userId: profile.userId,
  fullName: profile.user.fullName,
  phone: profile.user.phone,
  email: profile.user.email,
  role: profile.user.role,
  organizationId: profile.organizationId,
  nationalIdNumber: profile.nationalIdNumber,
  licenseNumber: profile.licenseNumber,
  approvalStatus: profile.approvalStatus,
  onlineStatus: profile.onlineStatus,
  activeVehicleId: profile.activeVehicleId,
  ratingAvg: profile.ratingAvg,
  ratingCount: profile.ratingCount,
  completedTrips: profile.completedTrips ?? 0,
  preferredLanguage: profile.preferredLanguage,
  profileImageUrl: profile.user?.profileImageUrl ?? null,
  documents: documents.map((document) => ({
    type: document.type,
    side: document.side,
    fileUrl: document.fileUrl,
    status: document.status,
    rejectionReason: document.rejectionReason,
  })),
  createdAt: profile.createdAt,
  updatedAt: profile.updatedAt,
});

const getDriverProfileRecordOrThrow = async (
  userId: string,
  db: DbClient = prisma,
): Promise<DriverProfileRecord> => {
  const profile = await db.driverProfile.findUnique({
    where: { userId },
    select: DRIVER_PROFILE_SELECT,
  });

  if (!profile) {
    throw new CustomError(httpStatus.NOT_FOUND, "Driver profile not found");
  }

  return profile;
};

const getDriverDocuments = async (
  userId: string,
  db: DbClient = prisma,
): Promise<DriverDocumentRecord[]> => {
  return getUserDocumentDelegate(db).findMany({
    where: {
      userId,
      type: {
        in: ["national_id", "driver_license"],
      },
    },
    orderBy: [{ type: "asc" }, { side: "asc" }],
    select: {
      type: true,
      side: true,
      fileUrl: true,
      status: true,
      rejectionReason: true,
    },
  });
};

const getDriverProfileViewOrThrow = async (
  userId: string,
  db: DbClient = prisma,
): Promise<DriverProfileView> => {
  const [profile, documents] = await Promise.all([
    getDriverProfileRecordOrThrow(userId, db),
    getDriverDocuments(userId, db),
  ]);

  return toDriverProfileView(profile, documents);
};

export const syncDriverEligibility = async (
  userId: string,
  tx: any = prisma,
): Promise<boolean> => {
  const profile = await tx.driverProfile.findUnique({
    where: { userId },
    include: {
      activeVehicle: {
        include: {
          documents: true,
        },
      },
      user: {
        include: {
          documents: true,
        },
      },
    },
  });

  if (!profile) return false;

  // Check if profile approval status is verified
  if (profile.approvalStatus !== "verified") {
    if (profile.isEligibleForMatching) {
      await tx.driverProfile.update({
        where: { userId },
        data: { isEligibleForMatching: false },
      });
    }
    return false;
  }

  // Defensive auto-assign: if driver has no active vehicle but owns one, assign the most recent
  if (!profile.activeVehicleId) {
    const ownedVehicle = await tx.vehicle.findFirst({
      where: { ownerUserId: userId, status: "active" },
      orderBy: { createdAt: "desc" },
    });
    if (ownedVehicle) {
      await tx.driverProfile.update({
        where: { userId },
        data: { activeVehicleId: ownedVehicle.id },
      });
      profile.activeVehicleId = ownedVehicle.id;
      profile.activeVehicle = ownedVehicle;
    }
  }

  // Check user documents: need at least national_id and driver_license to be approved
  const userDocs = profile.user.documents || [];
  const approvedTypes = new Set(
    userDocs.filter((d: any) => d.status === "approved").map((d: any) => d.type),
  );

  const hasRequiredUserDocs = approvedTypes.has("national_id") && approvedTypes.has("driver_license");

  // Check active vehicle documents: need insurance and ownership/registration to be approved
  const vehicleDocs = profile.activeVehicle?.documents || [];
  const approvedVehicleTypes = new Set(
    vehicleDocs.filter((d: any) => d.status === "approved").map((d: any) => d.type),
  );

  const hasRequiredVehicleDocs = approvedVehicleTypes.has("insurance") &&
    (approvedVehicleTypes.has("ownership") || approvedVehicleTypes.has("registration") || approvedVehicleTypes.has("inspection"));

  const isEligible = hasRequiredUserDocs && hasRequiredVehicleDocs;

  if (profile.isEligibleForMatching !== isEligible) {
    await tx.driverProfile.update({
      where: { userId },
      data: { isEligibleForMatching: isEligible },
    });
  }

  return isEligible;
};

const assertOrganizationExists = async (
  organizationId: string,
): Promise<void> => {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });

  if (!organization) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Organization not found");
  }
};

const assertVehicleCanBeAssigned = async (
  vehicleId: string,
  userId: string,
): Promise<void> => {
  const vehicle = await prisma.vehicle.findUnique({
    where: { id: vehicleId },
    select: {
      id: true,
      ownerUserId: true,
    },
  });

  if (!vehicle) {
    throw new CustomError(httpStatus.BAD_REQUEST, "Vehicle not found");
  }

  if (vehicle.ownerUserId && vehicle.ownerUserId !== userId) {
    throw new CustomError(
      httpStatus.FORBIDDEN,
      "You can only assign vehicles owned by your account",
    );
  }
};

const upsertDriverDocuments = async (
  db: any,
  userId: string,
  documents: Partial<DriverDocumentsInput>,
): Promise<void> => {
  const userDocumentDelegate = getUserDocumentDelegate(db);
  const operations: Array<Promise<unknown>> = [];

  if (documents.nationalIdFrontUrl !== undefined) {
    operations.push(
      userDocumentDelegate.upsert({
        where: {
          userId_type_side: {
            userId,
            type: "national_id",
            side: "front",
          },
        },
        update: {
          fileUrl: documents.nationalIdFrontUrl,
          status: "pending",
          rejectionReason: null,
        },
        create: {
          userId,
          type: "national_id",
          side: "front",
          fileUrl: documents.nationalIdFrontUrl,
          status: "pending",
        },
      }),
    );
  }

  if (documents.nationalIdBackUrl !== undefined) {
    operations.push(
      userDocumentDelegate.upsert({
        where: {
          userId_type_side: {
            userId,
            type: "national_id",
            side: "back",
          },
        },
        update: {
          fileUrl: documents.nationalIdBackUrl,
          status: "pending",
          rejectionReason: null,
        },
        create: {
          userId,
          type: "national_id",
          side: "back",
          fileUrl: documents.nationalIdBackUrl,
          status: "pending",
        },
      }),
    );
  }

  if (documents.licenseFrontUrl !== undefined) {
    operations.push(
      userDocumentDelegate.upsert({
        where: {
          userId_type_side: {
            userId,
            type: "driver_license",
            side: "front",
          },
        },
        update: {
          fileUrl: documents.licenseFrontUrl,
          status: "pending",
          rejectionReason: null,
        },
        create: {
          userId,
          type: "driver_license",
          side: "front",
          fileUrl: documents.licenseFrontUrl,
          status: "pending",
        },
      }),
    );
  }

  if (documents.licenseBackUrl !== undefined) {
    operations.push(
      userDocumentDelegate.upsert({
        where: {
          userId_type_side: {
            userId,
            type: "driver_license",
            side: "back",
          },
        },
        update: {
          fileUrl: documents.licenseBackUrl,
          status: "pending",
          rejectionReason: null,
        },
        create: {
          userId,
          type: "driver_license",
          side: "back",
          fileUrl: documents.licenseBackUrl,
          status: "pending",
        },
      }),
    );
  }

  await Promise.all(operations);
};

export const registerDriver = async (
  userId: string,
  payload: RegisterDriverInput,
): Promise<DriverProfileView> => {
  const existingUser = await prisma.user.findFirst({
    where: {
      id: userId,
      deletedAt: null,
    },
    select: {
      id: true,
    },
  });

  if (!existingUser) {
    throw new CustomError(httpStatus.NOT_FOUND, "User not found");
  }

  if (payload.organizationId) {
    await assertOrganizationExists(payload.organizationId);
  }

  if (payload.activeVehicleId) {
    await assertVehicleCanBeAssigned(payload.activeVehicleId, userId);
  }

  return prisma.$transaction(async (tx: any) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        role: "driver",
      },
    });

    await tx.driverProfile.upsert({
      where: { userId },
      update: {
        nationalIdNumber:
          payload.nationalIdNumber !== undefined
            ? payload.nationalIdNumber
            : undefined,
        licenseNumber: payload.licenseNumber,
        organizationId:
          payload.organizationId !== undefined
            ? payload.organizationId
            : undefined,
        activeVehicleId:
          payload.activeVehicleId !== undefined
            ? payload.activeVehicleId
            : undefined,
      },
      create: {
        userId,
        nationalIdNumber: payload.nationalIdNumber ?? null,
        licenseNumber: payload.licenseNumber,
        organizationId: payload.organizationId ?? null,
        activeVehicleId: payload.activeVehicleId ?? null,
      },
    });

    if (payload.activeVehicleId) {
      await tx.vehicle.update({
        where: { id: payload.activeVehicleId },
        data: {
          currentDriverUserId: userId,
        },
      });
    }

    await upsertDriverDocuments(tx, userId, payload.documents);

    // Re-submitting documents re-enters the review queue: a driver that was
    // rejected is put back in "pending" so the app shows "awaiting review".
    await tx.driverProfile.updateMany({
      where: { userId, approvalStatus: "rejected" },
      data: { approvalStatus: "pending" },
    });

    await tx.walletAccount.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        balance: 0,
        currency: "ETB",
      },
    });

    await syncDriverEligibility(userId, tx);

    return getDriverProfileViewOrThrow(userId, tx);
  });
};

export const getCurrentDriverProfile = async (
  userId: string,
): Promise<DriverProfileView> => {
  return getDriverProfileViewOrThrow(userId);
};

export const updateCurrentDriver = async (
  userId: string,
  payload: UpdateDriverInput,
): Promise<DriverProfileView> => {
  const currentProfile = await getDriverProfileRecordOrThrow(userId);

  if (payload.organizationId) {
    await assertOrganizationExists(payload.organizationId);
  }

  if (payload.activeVehicleId) {
    await assertVehicleCanBeAssigned(payload.activeVehicleId, userId);
  }

  return prisma.$transaction(async (tx: any) => {
    if (
      payload.activeVehicleId !== undefined &&
      currentProfile.activeVehicleId &&
      currentProfile.activeVehicleId !== payload.activeVehicleId
    ) {
      await tx.vehicle.update({
        where: { id: currentProfile.activeVehicleId },
        data: {
          currentDriverUserId: null,
        },
      });
    }

    if (payload.activeVehicleId) {
      await tx.vehicle.update({
        where: { id: payload.activeVehicleId },
        data: {
          currentDriverUserId: userId,
        },
      });
    }

    await tx.driverProfile.update({
      where: { userId },
      data: {
        nationalIdNumber:
          payload.nationalIdNumber !== undefined
            ? payload.nationalIdNumber
            : undefined,
        licenseNumber:
          payload.licenseNumber !== undefined
            ? payload.licenseNumber
            : undefined,
        organizationId:
          payload.organizationId !== undefined
            ? payload.organizationId
            : undefined,
        activeVehicleId:
          payload.activeVehicleId !== undefined
            ? payload.activeVehicleId
            : undefined,
        preferredLanguage:
          payload.preferredLanguage !== undefined
            ? payload.preferredLanguage
            : undefined,
      },
    });

    if (payload.documents) {
      await upsertDriverDocuments(tx, userId, payload.documents);

      // Re-submitting documents re-enters the review queue: a driver that was
      // rejected is put back in "pending" so the app shows "awaiting review".
      await tx.driverProfile.updateMany({
        where: { userId, approvalStatus: "rejected" },
        data: { approvalStatus: "pending" },
      });
    }

    await syncDriverEligibility(userId, tx);

    return getDriverProfileViewOrThrow(userId, tx);
  });
};

export const getDriverEligibilityStatus = async (
  userId: string,
): Promise<{
  eligible: boolean;
  isVerified: boolean;
  hasNationalId: boolean;
  hasDriversLicense: boolean;
  hasActiveVehicle: boolean;
  hasInsuranceDoc: boolean;
  hasOwnershipDoc: boolean;
  isOnline: boolean;
  activeDispute: boolean;
  missingRequirements: string[];
}> => {
  const profile = await prisma.driverProfile.findUnique({
    where: { userId },
    include: {
      activeVehicle: {
        include: { documents: true },
      },
      user: {
        include: { documents: true },
      },
    },
  });

  if (!profile) {
    return {
      eligible: false, isVerified: false, hasNationalId: false, hasDriversLicense: false,
      hasActiveVehicle: false, hasInsuranceDoc: false, hasOwnershipDoc: false,
      isOnline: false, activeDispute: false, missingRequirements: ["Driver profile not found"],
    };
  }

  const missing: string[] = [];

  const isVerified = profile.approvalStatus === "verified";
  if (!isVerified) missing.push("Driver not verified");

  const userDocs = profile.user.documents || [];
  const approvedDocTypes = new Set(
    userDocs.filter((d: any) => d.status === "approved").map((d: any) => d.type),
  );
  const hasNationalId = approvedDocTypes.has("national_id");
  const hasDriversLicense = approvedDocTypes.has("driver_license");
  if (!hasNationalId) missing.push("Missing approved National ID document");
  if (!hasDriversLicense) missing.push("Missing approved Driver License document");

  const hasActiveVehicle = !!profile.activeVehicleId;
  if (!hasActiveVehicle) missing.push("No active vehicle assigned");

  const vehicleDocs = profile.activeVehicle?.documents || [];
  const approvedVehicleTypes = new Set(
    vehicleDocs.filter((d: any) => d.status === "approved").map((d: any) => d.type),
  );
  const hasInsuranceDoc = approvedVehicleTypes.has("insurance");
  const hasOwnershipDoc = approvedVehicleTypes.has("ownership") ||
    approvedVehicleTypes.has("registration") || approvedVehicleTypes.has("inspection");
  if (!hasInsuranceDoc) missing.push("Vehicle missing approved Insurance document");
  if (!hasOwnershipDoc) missing.push("Vehicle missing approved Ownership/Registration document");

  const isOnline = profile.onlineStatus;
  if (!isOnline) missing.push("Driver is offline (set onlineStatus=true)");

  const eligible = missing.length === 0;

  return {
    eligible, isVerified, hasNationalId, hasDriversLicense,
    hasActiveVehicle, hasInsuranceDoc, hasOwnershipDoc,
    isOnline, activeDispute: profile.activeDispute,
    missingRequirements: missing,
  };
};

export const updateCurrentDriverStatus = async (
  userId: string,
  payload: UpdateDriverStatusInput,
): Promise<DriverProfileView> => {
  const currentProfile = await getDriverProfileRecordOrThrow(userId);

  if (payload.activeVehicleId) {
    await assertVehicleCanBeAssigned(payload.activeVehicleId, userId);
  }

  const updated = await prisma.$transaction(async (tx: any) => {
    if (
      currentProfile.activeVehicleId &&
      currentProfile.activeVehicleId !== payload.activeVehicleId
    ) {
      await tx.vehicle.update({
        where: { id: currentProfile.activeVehicleId },
        data: {
          currentDriverUserId: null,
        },
      });
    }

    if (payload.activeVehicleId) {
      await tx.vehicle.update({
        where: { id: payload.activeVehicleId },
        data: {
          currentDriverUserId: userId,
        },
      });
    }

    await tx.driverProfile.update({
      where: { userId },
      data: {
        onlineStatus: payload.onlineStatus,
        activeVehicleId:
          payload.activeVehicleId !== undefined
            ? payload.activeVehicleId
            : currentProfile.activeVehicleId,
      },
    });

    return getDriverProfileViewOrThrow(userId, tx);
  });

  if (payload.onlineStatus === true) {
    await geolocationService.setDriverOnline(userId);
  } else if (payload.onlineStatus === false) {
    await geolocationService.setDriverOffline(userId);
  }

  return updated;
};

export const getOnlineDriversCount = async (): Promise<number> => {
  return geolocationService.getOnlineDriverCount();
};
