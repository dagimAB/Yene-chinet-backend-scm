import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import {
  createTestCustomer,
  createTestDriver,
  createTestVehicle,
} from "./test-helpers";

const createShipment = async (customerUserId: string) => {
  const pickup = await prisma.location.create({
    data: {
      addressLine1: "Bole Medhanialem",
      city: "Addis Ababa",
      country: "Ethiopia",
      latitude: 9.0012,
      longitude: 38.7845,
    },
  });
  const dropoff = await prisma.location.create({
    data: {
      addressLine1: "Adama Cargo Terminal",
      city: "Adama",
      country: "Ethiopia",
      latitude: 8.5401,
      longitude: 39.2699,
    },
  });

  return prisma.freightRequest.create({
    data: {
      requestNo: `TRIPTEST_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      customerUserId,
      pickupLocationId: pickup.id,
      dropoffLocationId: dropoff.id,
      cargoType: "General Cargo",
      status: "in_transit",
    },
  });
};

describe("Driver Trips API", () => {
  let driverToken: string;
  let driver: any;
  let customer: any;
  let vehicle: any;
  let activeTrip: any;
  let deliveredTrip: any;

  beforeAll(async () => {
    const drv = await createTestDriver();
    driver = drv.user;
    driverToken = drv.token;

    const cust = await createTestCustomer();
    customer = cust.user;

    vehicle = await createTestVehicle(driver.id);

    const activeShipment = await createShipment(customer.id);
    activeTrip = await prisma.trip.create({
      data: {
        freightRequestId: activeShipment.id,
        assignedDriverUserId: driver.id,
        assignedVehicleId: vehicle.id,
        status: "arrived_at_dropoff",
      },
    });

    const deliveredShipment = await createShipment(customer.id);
    deliveredTrip = await prisma.trip.create({
      data: {
        freightRequestId: deliveredShipment.id,
        assignedDriverUserId: driver.id,
        assignedVehicleId: vehicle.id,
        status: "delivered",
      },
    });
  });

  afterAll(async () => {
    await prisma.trip.deleteMany({
      where: { id: { in: [activeTrip.id, deliveredTrip.id] } },
    });
    await prisma.freightRequest.deleteMany({
      where: { customerUserId: customer.id },
    });
    await prisma.$disconnect();
  });

  describe("GET /api/v1/trips/my?status=active", () => {
    it("should include trips that have arrived at the dropoff", async () => {
      const res = await request(app)
        .get("/api/v1/trips/my")
        .query({ status: "active" })
        .set("Authorization", `Bearer ${driverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const tripIds = (res.body.data.trips as Array<{ id: string }>).map(
        (t) => t.id,
      );
      expect(tripIds).toContain(activeTrip.id);
      expect(tripIds).not.toContain(deliveredTrip.id);
    });
  });
});