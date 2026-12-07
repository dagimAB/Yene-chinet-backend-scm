import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import {
  createTestAdmin,
  createTestCustomer,
  createTestDriver,
  createTestVehicle,
} from "./test-helpers";

/**
 * Phase 1 — dispute complainant attribution.
 *
 * The admin dashboard reads `openedByRole`/`openedById`. Those columns did not
 * exist, so the UI always fell through to the customer branch and mislabelled
 * driver-filed disputes. These tests pin the write path (who filed) and the read
 * path (what the admin list returns).
 */
describe("Dispute complainant attribution (Phase 1)", () => {
  let admin: any;
  let adminToken: string;
  let driver: any;
  let driverToken: string;
  let customer: any;
  let customerToken: string;
  let vehicle: any;

  const tripIds: string[] = [];
  const disputeIds: string[] = [];

  const makeTrip = async (customerUserId: string, status: any = "in_transit") => {
    const pickup = await prisma.location.create({
      data: {
        addressLine1: "Bole",
        city: "Addis Ababa",
        country: "Ethiopia",
        latitude: 9.0,
        longitude: 38.74,
      },
    });
    const dropoff = await prisma.location.create({
      data: {
        addressLine1: "Sarbet",
        city: "Addis Ababa",
        country: "Ethiopia",
        latitude: 9.02,
        longitude: 38.78,
      },
    });
    const fr = await prisma.freightRequest.create({
      data: {
        requestNo: `DISP_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
        customerUserId,
        pickupLocationId: pickup.id,
        dropoffLocationId: dropoff.id,
        cargoType: "Electronics",
        cargoDescription: "Monitors",
        weightKg: 12,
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
    tripIds.push(trip.id);
    return trip;
  };

  // reason is a stable category key since Phase 2; description carries the text.
  const fileDispute = (tripId: string, token: string, description: string) =>
    request(app)
      .post(`/api/v1/trips/${tripId}/dispute`)
      .set("Authorization", `Bearer ${token}`)
      .send({ reason: "service", description });

  beforeAll(async () => {
    admin = await createTestAdmin();
    adminToken = admin.token;
    driver = await createTestDriver();
    driverToken = driver.token;
    customer = await createTestCustomer();
    customerToken = customer.token;
    vehicle = await createTestVehicle(driver.user.id);
  });

  afterAll(async () => {
    await prisma.dispute.deleteMany({ where: { id: { in: disputeIds } } });
    await prisma.trip.deleteMany({ where: { id: { in: tripIds } } });
    await prisma.$disconnect();
  });

  const trackDisputeId = async (tripId: string) => {
    const row = await prisma.dispute.findFirst({
      where: { tripId },
      orderBy: { createdAt: "desc" },
    });
    if (row) disputeIds.push(row.id);
    return row;
  };

  it("records openedByRole=driver when the driver files", async () => {
    const trip = await makeTrip(customer.user.id);
    await fileDispute(trip.id, driverToken, "Customer was not at pickup").expect(201);

    const row = await trackDisputeId(trip.id);
    expect(row?.openedByRole).toBe("driver");
    expect(row?.openedById).toBe(driver.user.id);
  });

  it("records openedByRole=customer when the customer files", async () => {
    const trip = await makeTrip(customer.user.id);
    await fileDispute(trip.id, customerToken, "Cargo arrived damaged").expect(201);

    const row = await trackDisputeId(trip.id);
    expect(row?.openedByRole).toBe("customer");
    expect(row?.openedById).toBe(customer.user.id);
  });

  it("keeps driverId/customerId as trip parties, distinct from the opener", async () => {
    const trip = await makeTrip(customer.user.id);
    await fileDispute(trip.id, driverToken, "Service complaint").expect(201);

    const row = await trackDisputeId(trip.id);
    // Parties are the trip's; the opener is the caller. They must not be conflated.
    expect(row?.driverId).toBe(driver.user.id);
    expect(row?.customerId).toBe(customer.user.id);
    expect(row?.openedById).toBe(driver.user.id);
  });

  it("admin list exposes openedBy and openedByRole", async () => {
    const trip = await makeTrip(customer.user.id);
    await fileDispute(trip.id, driverToken, "Rude behaviour").expect(201);
    const created = await trackDisputeId(trip.id);

    const res = await request(app)
      .get("/api/v1/admin/disputes")
      .query({ limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    const found = res.body.data.find((d: any) => d.id === created?.id);
    expect(found).toBeDefined();
    expect(found.openedByRole).toBe("driver");
    expect(found.openedBy.id).toBe(driver.user.id);
    expect(found.openedBy.fullName).toBeTruthy();
  });

  it("filters by complainant=driver", async () => {
    const res = await request(app)
      .get("/api/v1/admin/disputes")
      .query({ complainant: "driver", limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body.data.length).toBeGreaterThan(0);
    for (const d of res.body.data) {
      expect(d.openedByRole).toBe("driver");
    }
  });

  it("filters by complainant=customer", async () => {
    const res = await request(app)
      .get("/api/v1/admin/disputes")
      .query({ complainant: "customer", limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body.data.length).toBeGreaterThan(0);
    for (const d of res.body.data) {
      expect(d.openedByRole).toBe("customer");
    }
  });

  it("rejects an invalid complainant filter", async () => {
    await request(app)
      .get("/api/v1/admin/disputes")
      .query({ complainant: "nobody" })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);
  });

  it("combines complainant and status filters", async () => {
    const res = await request(app)
      .get("/api/v1/admin/disputes")
      .query({ complainant: "driver", status: "open", limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    for (const d of res.body.data) {
      expect(d.openedByRole).toBe("driver");
      expect(d.status).toBe("open");
    }
  });

  it("returns legacy rows with null openedByRole without error", async () => {
    const trip = await makeTrip(customer.user.id);
    const legacy = await prisma.dispute.create({
      data: {
        tripId: trip.id,
        driverId: driver.user.id,
        customerId: customer.user.id,
        reason: "Legacy dispute created before attribution existed",
        status: "open",
        openedById: null,
        openedByRole: null,
      },
    });
    disputeIds.push(legacy.id);

    const res = await request(app)
      .get("/api/v1/admin/disputes")
      .query({ limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    const found = res.body.data.find((d: any) => d.id === legacy.id);
    expect(found).toBeDefined();
    expect(found.openedByRole).toBeNull();
    expect(found.openedBy).toBeNull();
  });

  it("a legacy row is excluded from the complainant filters", async () => {
    const res = await request(app)
      .get("/api/v1/admin/disputes")
      .query({ complainant: "driver", limit: 100 })
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body.data.some((d: any) => d.openedByRole === null)).toBe(false);
  });

  it("rejects a dispute from a user who is not part of the trip", async () => {
    const trip = await makeTrip(customer.user.id);
    const stranger = await createTestCustomer();
    await fileDispute(trip.id, stranger.token, "Not my trip").expect(403);
  });
});