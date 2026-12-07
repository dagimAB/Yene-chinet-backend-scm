import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestCustomer } from "./test-helpers";

describe("Admin Authentication & RBAC APIs", () => {
  let adminUser: any;
  let adminToken: string;
  let customerToken: string;
  const adminEmail = `auth_test_${Date.now()}@yenechinet.com`;
  const adminPassword = "SecureAdmin123!";

  beforeAll(async () => {
    const adminData = await createTestAdmin(adminEmail, adminPassword);
    adminUser = adminData.user;
    adminToken = adminData.token;

    const customerData = await createTestCustomer();
    customerToken = customerData.token;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("POST /api/v1/admin/auth/login", () => {
    it("should successfully authenticate an admin and return tokens", async () => {
      const res = await request(app)
        .post("/api/v1/admin/auth/login")
        .send({
          email: adminEmail,
          password: adminPassword,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("tokens");
      expect(res.body.data.tokens).toHaveProperty("access");
      expect(res.body.data.tokens).toHaveProperty("refresh");
      expect(res.body.data.user.role).toBe("admin");
      expect(res.body.data.user.email).toBe(adminEmail);
    });

    it("should reject login with incorrect password", async () => {
      const res = await request(app)
        .post("/api/v1/admin/auth/login")
        .send({
          email: adminEmail,
          password: "WrongPassword!",
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("should reject non-admin users attempting admin login", async () => {
      const customerEmail = `cust_${Date.now()}@yenechinet.com`;
      await createTestCustomer(customerEmail);

      const res = await request(app)
        .post("/api/v1/admin/auth/login")
        .send({
          email: customerEmail,
          password: "CustomerPassword123!",
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it("should reject login with non-existent email", async () => {
      const res = await request(app)
        .post("/api/v1/admin/auth/login")
        .send({
          email: "nonexistent@yenechinet.com",
          password: "Password123!",
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe("POST /api/v1/admin/auth/logout", () => {
    it("should logout admin successfully", async () => {
      const res = await request(app)
        .post("/api/v1/admin/auth/logout")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe("Role-Based Access Control (RBAC)", () => {
    it("should block requests without authorization header with 401", async () => {
      const res = await request(app).get("/api/v1/admin/users");
      expect(res.status).toBe(401);
    });

    it("should block non-admin users from protected admin routes with 403", async () => {
      const res = await request(app)
        .get("/api/v1/admin/users")
        .set("Authorization", `Bearer ${customerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it("should allow valid admin access to protected admin routes", async () => {
      const res = await request(app)
        .get("/api/v1/admin/users")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });
});
