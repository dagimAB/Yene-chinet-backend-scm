import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestDriver } from "./test-helpers";

describe("Driver Earnings & Withdrawal APIs", () => {
  let driverToken: string;
  let driver: any;
  let unverifiedDriverToken: string;

  beforeAll(async () => {
    const drv = await createTestDriver();
    driver = drv.user;
    driverToken = drv.token;

    await prisma.driverProfile.update({
      where: { userId: driver.id },
      data: { approvalStatus: "verified" },
    });

    const unverified = await createTestDriver();
    unverifiedDriverToken = unverified.token;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/drivers/me/wallet", () => {
    it("should expose balance, availableBalance and pendingWithdrawalTotal", async () => {
      const res = await request(app)
        .get("/api/v1/drivers/me/wallet")
        .set("Authorization", `Bearer ${driverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(500);
      expect(res.body.data.availableBalance).toBe(500);
      expect(res.body.data.pendingWithdrawalTotal).toBe(0);
    });
  });

  describe("GET /api/v1/drivers/me/earnings/summary", () => {
    it("should include available balance fields", async () => {
      const res = await request(app)
        .get("/api/v1/drivers/me/earnings/summary")
        .set("Authorization", `Bearer ${driverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.balance).toBe(500);
      expect(res.body.data.availableBalance).toBe(500);
      expect(res.body.data.pendingWithdrawalTotal).toBe(0);
    });
  });

  describe("POST /api/v1/drivers/me/withdraw", () => {
    it("should create a pending bank withdrawal and hold the amount", async () => {
      const res = await request(app)
        .post("/api/v1/drivers/me/withdraw")
        .set("Authorization", `Bearer ${driverToken}`)
        .send({
          amount: 100,
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000111222333",
          accountHolder: "Dagim Driver",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.withdrawal.status).toBe("pending");
      expect(res.body.data.withdrawal.amount).toBe(100);
      expect(res.body.data.withdrawal.method).toBe("bank_transfer");
      expect(res.body.data.withdrawal.bankName).toBe("CBE");
      expect(res.body.data.withdrawal.accountNumber).toBe("1000111222333");
      expect(res.body.data.withdrawal.accountHolder).toBe("Dagim Driver");
      expect(res.body.data.withdrawal.processedAt).toBeNull();
      expect(res.body.data.availableBalance).toBe(400);
      expect(res.body.data.pendingWithdrawalTotal).toBe(100);
    });

    it("should create a pending mobile-money withdrawal with phone", async () => {
      const res = await request(app)
        .post("/api/v1/drivers/me/withdraw")
        .set("Authorization", `Bearer ${driverToken}`)
        .send({
          amount: 50,
          method: "mobile_money",
          phone: "+251900000000",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.withdrawal.status).toBe("pending");
      expect(res.body.data.withdrawal.method).toBe("mobile_money");
      expect(res.body.data.withdrawal.phone).toBe("+251900000000");
      expect(res.body.data.withdrawal.bankDetails).toBe("+251900000000");
      expect(res.body.data.availableBalance).toBe(350);
      expect(res.body.data.pendingWithdrawalTotal).toBe(150);
    });

    it("should reflect the updated available balance on the wallet endpoint", async () => {
      const res = await request(app)
        .get("/api/v1/drivers/me/wallet")
        .set("Authorization", `Bearer ${driverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.balance).toBe(500);
      expect(res.body.data.availableBalance).toBe(350);
      expect(res.body.data.pendingWithdrawalTotal).toBe(150);
    });

    it("should reject a withdrawal above the available balance", async () => {
      const res = await request(app)
        .post("/api/v1/drivers/me/withdraw")
        .set("Authorization", `Bearer ${driverToken}`)
        .send({
          amount: 400,
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000111222333",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("should reject a withdrawal below the minimum amount", async () => {
      const res = await request(app)
        .post("/api/v1/drivers/me/withdraw")
        .set("Authorization", `Bearer ${driverToken}`)
        .send({
          amount: 5,
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000111222333",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("should reject a withdrawal for an unverified driver", async () => {
      const res = await request(app)
        .post("/api/v1/drivers/me/withdraw")
        .set("Authorization", `Bearer ${unverifiedDriverToken}`)
        .send({
          amount: 10,
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000111222333",
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });
  });

  describe("GET /api/v1/drivers/me/withdrawals", () => {
    it("should list the driver's withdrawal requests newest first", async () => {
      const res = await request(app)
        .get("/api/v1/drivers/me/withdrawals")
        .set("Authorization", `Bearer ${driverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.total).toBe(2);
      expect(res.body.data.withdrawals.length).toBe(2);
      expect(res.body.data.withdrawals[0].method).toBe("mobile_money");
      expect(res.body.data.withdrawals[0].amount).toBe(50);
      expect(res.body.data.withdrawals[1].method).toBe("bank_transfer");
      expect(res.body.data.withdrawals[1].amount).toBe(100);
    });

    it("should paginate withdrawals", async () => {
      const res = await request(app)
        .get("/api/v1/drivers/me/withdrawals?page=1&limit=1")
        .set("Authorization", `Bearer ${driverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.withdrawals.length).toBe(1);
      expect(res.body.data.hasMore).toBe(true);
      expect(res.body.data.page).toBe(1);
      expect(res.body.data.limit).toBe(1);
    });

    it("should not leak other drivers' withdrawals", async () => {
      const res = await request(app)
        .get("/api/v1/drivers/me/withdrawals")
        .set("Authorization", `Bearer ${unverifiedDriverToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.total).toBe(0);
    });
  });
});