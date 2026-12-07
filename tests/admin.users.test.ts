import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer, createTestDriver } from "./test-helpers";

describe("Admin User & Organization Management APIs", () => {
  let adminToken: string;
  let testCustomer: any;
  let testDriver: any;

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const cust = await createTestCustomer();
    testCustomer = cust.user;

    const drv = await createTestDriver();
    testDriver = drv.user;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/admin/users", () => {
    it("should return a paginated list of users", async () => {
      const res = await request(app)
        .get("/api/v1/admin/users")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ page: 1, limit: 10 });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
      expect(res.body).toHaveProperty("meta");
      expect(res.body.meta).toHaveProperty("total");
      expect(res.body.meta).toHaveProperty("page", 1);
      expect(res.body.meta).toHaveProperty("limit", 10);
    });

    it("should filter users by role", async () => {
      const res = await request(app)
        .get("/api/v1/admin/users")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ role: "driver" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      res.body.data.forEach((user: any) => {
        expect(user.role).toBe("driver");
      });
    });

    it("should search users by keyword", async () => {
      const res = await request(app)
        .get("/api/v1/admin/users")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ search: testCustomer.phone });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("GET /api/v1/admin/users/:id", () => {
    it("should retrieve full details of a specific user", async () => {
      const res = await request(app)
        .get(`/api/v1/admin/users/${testCustomer.id}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe(testCustomer.id);
      expect(res.body.data).toHaveProperty("customerProfile");
      expect(res.body.data).toHaveProperty("walletAccount");
    });

    it("should return 404 for non-existent user id", async () => {
      const res = await request(app)
        .get("/api/v1/admin/users/00000000-0000-0000-0000-000000000000")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(404);
    });
  });

  describe("PATCH /api/v1/admin/users/:id/status", () => {
    it("should suspend a user and create an audit log", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/users/${testDriver.id}/status`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "suspended" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("suspended");

      // Verify audit log exists
      const log = await prisma.adminAuditLog.findFirst({
        where: {
          targetId: testDriver.id,
          action: "UPDATE_USER_STATUS",
        },
      });
      expect(log).not.toBeNull();
    });
  });

  describe("GET /api/v1/admin/customers", () => {
    it("should return customer list", async () => {
      const res = await request(app)
        .get("/api/v1/admin/customers")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("GET /api/v1/admin/organizations", () => {
    it("should return organizations list", async () => {
      const res = await request(app)
        .get("/api/v1/admin/organizations")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });
});
