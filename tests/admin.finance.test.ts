import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestDriver, createTestCustomer, createTestVehicle } from "./test-helpers";

describe("Admin Financial Controls & Disputes APIs", () => {
  let adminToken: string;
  let testDriver: any;
  let testCustomer: any;
  let withdrawal: any;
  let dispute: any;

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const drv = await createTestDriver();
    testDriver = drv.user;

    const cust = await createTestCustomer();
    testCustomer = cust.user;

    withdrawal = await prisma.withdrawalRequest.create({
      data: {
        driverId: testDriver.id,
        amount: 250,
        status: "pending",
        bankDetails: "CBE 1000123456789",
      },
    });

    const vehicle = await createTestVehicle(testDriver.id);
    const pickup = await prisma.location.create({
      data: {
        addressLine1: "Bole",
        country: "Ethiopia",
        latitude: 9.0,
        longitude: 38.7,
      },
    });
    const dropoff = await prisma.location.create({
      data: {
        addressLine1: "Sarbet",
        country: "Ethiopia",
        latitude: 9.01,
        longitude: 38.72,
      },
    });
    const freightReq = await prisma.freightRequest.create({
      data: {
        requestNo: `DISP_REQ_${Date.now()}`,
        customerUserId: testCustomer.id,
        pickupLocationId: pickup.id,
        dropoffLocationId: dropoff.id,
        cargoType: "Furniture",
        status: "delivered",
      },
    });
    const trip = await prisma.trip.create({
      data: {
        freightRequestId: freightReq.id,
        assignedDriverUserId: testDriver.id,
        assignedVehicleId: vehicle.id,
        status: "delivered",
      },
    });

    dispute = await prisma.dispute.create({
      data: {
        tripId: trip.id,
        driverId: testDriver.id,
        customerId: testCustomer.id,
        reason: "Item delivered with minor scratches",
        status: "open",
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/admin/wallets", () => {
    it("should retrieve all user wallets", async () => {
      const res = await request(app)
        .get("/api/v1/admin/wallets")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("POST /api/v1/admin/wallets/:userId/adjust", () => {
    it("should perform atomic manual credit wallet adjustment", async () => {
      const initialBalance = testDriver.walletAccount.balance;
      const res = await request(app)
        .post(`/api/v1/admin/wallets/${testDriver.id}/adjust`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          amount: 500,
          type: "credit",
          category: "bonus",
          description: "Performance bonus approved by management",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.wallet.balance).toBe(initialBalance + 500);

      // Verify audit log
      const audit = await prisma.adminAuditLog.findFirst({
        where: { action: "MANUAL_WALLET_ADJUSTMENT" },
      });
      expect(audit).not.toBeNull();
    });

    it("should fail debit adjustment if insufficient funds", async () => {
      const res = await request(app)
        .post(`/api/v1/admin/wallets/${testDriver.id}/adjust`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          amount: 99999999,
          type: "debit",
          category: "refund",
          description: "Excess debit test",
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe("GET /api/v1/admin/transactions", () => {
    it("should retrieve transactions ledger", async () => {
      const res = await request(app)
        .get("/api/v1/admin/transactions")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("GET /api/v1/admin/withdrawals", () => {
    it("should list withdrawal requests", async () => {
      const res = await request(app)
        .get("/api/v1/admin/withdrawals")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ status: "pending" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("PATCH /api/v1/admin/withdrawals/:id", () => {
    let rejectedWithdrawal: any;

    beforeAll(async () => {
      rejectedWithdrawal = await prisma.withdrawalRequest.create({
        data: {
          driverId: testDriver.id,
          amount: 120,
          status: "pending",
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000987654321",
          accountHolder: "Test Driver User",
        },
      });
    });

    it("should approve a withdrawal: debits the wallet and writes a ledger row", async () => {
      const walletBefore = await prisma.walletAccount.findUnique({
        where: { userId: testDriver.id },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${withdrawal.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "approved",
          bankReference: "CBE_TXN_998877",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("approved");
      expect(res.body.data.bankReference).toBe("CBE_TXN_998877");

      const walletAfter = await prisma.walletAccount.findUnique({
        where: { userId: testDriver.id },
      });
      expect(walletAfter!.balance).toBe(walletBefore!.balance - 250);

      const ledger = await prisma.transaction.findFirst({
        where: {
          walletId: walletAfter!.id,
          type: "debit",
          category: "withdrawal",
          reference: `WD_${withdrawal.id}`,
        },
      });
      expect(ledger).not.toBeNull();
      expect(ledger!.amount).toBe(250);
      expect(ledger!.tripId).toBeNull();
    });

    it("should not allow approving an already-approved withdrawal", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${withdrawal.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved" });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it("should mark an approved withdrawal as paid", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${withdrawal.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "paid",
          bankReference: "CBE_TXN_998877",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("paid");
    });

    it("should not allow approving a rejected withdrawal", async () => {
      const rejectRes = await request(app)
        .patch(`/api/v1/admin/withdrawals/${rejectedWithdrawal.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "rejected",
          rejectionReason: "Invalid account details",
        });
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.data.status).toBe("rejected");
      expect(rejectRes.body.data.rejectionReason).toBe("Invalid account details");

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${rejectedWithdrawal.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved" });

      expect(res.status).toBe(400);
    });

    it("rejection should never move money", async () => {
      const walletBefore = await prisma.walletAccount.findUnique({
        where: { userId: testDriver.id },
      });

      const fresh = await prisma.withdrawalRequest.create({
        data: {
          driverId: testDriver.id,
          amount: 90,
          status: "pending",
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${fresh.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "rejected",
          rejectionReason: "Insufficient KYC",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("rejected");

      const walletAfter = await prisma.walletAccount.findUnique({
        where: { userId: testDriver.id },
      });
      expect(walletAfter!.balance).toBe(walletBefore!.balance);

      const ledger = await prisma.transaction.findFirst({
        where: { reference: `WD_${fresh.id}` },
      });
      expect(ledger).toBeNull();
    });

    it("concurrent approve + reject: exactly one transition wins", async () => {
      const race = await prisma.withdrawalRequest.create({
        data: {
          driverId: testDriver.id,
          amount: 30,
          status: "pending",
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000987654321",
          accountHolder: "Test Driver User",
        },
      });

      const [approveRes, rejectRes] = await Promise.all([
        request(app)
          .patch(`/api/v1/admin/withdrawals/${race.id}`)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ status: "approved", bankReference: "RACE_TXN_000001" }),
        request(app)
          .patch(`/api/v1/admin/withdrawals/${race.id}`)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ status: "rejected", rejectionReason: "Concurrent rejection" }),
      ]);

      expect([approveRes.status, rejectRes.status].filter((c) => c === 200)).toHaveLength(
        1,
      );

      const final = await prisma.withdrawalRequest.findUnique({
        where: { id: race.id },
      });
      expect(["approved", "rejected"]).toContain(final!.status);
    });
  });

  describe("Payout references are method-aware", () => {
    const createMobileWithdrawal = async (amount: number) =>
      prisma.withdrawalRequest.create({
        data: {
          driverId: testDriver.id,
          amount,
          status: "pending",
          method: "mobile_money",
          phone: "0911223344",
          accountHolder: "Test Driver User",
        },
      });

    const createBankWithdrawal = async (amount: number) =>
      prisma.withdrawalRequest.create({
        data: {
          driverId: testDriver.id,
          amount,
          status: "pending",
          method: "bank_transfer",
          bankName: "CBE",
          accountNumber: "1000987654321",
          accountHolder: "Test Driver User",
        },
      });

    it("should reject approving a mobile money payout with only a bank reference", async () => {
      const w = await createMobileWithdrawal(75);

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", bankReference: "CBE_TXN_000111" });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/Transaction ID is required/);
    });

    it("should approve a mobile money payout with a transaction ID and store it", async () => {
      const w = await createMobileWithdrawal(75);

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", transactionId: "TELB-8F2K-9911" });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("approved");
      expect(res.body.data.transactionId).toBe("TELB-8F2K-9911");
      expect(res.body.data.bankReference).toBeNull();

      const persisted = await prisma.withdrawalRequest.findUnique({
        where: { id: w.id },
      });
      expect(persisted!.transactionId).toBe("TELB-8F2K-9911");
    });

    it("should reject approving a bank payout with only a transaction ID", async () => {
      const w = await createBankWithdrawal(65);

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", transactionId: "TELB-8F2K-2222" });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Bank reference number is required/);
    });

    it("should mark a mobile money payout as paid", async () => {
      const w = await createMobileWithdrawal(55);

      await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", transactionId: "TELB-8F2K-3333" });

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "paid", transactionId: "TELB-8F2K-3333" });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe("paid");
      expect(res.body.data.transactionId).toBe("TELB-8F2K-3333");
    });

    it("should not require re-entering the reference when marking an already-referenced payout as paid", async () => {
      const w = await createBankWithdrawal(45);

      await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", bankReference: "CBE_TXN_4444" });

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "paid" });

      expect(res.status).toBe(200);
      expect(res.body.data.bankReference).toBe("CBE_TXN_4444");
    });

    it("should treat a legacy withdrawal with no method as a bank payout", async () => {
      const legacy = await prisma.withdrawalRequest.create({
        data: {
          driverId: testDriver.id,
          amount: 35,
          status: "pending",
          bankDetails: "CBE 1000123456789",
        },
      });

      const missing = await request(app)
        .patch(`/api/v1/admin/withdrawals/${legacy.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved" });
      expect(missing.status).toBe(400);
      expect(missing.body.message).toMatch(/Bank reference number is required/);

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${legacy.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", bankReference: "LEGACY_TXN_5555" });
      expect(res.status).toBe(200);
      expect(res.body.data.bankReference).toBe("LEGACY_TXN_5555");
    });

    it("should expose transactionId on the withdrawals list", async () => {
      const w = await createMobileWithdrawal(25);
      await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved", transactionId: "TELB-8F2K-6666" });

      const res = await request(app)
        .get("/api/v1/admin/withdrawals")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ status: "approved" });

      expect(res.status).toBe(200);
      const found = res.body.data.find((x: any) => x.id === w.id);
      expect(found).toBeDefined();
      expect(found.transactionId).toBe("TELB-8F2K-6666");
    });

    it("should ignore a reference that does not match the payout method", async () => {
      const w = await createBankWithdrawal(15);

      const res = await request(app)
        .patch(`/api/v1/admin/withdrawals/${w.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "approved",
          bankReference: "CBE_TXN_7777",
          transactionId: "SHOULD_NOT_PERSIST",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.bankReference).toBe("CBE_TXN_7777");
      expect(res.body.data.transactionId).toBeNull();
    });
  });

  describe("GET /api/v1/admin/disputes", () => {
    it("should list customer support disputes", async () => {
      const res = await request(app)
        .get("/api/v1/admin/disputes")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("PATCH /api/v1/admin/disputes/:id", () => {
    it("should update dispute status and add resolution notes", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/disputes/${dispute.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "resolved",
          resolutionNotes: "Compensation granted to customer via wallet credit",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("resolved");
      expect(res.body.data.resolutionNotes).toContain("Compensation");
    });
  });
});
