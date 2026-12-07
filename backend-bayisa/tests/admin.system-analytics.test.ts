import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer } from "./test-helpers";

describe("Admin System Utilities, Analytics & Settings APIs", () => {
  let adminToken: string;
  let testCustomer: any;

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const cust = await createTestCustomer();
    testCustomer = cust.user;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/admin/analytics/overview", () => {
    it("should return high-level platform KPI summary", async () => {
      const res = await request(app)
        .get("/api/v1/admin/analytics/overview")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("fleet");
      expect(res.body.data).toHaveProperty("operations");
      expect(res.body.data).toHaveProperty("financials");
      expect(res.body.data).toHaveProperty("pendingActions");
    });
  });

  describe("GET /api/v1/admin/analytics/revenue", () => {
    it("should return time-series revenue data", async () => {
      const res = await request(app)
        .get("/api/v1/admin/analytics/revenue")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ range: "30d" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("totalRevenue");
      expect(res.body.data).toHaveProperty("dataPoints");
    });
  });

  describe("GET & PATCH /api/v1/admin/settings", () => {
    it("should retrieve system configuration variables", async () => {
      const res = await request(app)
        .get("/api/v1/admin/settings")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("platformServiceFeePercentage");
      expect(res.body.data).toHaveProperty("maxMatchingRadiusKm");
    });

    it("should update dynamic system configuration and create audit log", async () => {
      const res = await request(app)
        .patch("/api/v1/admin/settings")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          platformServiceFeePercentage: 12.5,
          maxMatchingRadiusKm: 20.0,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.platformServiceFeePercentage).toBe(12.5);
      expect(res.body.data.maxMatchingRadiusKm).toBe(20.0);

      const audit = await prisma.adminAuditLog.findFirst({
        where: { action: "UPDATE_SYSTEM_SETTINGS" },
      });
      expect(audit).not.toBeNull();
    });
  });

  describe("POST /api/v1/admin/notifications/send", () => {
    it("should queue an admin broadcast notification", async () => {
      const res = await request(app)
        .post("/api/v1/admin/notifications/send")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          title: "Platform Maintenance Alert",
          body: "Scheduled maintenance in 2 hours.",
          targetUserId: testCustomer.id,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.queuedCount).toBe(1);
    });
  });

  describe("GET /api/v1/admin/exports/:entity", () => {
    it("should export user data in CSV format", async () => {
      const res = await request(app)
        .get("/api/v1/admin/exports/users")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ format: "csv" });

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/csv");
      expect(typeof res.text).toBe("string");
    });

    it("should export drivers data in JSON format", async () => {
      const res = await request(app)
        .get("/api/v1/admin/exports/drivers")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ format: "json" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.entity).toBe("drivers");
    });
  });

  describe("GET /api/v1/admin/audit-logs", () => {
    it("should retrieve immutable admin audit trail records", async () => {
      const res = await request(app)
        .get("/api/v1/admin/audit-logs")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("GET /api/v1/admin/ws/fleet", () => {
    it("should return fleet websocket connection info", async () => {
      const res = await request(app)
        .get("/api/v1/admin/ws/fleet")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.wsEndpoint).toBe("/admin-ws");
    });
  });
});
