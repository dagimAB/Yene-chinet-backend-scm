import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestDriver, createTestVehicle } from "./test-helpers";

describe("GET /api/v1/trips/my status filter (F6)", () => {
  let driver: any;
  let token: string;
  const createdTripIds: string[] = [];

  beforeAll(async () => {
    driver = await createTestDriver();
    token = driver.token;
    const vehicle = await createTestVehicle(driver.user.id);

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

    const makeTrip = async (status: any, tag: string) => {
      const fr = await prisma.freightRequest.create({
        data: {
          requestNo: `REQ_${tag}_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          customerUserId: driver.user.id,
          pickupLocationId: pickup.id,
          dropoffLocationId: dropoff.id,
          cargoType: "Electronics",
          cargoDescription: "Monitors",
          weightKg: 10,
          estimatedPrice: 100,
          totalPrice: 100,
          serviceFee: 10,
          status: "in_transit",
        },
      });
      const trip = await prisma.trip.create({
        data: {
          freightRequestId: fr.id,
          assignedDriverUserId: driver.user.id,
          assignedVehicleId: vehicle.id,
          status,
          startedAt: new Date(),
        },
      });
      createdTripIds.push(trip.id);
      return trip;
    };

    await makeTrip("in_transit", "A");
    await makeTrip("delivered", "B");
    await makeTrip("assigned", "C");
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const list = (query: Record<string, string> = {}) =>
    request(app)
      .get("/api/v1/trips/my")
      .query(query)
      .set("Authorization", `Bearer ${token}`);

  const statusesOf = (body: any) =>
    (body.data?.trips ?? body.data ?? []).map((t: any) => t.status).sort();

  it("returns only the requested status", async () => {
    const res = await list({ status: "in_transit" }).expect(200);
    expect(statusesOf(res.body)).toEqual(["in_transit"]);
  });

  it("supports a comma-separated list", async () => {
    const res = await list({ status: "in_transit,delivered" }).expect(200);
    expect(statusesOf(res.body)).toEqual(["delivered", "in_transit"]);
  });

  it("expands the active shorthand to the non-terminal statuses", async () => {
    const res = await list({ status: "active" }).expect(200);
    const statuses = statusesOf(res.body);

    expect(statuses).toContain("in_transit");
    expect(statuses).toContain("assigned");
    // Terminal trips must not be part of "active".
    expect(statuses).not.toContain("delivered");
  });

  it("accepts 'active' mixed with explicit statuses", async () => {
    const res = await list({ status: "active,delivered" }).expect(200);
    const statuses = statusesOf(res.body);

    expect(statuses).toContain("delivered");
    expect(statuses).toContain("in_transit");
  });

  it("applies the page/limit defaults from the schema", async () => {
    const res = await list().expect(200);
    expect(res.body.meta?.limit ?? res.body.data?.limit).toBe(20);
  });

  it("honours an explicit limit", async () => {
    const res = await list({ limit: "1" }).expect(200);
    const trips = res.body.data?.trips ?? res.body.data ?? [];
    expect(trips.length).toBeLessThanOrEqual(1);
  });

  it.each([
    ["unknown status", { status: "not_a_real_status" }],
    ["injected Prisma filter", { status: 'in_transit","status":"delivered' }],
    ["empty status list", { status: "," }],
    ["limit above maximum", { limit: "5000" }],
    ["negative limit", { limit: "-1" }],
  ])("rejects %s with 400", async (_label, query) => {
    await list(query as Record<string, string>).expect(400);
  });

  it("normalizes status casing", async () => {
    const res = await list({ status: "IN_TRANSIT" }).expect(200);
    expect(statusesOf(res.body)).toEqual(["in_transit"]);
  });
});