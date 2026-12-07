import bcrypt from "bcrypt";
import crypto from "crypto";

import prisma from "../src/config/prisma";
import { createShipment } from "../src/services/shipment.service";
import { matchingService } from "../src/modules/driver-matching-engine/services/matching.service";
import { seedManyDrivers } from "./seed-many-drivers";

// Creates known-password test accounts — must never touch a production database.
if (process.env.NODE_ENV === "production") {
  console.error("Refusing to run seed script with NODE_ENV=production");
  process.exit(1);
}

async function seed() {
  await seedManyDrivers();

  const passwordHash = await bcrypt.hash("password123", 10);
  const phone = "+251911999000";

  const customer = await prisma.user.upsert({
    where: { phone },
    create: {
      id: crypto.randomUUID(),
      role: "customer",
      fullName: "Sample Customer",
      phone,
      passwordHash,
      status: "verified",
    },
    update: {
      role: "customer",
      fullName: "Sample Customer",
      status: "verified",
    },
  });

  const shipment = await createShipment(customer.id, {
    cargoType: "General Goods",
    truckType: "TRUCK",
    deliveryUrgency: "standard",
    pickupSchedule: new Date(Date.now() + 24 * 60 * 60 * 1000),
    cargoDescription: "Sample shipment for matching candidates",
    weightKg: 1200,
    volumeM3: 8,
    fragile: false,
    requiresLiftgate: false,
    pickup: {
      label: "Pickup hub",
      addressLine1: "Megenagna",
      city: "Addis Ababa",
      region: "Addis Ababa",
      country: "Ethiopia",
      latitude: 8.9806,
      longitude: 38.7578,
    },
    destination: {
      label: "Dropoff hub",
      addressLine1: "Bole",
      city: "Addis Ababa",
      region: "Addis Ababa",
      country: "Ethiopia",
      latitude: 8.995,
      longitude: 38.785,
    },
  });

  const result = await matchingService.start(shipment.id);

  console.log("Created shipment:", shipment.id);
  console.log("Matching result:", JSON.stringify(result, null, 2));
}

seed()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });