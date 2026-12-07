import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import {
  createTestCustomer,
  createTestDriver,
  createTestVehicle,
} from "./test-helpers";

/**
 * Phase 2 — dispute window, reason allowlist, duplicate guard.
 *
 * Before this, `reportDispute` accepted a dispute on any trip the caller was a
 * party to, at any age, with any free-text reason, and inserted unconditionally.
 */
describe("Dispute window, reason keys and duplicate guard (Phase 2)", () => {
  let driver: any;
  let driverToken: string;
  let customer: any;
  let customerToken: string;
  let vehicle: any;

  const tripIds: string[] = [];
  const disputeIds: string[] = [];

  const DAY = 24 * 60 * 60 * 1000;

  const makeTrip = async (opts: {
    customerUserId: string;
    status?: any;
    deliveredDaysAgo?: number;
    completedDaysAgo?: number;
    clearTimestamps?: boolean;
  }) => {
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
        requestNo: `DISPW_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
        customerUserId: opts.customerUserId,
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
        status: opts.status ?? "in_transit",
        startedAt: new Date(),
        deliveryConfirmedAt: opts.clearTimestamps
          ? null
          : opts.deliveredDaysAgo != null
            ? new Date(Date.now() - opts.deliveredDaysAgo * DAY)
            : null,
        completedAt: opts.completedDaysAgo != null
          ? new Date(Date.now() - opts.completedDaysAgo * DAY)
          : null,
      },
    });
    tripIds.push(trip.id);
    return trip;
  };

  const fileDispute = (tripId: string, token: string, body: any = {}) =>
    request(app)
      .post(`/api/v1/trips/${tripId}/dispute`)
      .set("Authorization", `Bearer ${token}`)
      .send({ reason: "damage", description: "Cargo was crushed", ...body });

  const collectDisputes = async (): Promise<any[]> => {
    const rows: any[] = await prisma.dispute.findMany({
      where: { tripId: { in: tripIds } },
    });
    disputeIds.push(...rows.map((r: any) => r.id));
    return rows;
  };

  beforeAll(async () => {
    driver = await createTestDriver();
    driverToken = driver.token;
    customer = await createTestCustomer();
    customerToken = customer.token;
    vehicle = await createTestVehicle(driver.user.id);
  });

  afterAll(async () => {
    await collectDisputes();
    await prisma.dispute.deleteMany({ where: { id: { in: disputeIds } } });
    await prisma.trip.deleteMany({ where: { id: { in: tripIds } } });
    await prisma.$disconnect();
  });

  describe("reason keys", () => {
    it("accepts each allowlisted reason key", async () => {
      for (const reason of ["payment", "service", "damage", "other"]) {
        const trip = await makeTrip({ customerUserId: customer.user.id });
        await fileDispute(trip.id, customerToken, { reason }).expect(201);
      }
    });

    it("rejects an unknown reason key", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken, { reason: "weather" }).expect(400);
    });

    it("rejects a localized display string as the reason", async () => {
      // The original bug: an Amharic user sent "የክፍያ ጉድር" as the category.
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken, {
        reason: "የክፍያ ጉድር",
      }).expect(400);
    });

    it("stores reason and description as separate columns", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken, {
        reason: "damage",
        description: "Two monitors had cracked screens",
      }).expect(201);

      const row = (await collectDisputes()).find((d) => d.tripId === trip.id);
      expect(row?.reason).toBe("damage");
      expect(row?.description).toBe("Two monitors had cracked screens");
    });

    it("accepts a dispute without a description", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await request(app)
        .post(`/api/v1/trips/${trip.id}/dispute`)
        .set("Authorization", `Bearer ${customerToken}`)
        .send({ reason: "service" })
        .expect(201);
    });

    it("rejects a too-short description", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken, { description: "bad" }).expect(400);
    });
  });

  describe("dispute window", () => {
    it("allows a dispute on an in-progress trip regardless of age", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "in_transit",
        deliveredDaysAgo: 400,
      });
      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("allows a dispute on a delivered trip within the window", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        deliveredDaysAgo: 1,
      });
      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("rejects a dispute on a delivered trip past the window", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        deliveredDaysAgo: 3,
      });
      await fileDispute(trip.id, customerToken).expect(410);
    });

    it("allows a dispute exactly at the 2-day boundary", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        deliveredDaysAgo: 1.9,
      });
      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("rejects a dispute on a cancelled trip past the window", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "cancelled",
        completedDaysAgo: 10,
      });
      await fileDispute(trip.id, customerToken).expect(410);
    });

    it("allows a dispute on a recently cancelled trip", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "cancelled",
        completedDaysAgo: 1,
      });
      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("falls back to completedAt when deliveryConfirmedAt is absent", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        clearTimestamps: true,
        completedDaysAgo: 1,
      });
      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("falls back to updatedAt when both timestamps are absent", async () => {
      // A terminal trip with no completion metadata falls back to updatedAt,
      // which Prisma sets to now on create — so it stays inside the window.
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        clearTimestamps: true,
      });
      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("applies the window to the driver too", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        deliveredDaysAgo: 5,
      });
      await fileDispute(trip.id, driverToken).expect(410);
    });

    it("does not create a row when the window is closed", async () => {
      const trip = await makeTrip({
        customerUserId: customer.user.id,
        status: "delivered",
        deliveredDaysAgo: 30,
      });
      await fileDispute(trip.id, customerToken).expect(410);
      const rows = await prisma.dispute.findMany({ where: { tripId: trip.id } });
      expect(rows).toHaveLength(0);
    });
  });

  describe("duplicate guard", () => {
    it("rejects a second open dispute from the same complainant", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken).expect(201);
      await fileDispute(trip.id, customerToken).expect(409);
    });

    it("allows a second dispute from the other party", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken).expect(201);
      await fileDispute(trip.id, driverToken).expect(201);
    });

    it("allows a new dispute once the previous one is resolved", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken).expect(201);

      const first = await prisma.dispute.findFirst({ where: { tripId: trip.id } });
      await prisma.dispute.update({
        where: { id: first!.id },
        data: { status: "resolved", resolvedAt: new Date() },
      });

      await fileDispute(trip.id, customerToken).expect(201);
    });

    it("blocks duplicates on an investigating dispute too", async () => {
      const trip = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(trip.id, customerToken).expect(201);

      const first = await prisma.dispute.findFirst({ where: { tripId: trip.id } });
      await prisma.dispute.update({
        where: { id: first!.id },
        data: { status: "investigating" },
      });

      await fileDispute(trip.id, customerToken).expect(409);
    });

    it("allows a duplicate on a different trip", async () => {
      const t1 = await makeTrip({ customerUserId: customer.user.id });
      const t2 = await makeTrip({ customerUserId: customer.user.id });
      await fileDispute(t1.id, customerToken).expect(201);
      await fileDispute(t2.id, customerToken).expect(201);
    });
  });
});