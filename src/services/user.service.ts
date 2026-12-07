import httpStatus from "http-status";
import prisma from "../config/prisma";
import type {
  UpdateUserMeInput,
  UpdateProfilePictureInput,
  UserAddressPayload,
  UserAddressView,
  UserMeView,
  UserProfilePictureView,
} from "../types";
import CustomError from "../utils/customError";

const USER_ME_SELECT = {
  id: true,
  fullName: true,
  phone: true,
  email: true,
  profileImageUrl: true,
  role: true,
  status: true,
  notificationsEnabled: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  customerProfile: {
    select: {
      preferredLanguage: true,
    },
  },
  addressLocation: {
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
} as const;

// Derive types from the prisma instance — avoids importing the `Prisma` namespace
// which doesn't resolve correctly under ts-node with Prisma 7's exports map.
const _userWithAddressQuery = (id: string) =>
  prisma.user.findFirst({ where: { id }, select: USER_ME_SELECT });

type UserWithAddress = NonNullable<Awaited<ReturnType<typeof _userWithAddressQuery>>>;

type UserAddressRecord = NonNullable<UserWithAddress["addressLocation"]>;

const REQUIRED_ADDRESS_FIELDS: Array<keyof UserAddressPayload> = [
  "addressLine1",
  "country",
  "latitude",
  "longitude",
];

const toUserAddressView = (address: UserAddressRecord): UserAddressView => ({
  id: address.id,
  label: address.label,
  addressLine1: address.addressLine1,
  addressLine2: address.addressLine2,
  city: address.city,
  region: address.region,
  country: address.country,
  postalCode: address.postalCode,
  latitude: address.latitude,
  longitude: address.longitude,
});

const toUserMeView = (user: UserWithAddress): UserMeView => ({
  id: user.id,
  fullName: user.fullName,
  phone: user.phone,
  email: user.email,
  profileImageUrl: user.profileImageUrl,
  role: user.role,
  status: user.status,
  preferredLanguage: user.customerProfile?.preferredLanguage || null,
  notificationsEnabled: user.notificationsEnabled,
  lastLoginAt: user.lastLoginAt,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
  address: user.addressLocation
    ? toUserAddressView(user.addressLocation)
    : null,
});

const getUserOrThrow = async (userId: string): Promise<UserWithAddress> => {
  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      deletedAt: null,
    },
    select: USER_ME_SELECT,
  });

  if (!user) {
    throw new CustomError(httpStatus.NOT_FOUND, "User not found");
  }

  return user;
};

const assertAddressFieldsForCreate = (
  address: Partial<UserAddressPayload>,
): UserAddressPayload => {
  for (const field of REQUIRED_ADDRESS_FIELDS) {
    if (address[field] === undefined || address[field] === null) {
      throw new CustomError(
        httpStatus.BAD_REQUEST,
        `Address field '${field}' is required when creating an address`,
      );
    }
  }

  return {
    label: address.label ?? null,
    addressLine1: address.addressLine1!,
    addressLine2: address.addressLine2 ?? null,
    city: address.city ?? null,
    region: address.region ?? null,
    country: address.country!,
    postalCode: address.postalCode ?? null,
    latitude: address.latitude!,
    longitude: address.longitude!,
  };
};

export const getCurrentUser = async (userId: string): Promise<UserMeView> => {
  const user = await getUserOrThrow(userId);
  return toUserMeView(user);
};

export const updateCurrentUser = async (
  userId: string,
  payload: UpdateUserMeInput,
): Promise<UserMeView> => {
  const currentUser = await getUserOrThrow(userId);

  const updatedUser = await prisma.$transaction(async (tx: typeof prisma) => {
    if (payload.notificationsEnabled !== undefined) {
      await tx.user.update({
        where: { id: userId },
        data: { notificationsEnabled: payload.notificationsEnabled },
      });
    }

    if (payload.profile) {
      // We separate User-level fields from CustomerProfile-level fields
      const userUpdateData: any = {
        ...(payload.profile.fullName ? { fullName: payload.profile.fullName } : {}),
        ...(payload.profile.email !== undefined ? { email: payload.profile.email } : {}),
      };

      if (Object.keys(userUpdateData).length > 0) {
        await tx.user.update({
          where: { id: userId },
          data: userUpdateData,
        });
      }

      if (payload.profile.preferredLanguage !== undefined) {
        // Ensure we only update if they have a customer profile
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (user?.role === "customer") {
          await tx.customerProfile.update({
            where: { userId },
            data: { preferredLanguage: payload.profile.preferredLanguage },
          });
        } else if (user?.role === "driver") {
          await tx.driverProfile.update({
            where: { userId },
            data: { preferredLanguage: payload.profile.preferredLanguage },
          });
        }
      }
    }

    if (payload.address !== undefined) {
      if (payload.address === null) {
        if (currentUser.addressLocation) {
          await tx.user.update({
            where: { id: userId },
            data: {
              addressLocation: {
                disconnect: true,
              },
            },
          });

          await tx.location.delete({
            where: { id: currentUser.addressLocation.id },
          });
        }
      } else if (currentUser.addressLocation) {
        await tx.location.update({
          where: { id: currentUser.addressLocation.id },
          data: payload.address,
        });
      } else {
        const addressData = assertAddressFieldsForCreate(payload.address);
        await tx.user.update({
          where: { id: userId },
          data: {
            addressLocation: {
              create: addressData,
            },
          },
        });
      }
    }

    const freshUser = await tx.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
      },
      select: USER_ME_SELECT,
    });

    if (!freshUser) {
      throw new CustomError(httpStatus.NOT_FOUND, "User not found");
    }

    return freshUser;
  });

  return toUserMeView(updatedUser);
};

export const getCurrentUserProfilePicture = async (
  userId: string,
): Promise<UserProfilePictureView> => {
  const user = await getUserOrThrow(userId);

  return {
    profileImageUrl: user.profileImageUrl,
  };
};

export const updateCurrentUserProfilePicture = async (
  userId: string,
  payload: UpdateProfilePictureInput,
): Promise<UserProfilePictureView> => {
  await getUserOrThrow(userId);

  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: {
      profileImageUrl: payload.profileImageUrl,
    },
    select: { profileImageUrl: true },
  });

  return {
    profileImageUrl: updatedUser.profileImageUrl,
  };
};

export const removeCurrentUserProfilePicture = async (
  userId: string,
): Promise<UserProfilePictureView> => {
  await getUserOrThrow(userId);

  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: {
      profileImageUrl: null,
    },
    select: { profileImageUrl: true },
  });

  return {
    profileImageUrl: updatedUser.profileImageUrl,
  };
};
