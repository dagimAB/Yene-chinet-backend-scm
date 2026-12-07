import bcrypt from "bcrypt";
import prisma from "../src/config/prisma";
import { generateAuthTokens } from "../src/services/token.service";

export interface TestAdminUser {
  user: any;
  token: string;
}

export const createTestAdmin = async (
  email = `testadmin_${Date.now()}@yenechinet.com`,
  password = "AdminPassword123!",
): Promise<TestAdminUser> => {
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      role: "admin",
      fullName: "Test Admin User",
      email,
      phone: `+2519${Math.floor(10000000 + Math.random() * 90000000)}`,
      passwordHash,
      status: "verified",
    },
  });

  const tokens = await generateAuthTokens(user.id);
  return { user, token: tokens.access.token };
};

export const createTestCustomer = async (
  email = `testcustomer_${Date.now()}@yenechinet.com`,
) => {
  const passwordHash = await bcrypt.hash("CustomerPassword123!", 10);
  const location = await prisma.location.create({
    data: {
      addressLine1: "Bole Medhanialem",
      city: "Addis Ababa",
      country: "Ethiopia",
      latitude: 9.0012,
      longitude: 38.7845,
    },
  });

  const user = await prisma.user.create({
    data: {
      role: "customer",
      fullName: "Test Customer User",
      email,
      phone: `+2519${Math.floor(10000000 + Math.random() * 90000000)}`,
      passwordHash,
      status: "verified",
      customerProfile: {
        create: {
          companyName: "Test Customer Org",
          defaultLocationId: location.id,
        },
      },
      walletAccount: {
        create: {
          balance: 1000,
          currency: "ETB",
        },
      },
    },
    include: {
      customerProfile: true,
      walletAccount: true,
    },
  });

  const tokens = await generateAuthTokens(user.id);
  return { user, token: tokens.access.token, location };
};

export const createTestDriver = async (
  email = `testdriver_${Date.now()}@yenechinet.com`,
) => {
  const passwordHash = await bcrypt.hash("DriverPassword123!", 10);
  const user = await prisma.user.create({
    data: {
      role: "driver",
      fullName: "Test Driver User",
      email,
      phone: `+2519${Math.floor(10000000 + Math.random() * 90000000)}`,
      passwordHash,
      status: "verified",
      driverProfile: {
        create: {
          nationalIdNumber: `NID_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          licenseNumber: `DL_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          approvalStatus: "pending",
          onlineStatus: true,
          isEligibleForMatching: true,
          ratingAvg: 4.8,
          penaltyBalance: 0,
        },
      },
      walletAccount: {
        create: {
          balance: 500,
          currency: "ETB",
        },
      },
    },
    include: {
      driverProfile: true,
      walletAccount: true,
    },
  });

  const tokens = await generateAuthTokens(user.id);
  return { user, token: tokens.access.token };
};

export const createTestVehicle = async (ownerUserId?: string) => {
  return prisma.vehicle.create({
    data: {
      plateNumber: `AA_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      vin: `VIN_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      vehicleType: "MEDIUM_TRUCK",
      brand: "Isuzu",
      model: "NPR",
      year: 2022,
      capacityKg: 3500,
      capacityM3: 15,
      status: "active",
      ownerUserId: ownerUserId || null,
    },
  });
};
