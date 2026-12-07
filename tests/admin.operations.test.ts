import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer, createTestDriver, createTestVehicle } from "./test-helpers";

describe("Admin Operations Tracking (Shipments & Trips) APIs", () => {
  let adminToken: string;
  let testCustomer: any;
  let testDriver: any;
  let testVehicle: any;
  let freightRequest: any;
  let trip: any;

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const cust = await createTestCustomer();
    testCustomer = cust.user;

    const drv = await createTestDriver();
    testDriver = drv.user;

    testVehicle = await createTestVehicle(testDriver.id);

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

    freightRequest = await prisma.freightRequest.create({
      data: {
        requestNo: `REQ_${Date.now()}`,
        customerUserId: testCustomer.id,
        pickupLocationId: pickup.id,
        dropoffLocationId: dropoff.id,
        cargoType: "Electronics",
        cargoDescription: "Batch of Monitors",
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
        assignedDriverUserId: testDriver.id,
        assignedVehicleId: testVehicle.id,
        status: "in_transit",
        startedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/admin/requests", () => {
    it("should list all freight requests with pagination", async () => {
      const res = await request(app)
        .get("/api/v1/admin/requests")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body).toHaveProperty("meta");
    });

    it("should filter freight requests by cargoType", async () => {
      const res = await request(app)
        .get("/api/v1/admin/requests")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ cargoType: "Electronics" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("GET /api/v1/admin/requests/:id", () => {
    it("should return detailed freight request including locations and trip", async () => {
      const res = await request(app)
        .get(`/api/v1/admin/requests/${freightRequest.id}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(freightRequest.id);
      expect(res.body.data).toHaveProperty("pickupLocation");
      expect(res.body.data).toHaveProperty("dropoffLocation");
    });
  });

  describe("POST /api/v1/admin/requests/:id/cancel", () => {
    it("should forcibly cancel a request and update associated trip", async () => {
      const res = await request(app)
        .post(`/api/v1/admin/requests/${freightRequest.id}/cancel`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ reason: "Customer requested cancellation via call center" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("cancelled");

      const updatedTrip = await prisma.trip.findUnique({ where: { id: trip.id } });
      expect(updatedTrip?.status).toBe("cancelled");
    });
  });

  const createTripForStatus = async (status: string) => {
    const requestRow = await prisma.freightRequest.create({
      data: {
        requestNo: `REQ_${status}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
        customerUserId: testCustomer.id,
        pickupLocationId: freightRequest.pickupLocationId,
        dropoffLocationId: freightRequest.dropoffLocationId,
        cargoType: "Electronics",
        cargoDescription: "Status filter fixture",
        weightKg: 10,
        estimatedPrice: 100,
        totalPrice: 100,
        serviceFee: 10,
        status: "in_transit",
      },
    });

    return prisma.trip.create({
      data: {
        freightRequestId: requestRow.id,
        assignedDriverUserId: testDriver.id,
        assignedVehicleId: testVehicle.id,
        status: status as any,
      },
    });
  };

  describe("GET /api/v1/admin/trips", () => {
    it("should list active trips", async () => {
      const res = await request(app)
        .get("/api/v1/admin/trips")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it("should filter by a single status without changing existing behaviour", async () => {
      const activeTrip = await createTripForStatus("cargo_picked");

      const res = await request(app)
        .get("/api/v1/admin/trips")
        .query({ status: "cargo_picked" })
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.every((t: any) => t.status === "cargo_picked")).toBe(true);
      expect(res.body.data.some((t: any) => t.id === activeTrip.id)).toBe(true);
    });

    it("should accept a comma-separated status list and exclude terminal statuses", async () => {
      const activeTrip = await createTripForStatus("in_transit");
      const terminalTrip = await createTripForStatus("delivered");
      const cancelledTrip = await createTripForStatus("cancelled");

      const res = await request(app)
        .get("/api/v1/admin/trips")
        .query({ status: "assigned,driver_arriving,cargo_picked,in_transit,arrived_at_dropoff" })
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const ids = res.body.data.map((t: any) => t.id);
      expect(ids).toContain(activeTrip.id);
      expect(ids).not.toContain(terminalTrip.id);
      expect(ids).not.toContain(cancelledTrip.id);
      expect(
        res.body.data.every((t: any) => t.status !== "delivered" && t.status !== "cancelled"),
      ).toBe(true);
    });

    it("should reject an unknown status value", async () => {
      const res = await request(app)
        .get("/api/v1/admin/trips")
        .query({ status: "in_transit,not_a_real_status" })
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/v1/trips/:id/route", () => {
    it("should let an admin fetch the route even though they are not a trip participant", async () => {
      const res = await request(app)
        .get(`/api/v1/trips/${trip.id}/route`)
        .query({ originLat: 9.02, originLng: 38.755 })
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.polyline)).toBe(true);
      expect(res.body.data.polyline.length).toBeGreaterThan(1);
      expect(typeof res.body.data.distanceKm).toBe("number");
      expect(typeof res.body.data.durationMin).toBe("number");
    });

    it("should still forbid an unrelated non-admin user", async () => {
      const outsider = await createTestCustomer();

      const res = await request(app)
        .get(`/api/v1/trips/${trip.id}/route`)
        .set("Authorization", `Bearer ${outsider.token}`);

      expect(res.status).toBe(403);
    });
  });

  describe("GET /api/v1/admin/trips/:id", () => {
    it("should retrieve full trip details", async () => {
      const res = await request(app)
        .get(`/api/v1/admin/trips/${trip.id}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(trip.id);
      expect(res.body.data).toHaveProperty("assignedDriver");
      expect(res.body.data).toHaveProperty("assignedVehicle");
    });
  });
});
