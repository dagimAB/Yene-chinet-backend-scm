import prisma from "../src/config/prisma";
import { matchingService } from "../src/modules/driver-matching-engine/services/matching";

jest.setTimeout(60000);

const shipmentIds: string[] = [];
const vehicleIds: string[] = [];
const locationIds: string[] = [];

let sequence = 0;
const unique = () => `${Date.now()}_${sequence++}_${Math.floor(Math.random() * 10000)}`;

async function createDriver(withVehicle = true) {
  const suffix = unique();
  const user = await prisma.user.create({
    data: {
      role: "driver",
      fullName: `Accept Test Driver ${suffix}`,
      email: `accept_driver_${suffix}@yenechinet.com`,
      phone: `+2519${Math.floor(10000000 + Math.random() * 89999999)}`,
      passwordHash: "not-used-in-tests",
      status: "verified",
      driverProfile: {
        create: {
          nationalIdNumber: `NID_${suffix}`,
          licenseNumber: `DL_${suffix}`,
          approvalStatus: "verified",
          onlineStatus: true,
          isEligibleForMatching: true,
          ratingAvg: 4.8,
          penaltyBalance: 0,
        },
      },
    },
    include: { driverProfile: true },
  });

  if (!withVehicle) return { user, vehicle: null };

  const vehicle = await prisma.vehicle.create({
    data: {
      plateNumber: `AA_${suffix}`,
      vin: `VIN_${suffix}`,
      vehicleType: "MEDIUM_TRUCK",
      brand: "Isuzu",
      model: "NPR",
      year: 2022,
      capacityKg: 3500,
      capacityM3: 15,
      status: "active",
      ownerUserId: user.id,
    },
  });
  vehicleIds.push(vehicle.id);

  await prisma.driverProfile.update({
    where: { userId: user.id },
    data: { activeVehicleId: vehicle.id },
  });

  return { user, vehicle };
}

async function createShipment() {
  const suffix = unique();
  const pickup = await prisma.location.create({
    data: {
      addressLine1: "Bole",
      city: "Addis Ababa",
      country: "Ethiopia",
      latitude: 9.0012,
      longitude: 38.7845,
    },
  });
  const dropoff = await prisma.location.create({
    data: {
      addressLine1: "Piassa",
      city: "Addis Ababa",
      country: "Ethiopia",
      latitude: 9.034,
      longitude: 38.746,
    },
  });
  locationIds.push(pickup.id, dropoff.id);

  const customerSuffix = unique();
  const customer = await prisma.user.create({
    data: {
      role: "customer",
      fullName: `Accept Test Customer ${customerSuffix}`,
      email: `accept_customer_${customerSuffix}@yenechinet.com`,
      phone: `+2519${Math.floor(10000000 + Math.random() * 89999999)}`,
      passwordHash: "not-used-in-tests",
      status: "verified",
    },
  });

  const shipment = await prisma.freightRequest.create({
    data: {
      requestNo: `REQ_${suffix}`,
      customerUserId: customer.id,
      pickupLocationId: pickup.id,
      dropoffLocationId: dropoff.id,
      cargoType: "general",
      weightKg: 1000,
      volumeM3: 5,
      estimatedPrice: 1200,
      totalPrice: 1200,
      currency: "ETB",
      status: "matching",
      scheduleType: "instant",
    },
  });
  shipmentIds.push(shipment.id);
  return shipment;
}

async function createOffer(
  shipmentId: string,
  driverUserId: string,
  options: { status?: "sent" | "viewed" | "accepted"; expiresInMs?: number } = {},
) {
  return prisma.driverOffer.create({
    data: {
      freightRequestId: shipmentId,
      driverUserId,
      status: options.status ?? "sent",
      score: 0.9,
      distanceMeters: 1500,
      etaSeconds: 300,
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + (options.expiresInMs ?? 10 * 60 * 1000)),
    },
  });
}

describe("Offer acceptance", () => {
  afterAll(async () => {
    await prisma.driverOffer.deleteMany({
      where: { freightRequestId: { in: shipmentIds } },
    });
    await prisma.trip.deleteMany({
      where: { freightRequestId: { in: shipmentIds } },
    });
    await prisma.matchingRun.deleteMany({
      where: { freightRequestId: { in: shipmentIds } },
    });
    await prisma.freightRequest.deleteMany({ where: { id: { in: shipmentIds } } });
    await prisma.vehicle.deleteMany({ where: { id: { in: vehicleIds } } });
    await prisma.location.deleteMany({ where: { id: { in: locationIds } } });
    await prisma.$disconnect();
  });

  it("accepts an offer atomically and locks the agreed price", async () => {
    const driver = await createDriver();
    const shipment = await createShipment();
    const offer = await createOffer(shipment.id, driver.user.id);

    const result = await matchingService.acceptOffer(offer.id, driver.user.id);

    const [updatedShipment, trip, updatedOffer, profile] = await Promise.all([
      prisma.freightRequest.findUnique({ where: { id: shipment.id } }),
      prisma.trip.findUnique({ where: { freightRequestId: shipment.id } }),
      prisma.driverOffer.findUnique({ where: { id: offer.id } }),
      prisma.driverProfile.findUnique({ where: { userId: driver.user.id } }),
    ]);

    expect(result.tripId).toBe(trip?.id);
    expect(updatedShipment?.status).toBe("driver_assigned");
    expect(updatedShipment?.lockedPrice).toBe(1200);
    expect(updatedShipment?.totalPrice).toBe(1200);
    expect(updatedShipment?.lockedAt).not.toBeNull();
    expect(trip?.assignedDriverUserId).toBe(driver.user.id);
    expect(updatedOffer?.status).toBe("accepted");
    expect(profile?.acceptedJobs).toBe(1);
  });

  it("is idempotent when the same driver retries the accepted offer", async () => {
    const driver = await createDriver();
    const shipment = await createShipment();
    const offer = await createOffer(shipment.id, driver.user.id);

    const first = await matchingService.acceptOffer(offer.id, driver.user.id);
    const second = await matchingService.acceptOffer(offer.id, driver.user.id);

    const [tripCount, updatedShipment, profile] = await Promise.all([
      prisma.trip.count({ where: { freightRequestId: shipment.id } }),
      prisma.freightRequest.findUnique({ where: { id: shipment.id } }),
      prisma.driverProfile.findUnique({ where: { userId: driver.user.id } }),
    ]);

    expect(second.tripId).toBe(first.tripId);
    expect(tripCount).toBe(1);
    expect(updatedShipment?.lockedPrice).toBe(1200);
    expect(profile?.acceptedJobs).toBe(1);
  });

  it("rejects acceptance by a different driver without creating a second trip", async () => {
    const winner = await createDriver();
    const loser = await createDriver();
    const shipment = await createShipment();
    const winnerOffer = await createOffer(shipment.id, winner.user.id);
    const loserOffer = await createOffer(shipment.id, loser.user.id);

    await matchingService.acceptOffer(winnerOffer.id, winner.user.id);

    await expect(
      matchingService.acceptOffer(loserOffer.id, loser.user.id),
    ).rejects.toMatchObject({ statusCode: 409 });

    const [tripCount, trip, loserAfter] = await Promise.all([
      prisma.trip.count({ where: { freightRequestId: shipment.id } }),
      prisma.trip.findUnique({ where: { freightRequestId: shipment.id } }),
      prisma.driverOffer.findUnique({ where: { id: loserOffer.id } }),
    ]);

    expect(tripCount).toBe(1);
    expect(trip?.assignedDriverUserId).toBe(winner.user.id);
    expect(loserAfter?.status).toBe("withdrawn");
  });

  it("does not claim the shipment when the offer has expired", async () => {
    const driver = await createDriver();
    const shipment = await createShipment();
    const offer = await createOffer(shipment.id, driver.user.id, {
      expiresInMs: -60 * 1000,
    });

    await expect(
      matchingService.acceptOffer(offer.id, driver.user.id),
    ).rejects.toMatchObject({ statusCode: 409, message: "Offer expired" });

    const [updatedShipment, tripCount] = await Promise.all([
      prisma.freightRequest.findUnique({ where: { id: shipment.id } }),
      prisma.trip.count({ where: { freightRequestId: shipment.id } }),
    ]);

    expect(updatedShipment?.status).toBe("matching");
    expect(updatedShipment?.lockedPrice).toBeNull();
    expect(tripCount).toBe(0);
  });

  it("rolls the claim back when the driver has no active vehicle", async () => {
    const driver = await createDriver(false);
    const shipment = await createShipment();
    const offer = await createOffer(shipment.id, driver.user.id);

    await expect(
      matchingService.acceptOffer(offer.id, driver.user.id),
    ).rejects.toMatchObject({ statusCode: 422 });

    const [updatedShipment, tripCount, updatedOffer, profile] = await Promise.all([
      prisma.freightRequest.findUnique({ where: { id: shipment.id } }),
      prisma.trip.count({ where: { freightRequestId: shipment.id } }),
      prisma.driverOffer.findUnique({ where: { id: offer.id } }),
      prisma.driverProfile.findUnique({ where: { userId: driver.user.id } }),
    ]);

    expect(updatedShipment?.status).toBe("matching");
    expect(updatedShipment?.lockedPrice).toBeNull();
    expect(tripCount).toBe(0);
    expect(updatedOffer?.status).toBe("sent");
    expect(profile?.acceptedJobs).toBe(0);
  });

  it("rejects an offer that belongs to another driver", async () => {
    const owner = await createDriver();
    const other = await createDriver();
    const shipment = await createShipment();
    const offer = await createOffer(shipment.id, owner.user.id);

    await expect(
      matchingService.acceptOffer(offer.id, other.user.id),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("allows exactly one winner when two drivers accept concurrently", async () => {
    const first = await createDriver();
    const second = await createDriver();
    const shipment = await createShipment();
    const firstOffer = await createOffer(shipment.id, first.user.id);
    const secondOffer = await createOffer(shipment.id, second.user.id);

    const outcomes = await Promise.allSettled([
      matchingService.acceptOffer(firstOffer.id, first.user.id),
      matchingService.acceptOffer(secondOffer.id, second.user.id),
    ]);

    const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason?.statusCode).toBe(409);

    const [tripCount, trip] = await Promise.all([
      prisma.trip.count({ where: { freightRequestId: shipment.id } }),
      prisma.trip.findUnique({ where: { freightRequestId: shipment.id } }),
    ]);

    expect(tripCount).toBe(1);
    expect(trip?.assignedDriverUserId).toBeDefined();
  });
});
