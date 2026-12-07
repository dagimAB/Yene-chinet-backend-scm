import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer, createTestDriver, createTestVehicle } from "./test-helpers";
import axios from "axios";

describe("Trip route origin validation (F5)", () => {
  let adminToken: string;
  let customerToken: string;
  let trip: any;

  beforeAll(async () => {
    adminToken = (await createTestAdmin()).token;
    customerToken = (await createTestCustomer()).token;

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

    const customer = await createTestCustomer();
    const driver = await createTestDriver();
    const vehicle = await createTestVehicle(driver.user.id);
    const freightRequest = await prisma.freightRequest.create({
      data: {
        requestNo: `REQ_ROUTE_${Date.now()}`,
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
        assignedDriverUserId: driver.user.id,
        assignedVehicleId: vehicle.id,
        status: "in_transit",
        startedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const get = (query: Record<string, string>) =>
    request(app)
      .get(`/api/v1/trips/${trip.id}/route`)
      .query(query)
      .set("Authorization", `Bearer ${adminToken}`);

  it("accepts valid coordinates", async () => {
    const res = await get({ originLat: "9.02", originLng: "38.755" });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.polyline)).toBe(true);
  });

  it("still allows omitting origin entirely (falls back to pickup)", async () => {
    const res = await request(app)
      .get(`/api/v1/trips/${trip.id}/route`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
  });

  it.each([
    ["latitude above range", { originLat: "91", originLng: "38.7" }],
    ["latitude below range", { originLat: "-91", originLng: "38.7" }],
    ["longitude above range", { originLat: "9.0", originLng: "181" }],
    ["longitude below range", { originLat: "9.0", originLng: "-181" }],
    ["non-numeric latitude", { originLat: "abc", originLng: "38.7" }],
    ["non-numeric longitude", { originLat: "9.0", originLng: "abc" }],
    ["infinite latitude", { originLat: "Infinity", originLng: "38.7" }],
    ["NaN latitude", { originLat: "NaN", originLng: "38.7" }],
    ["origin injection attempt", { originLat: "9.0;9.5,9.6", originLng: "38.7" }],
  ])("rejects %s", async (_label, query) => {
    const res = await get(query as Record<string, string>);
    expect(res.status).toBe(400);
  });

  it("rejects a half-supplied coordinate pair", async () => {
    await get({ originLat: "9.02" }).expect(400);
    await get({ originLng: "38.755" }).expect(400);
  });

  it("rejects a non-uuid tripId", async () => {
    const res = await request(app)
      .get("/api/v1/trips/not-a-uuid/route")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(400);
  });

  it("throttles sustained route lookups per user", async () => {
    // This asserts rate-limit behaviour, not routing. Stub the OSRM call so the
    // 75-request loop cannot be slowed by (or drift across a window boundary
    // because of) real network latency.
    const osrmSpy = jest.spyOn(axios, "get").mockResolvedValue({
      data: {
        routes: [
          {
            geometry: {
              coordinates: [
                [38.755, 9.02],
                [38.75, 9.03],
              ],
            },
            distance: 3000,
            duration: 600,
          },
        ],
      },
    } as any);

    try {
      let ok = 0;
      let limited = 0;
      for (let i = 0; i < 75; i++) {
        const res = await get({ originLat: "9.02", originLng: "38.755" });
        if (res.status === 200) ok++;
        else if (res.status === 429) limited++;
      }

      expect(ok).toBeGreaterThan(0);
      expect(ok).toBeLessThanOrEqual(60);
      expect(limited).toBeGreaterThan(0);
    } finally {
      osrmSpy.mockRestore();
    }
  });

  it("does not leak routing for an unrelated customer", async () => {
    const res = await request(app)
      .get(`/api/v1/trips/${trip.id}/route`)
      .query({ originLat: "9.02", originLng: "38.755" })
      .set("Authorization", `Bearer ${customerToken}`);
    expect(res.status).toBe(403);
  });
});