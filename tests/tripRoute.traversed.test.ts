import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer, createTestDriver, createTestVehicle } from "./test-helpers";
import axios from "axios";

// Pickup and driver positions are deliberately far apart so a straight line
// between them is obviously not a road path.
const PICKUP = { latitude: 9.015, longitude: 38.765 };
const DRIVER_MOVED = { latitude: 9.03, longitude: 38.78 };

const OSRM_POLYLINE = {
  routes: [
    {
      geometry: {
        coordinates: [
          [38.765, 9.015],
          [38.77, 9.02],
          [38.78, 9.03],
        ],
      },
      distance: 5200,
      duration: 900,
    },
  ],
};

describe("Trip route traversed-leg geometry (Phase 4)", () => {
  let adminToken: string;
  let trip: any;

  let osrmCalls: string[] = [];
  let failPickupOriginCalls = false;

  beforeAll(async () => {
    adminToken = (await createTestAdmin()).token;

    const pickup = await prisma.location.create({
      data: { addressLine1: "Kazanchis", city: "Addis Ababa", country: "Ethiopia", ...PICKUP },
    });
    const dropoff = await prisma.location.create({
      data: {
        addressLine1: "Piassa",
        city: "Addis Ababa",
        country: "Ethiopia",
        latitude: 9.05,
        longitude: 38.73,
      },
    });

    const customer = await createTestCustomer();
    const driver = await createTestDriver();
    const vehicle = await createTestVehicle(driver.user.id);
    const freightRequest = await prisma.freightRequest.create({
      data: {
        requestNo: `REQ_TRAVERSED_${Date.now()}`,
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

  beforeEach(() => {
    osrmCalls = [];
    failPickupOriginCalls = false;

    jest.spyOn(axios, "get").mockImplementation(async (url: any) => {
      const href = String(url);
      osrmCalls.push(href);

      // The traversed leg is the only call that starts at the pickup point.
      const isTraversedLeg = href.includes(`/route/v1/driving/${PICKUP.longitude},${PICKUP.latitude};`);
      if (isTraversedLeg && failPickupOriginCalls) {
        throw new Error("OSRM unavailable for traversed leg");
      }
      return { data: OSRM_POLYLINE } as any;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const setStatus = (status: string) =>
    prisma.trip.update({ where: { id: trip.id }, data: { status: status as any } });

  const getRoute = (query: Record<string, string> = {}) =>
    request(app)
      .get(`/api/v1/trips/${trip.id}/route`)
      .query(query)
      .set("Authorization", `Bearer ${adminToken}`);

  const driverOriginQuery = {
    originLat: String(DRIVER_MOVED.latitude),
    originLng: String(DRIVER_MOVED.longitude),
  };

  it("returns road geometry for the pickup -> driver leg once cargo is picked up", async () => {
    await setStatus("in_transit");

    const res = await getRoute(driverOriginQuery).expect(200);

    expect(res.body.data.traversedSource).toBe("osrm_driving");
    expect(res.body.data.traversedPolyline).toEqual(
      expect.arrayContaining([[9.015, 38.765], [9.03, 38.78]]),
    );
    // The traversed leg must be routed pickup -> driver, not driver -> pickup.
    expect(
      osrmCalls.some((u) =>
        u.includes(`${PICKUP.longitude},${PICKUP.latitude};${DRIVER_MOVED.longitude},${DRIVER_MOVED.latitude}`),
      ),
    ).toBe(true);
  });

  it("covers every post-pickup status", async () => {
    for (const status of ["cargo_picked", "in_transit", "arrived_at_dropoff", "delivered"]) {
      await setStatus(status);
      const res = await getRoute(driverOriginQuery).expect(200);
      expect(res.body.data.traversedPolyline).toHaveLength(3);
    }
  });

  it("omits the traversed leg while the driver is still heading to pickup", async () => {
    for (const status of ["scheduled", "assigned", "driver_arriving"]) {
      await setStatus(status);
      const res = await getRoute(driverOriginQuery).expect(200);
      // Drawing a "traversed" line before pickup would misstate what was driven.
      expect(res.body.data.traversedPolyline).toBeUndefined();
      expect(res.body.data.traversedSource).toBeUndefined();
    }
  });

  it("omits the traversed leg for a cancelled trip", async () => {
    await setStatus("cancelled");
    const res = await getRoute(driverOriginQuery).expect(200);
    expect(res.body.data.traversedPolyline).toBeUndefined();
  });

  it("omits the traversed leg when no driver position is supplied", async () => {
    await setStatus("in_transit");
    const res = await getRoute().expect(200);
    expect(res.body.data.traversedPolyline).toBeUndefined();
  });

  it("omits the traversed leg while the driver is still sitting at pickup", async () => {
    await setStatus("in_transit");
    const res = await getRoute({
      originLat: String(PICKUP.latitude),
      originLng: String(PICKUP.longitude),
    }).expect(200);
    expect(res.body.data.traversedPolyline).toBeUndefined();
  });

  it("falls back to a two-point leg, clearly flagged, when OSRM fails for it", async () => {
    await setStatus("in_transit");
    failPickupOriginCalls = true;

    const res = await getRoute(driverOriginQuery).expect(200);

    expect(res.body.data.traversedSource).toBe("haversine_fallback");
    expect(res.body.data.traversedPolyline).toEqual([
      [PICKUP.latitude, PICKUP.longitude],
      [DRIVER_MOVED.latitude, DRIVER_MOVED.longitude],
    ]);
    // The remaining-route metrics must survive the partial failure.
    expect(res.body.data.source).toBe("osrm_driving");
    expect(res.body.data.polyline.length).toBeGreaterThan(1);
  });

  it("keeps the remaining route metrics untouched by the traversed leg", async () => {
    await setStatus("in_transit");

    const withDriver = await getRoute(driverOriginQuery).expect(200);
    const baseline = await getRoute().expect(200);

    // distanceKm/durationMin describe the remaining leg only.
    expect(withDriver.body.data.distanceKm).toBe(baseline.body.data.distanceKm);
    expect(withDriver.body.data.durationMin).toBe(baseline.body.data.durationMin);
  });
});