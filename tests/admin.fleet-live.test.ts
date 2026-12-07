import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer, createTestDriver, createTestVehicle } from "./test-helpers";
import { geolocationService } from "../src/modules/driver-matching-engine/services/geo";

jest.mock("../src/modules/driver-matching-engine/services/geo", () => ({
  geolocationService: {
    getFleetSnapshot: jest.fn(),
    getLatestLocation: jest.fn(),
  },
}));

const getFleetSnapshot = geolocationService.getFleetSnapshot as jest.Mock;
const getLatestLocation = geolocationService.getLatestLocation as jest.Mock;

describe("GET /api/v1/admin/fleet/live", () => {
  let adminToken: string;
  let customerToken: string;
  let assignedDriver: any;
  let idleDriver: any;
  let trip: any;

  beforeAll(async () => {
    adminToken = (await createTestAdmin()).token;
    customerToken = (await createTestCustomer()).token;

    assignedDriver = (await createTestDriver()).user;
    idleDriver = (await createTestDriver()).user;
    const vehicle = await createTestVehicle(assignedDriver.id);

    const customer = await createTestCustomer();
    const pickup = await prisma.location.create({
      data: {
        addressLine1: "Kazanchis",
        city: "Addis Ababa",
        country: "Ethiopia",
        latitude: 9.015,
        longitude: 38.765,
      },
    });
    const dropoff = await prisma.location.create({
      data: {
        addressLine1: "Piassa",
        city: "Addis Ababa",
        country: "Ethiopia",
        latitude: 9.035,
        longitude: 38.745,
      },
    });

    const freightRequest = await prisma.freightRequest.create({
      data: {
        requestNo: `REQ_${Date.now()}`,
        customerUserId: customer.user.id,
        pickupLocationId: pickup.id,
        dropoffLocationId: dropoff.id,
        cargoType: "Electronics",
        cargoDescription: "Monitors",
        weightKg: 200,
        estimatedPrice: 1500,
        totalPrice: 1500,
        serviceFee: 150,
        status: "in_transit",
      },
    });

    trip = await prisma.trip.create({
      data: {
        freightRequestId: freightRequest.id,
        assignedDriverUserId: assignedDriver.id,
        assignedVehicleId: vehicle.id,
        status: "in_transit",
        startedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(() => {
    getFleetSnapshot.mockResolvedValue([]);
    getLatestLocation.mockResolvedValue(null);
  });

  const position = (driverUserId: string, timestamp = Date.now()) => ({
    driverUserId,
    latitude: 9.0192,
    longitude: 38.7525,
    timestamp,
  });

  it("rejects unauthenticated requests", async () => {
    const res = await request(app).get("/api/v1/admin/fleet/live");
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  });

  it("rejects non-admin callers", async () => {
    const res = await request(app)
      .get("/api/v1/admin/fleet/live")
      .set("Authorization", `Bearer ${customerToken}`);

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  });

  it("returns an array of fleet entries", async () => {
    const res = await request(app)
      .get("/api/v1/admin/fleet/live")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it("marks a broadcasting driver on an active trip as en route", async () => {
    getFleetSnapshot.mockResolvedValue([position(assignedDriver.id)]);

    const res = await request(app)
      .get("/api/v1/admin/fleet/live")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    const entry = res.body.data.find((d: any) => d.driverId === assignedDriver.id);
    expect(entry).toBeDefined();
    expect(entry.lat).toBeCloseTo(9.0192);
    expect(entry.lng).toBeCloseTo(38.7525);
    expect(entry.isOnline).toBe(true);
    expect(entry.activeTripId).toBe(trip.id);
    expect(typeof entry.updatedAt).toBe("string");
  });

  it("leaves a driver with no active trip off the en route filter", async () => {
    getFleetSnapshot.mockResolvedValue([position(idleDriver.id)]);

    const res = await request(app)
      .get("/api/v1/admin/fleet/live")
      .set("Authorization", `Bearer ${adminToken}`);

    const entry = res.body.data.find((d: any) => d.driverId === idleDriver.id);
    expect(entry).toBeDefined();
    expect(entry.activeTripId).toBeNull();
    expect(entry.isOnline).toBe(true);
  });

  it("backfills a mid-trip driver missing from the online snapshot", async () => {
    getFleetSnapshot.mockResolvedValue([]);
    getLatestLocation.mockResolvedValue({
      latitude: 9.02,
      longitude: 38.76,
      timestamp: Date.now(),
    });

    const res = await request(app)
      .get("/api/v1/admin/fleet/live")
      .set("Authorization", `Bearer ${adminToken}`);

    const entry = res.body.data.find((d: any) => d.driverId === assignedDriver.id);
    expect(entry).toBeDefined();
    expect(entry.isOnline).toBe(false);
    expect(entry.activeTripId).toBe(trip.id);
  });

  it("drops a mid-trip driver whose last position is stale", async () => {
    getFleetSnapshot.mockResolvedValue([]);
    getLatestLocation.mockResolvedValue({
      latitude: 9.02,
      longitude: 38.76,
      timestamp: Date.now() - 10 * 60 * 1000,
    });

    const res = await request(app)
      .get("/api/v1/admin/fleet/live")
      .set("Authorization", `Bearer ${adminToken}`);

    const entry = res.body.data.find((d: any) => d.driverId === assignedDriver.id);
    expect(entry).toBeUndefined();
  });
});
