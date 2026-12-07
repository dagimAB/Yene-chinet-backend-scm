import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestDriver, createTestVehicle } from "./test-helpers";

describe("Admin Driver & Fleet Operations APIs", () => {
  let adminToken: string;
  let testDriver: any;
  let testVehicle: any;

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const drv = await createTestDriver();
    testDriver = drv.user;

    testVehicle = await createTestVehicle(testDriver.id);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/admin/drivers", () => {
    it("should return a paginated list of drivers", async () => {
      const res = await request(app)
        .get("/api/v1/admin/drivers")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it("should filter drivers by onlineStatus", async () => {
      const res = await request(app)
        .get("/api/v1/admin/drivers")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ onlineStatus: "true" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      res.body.data.forEach((d: any) => {
        expect(d.onlineStatus).toBe(true);
      });
    });
  });

  describe("PATCH /api/v1/admin/drivers/:id", () => {
    it("should update driver eligibility and penalty balance", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/drivers/${testDriver.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          isEligibleForMatching: true,
          penaltyBalance: 150,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.isEligibleForMatching).toBe(true);
      expect(res.body.data.penaltyBalance).toBe(150);
    });
  });

  describe("GET /api/v1/admin/drivers/:id/analytics", () => {
    it("should aggregate driver stats and analytics correctly", async () => {
      const res = await request(app)
        .get(`/api/v1/admin/drivers/${testDriver.id}/analytics`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("completedTrips");
      expect(res.body.data).toHaveProperty("cancelledTrips");
      expect(res.body.data).toHaveProperty("totalEarnings");
      expect(res.body.data).toHaveProperty("ratingAvg");
      expect(res.body.data).toHaveProperty("penaltyBalance");
    });
  });

  describe("GET /api/v1/admin/vehicles", () => {
    it("should return paginated fleet vehicles", async () => {
      const res = await request(app)
        .get("/api/v1/admin/vehicles")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });

    it("should filter vehicles by vehicleType", async () => {
      const res = await request(app)
        .get("/api/v1/admin/vehicles")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ vehicleType: "MEDIUM_TRUCK" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      res.body.data.forEach((v: any) => {
        expect(v.vehicleType).toBe("MEDIUM_TRUCK");
      });
    });
  });

  describe("PATCH /api/v1/admin/vehicles/:id/status", () => {
    it("should update vehicle operational status", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/vehicles/${testVehicle.id}/status`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "maintenance" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("maintenance");
    });
  });
});
