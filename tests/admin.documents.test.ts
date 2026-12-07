import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin, createTestDriver, createTestVehicle } from "./test-helpers";

describe("Admin KYC & Document Verification APIs", () => {
  let adminToken: string;
  let testDriver: any;
  let userDoc: any;
  let testVehicle: any;
  let vehicleDoc: any;

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const drv = await createTestDriver();
    testDriver = drv.user;

    userDoc = await prisma.userDocument.create({
      data: {
        userId: testDriver.id,
        type: "driver_license",
        side: "front",
        fileUrl: "https://example.com/driver-license.jpg",
        status: "pending",
      },
    });

    testVehicle = await createTestVehicle(testDriver.id);
    vehicleDoc = await prisma.vehicleDocument.create({
      data: {
        vehicleId: testVehicle.id,
        type: "insurance",
        fileUrl: "https://example.com/insurance.pdf",
        status: "pending",
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("GET /api/v1/admin/documents/users", () => {
    it("should list user documents filtered by status", async () => {
      const res = await request(app)
        .get("/api/v1/admin/documents/users")
        .set("Authorization", `Bearer ${adminToken}`)
        .query({ status: "pending" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("PATCH /api/v1/admin/documents/users/:id", () => {
    it("should approve user document and finalize verification when no pending docs remain", async () => {
      const res = await request(app)
        .patch(`/api/v1/admin/documents/users/${userDoc.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("approved");

      // No pending user documents remain, so the profile becomes verified.
      const updatedProfile = await prisma.driverProfile.findUnique({
        where: { userId: testDriver.id },
      });
      expect(updatedProfile?.approvalStatus).toBe("verified");
      // Eligibility still requires national_id + full vehicle documentation,
      // so it must NOT be granted from a lone driver license review.
      expect(updatedProfile?.isEligibleForMatching).toBe(false);
    });

    it("should flip a driver to matching-eligible once all docs + vehicle docs are approved", async () => {
      await prisma.userDocument.create({
        data: {
          userId: testDriver.id,
          type: "national_id",
          side: "front",
          fileUrl: "https://example.com/id.jpg",
          status: "pending",
        },
      });
      await prisma.driverProfile.update({
        where: { userId: testDriver.id },
        data: { activeVehicleId: testVehicle.id },
      });

      const nationalId = await prisma.userDocument.findFirst({
        where: { userId: testDriver.id, type: "national_id" },
      });
      const nationalIdRes = await request(app)
        .patch(`/api/v1/admin/documents/users/${nationalId!.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ status: "approved" });
      expect(nationalIdRes.status).toBe(200);

      const insurance = await prisma.vehicleDocument.create({
        data: {
          vehicleId: testVehicle.id,
          type: "insurance",
          fileUrl: "https://example.com/insurance.pdf",
          status: "pending",
        },
      });
      const ownership = await prisma.vehicleDocument.create({
        data: {
          vehicleId: testVehicle.id,
          type: "ownership",
          fileUrl: "https://example.com/ownership.pdf",
          status: "pending",
        },
      });

      for (const doc of [insurance, ownership]) {
        const res = await request(app)
          .patch(`/api/v1/admin/documents/vehicles/${doc.id}`)
          .set("Authorization", `Bearer ${adminToken}`)
          .send({ status: "approved" });
        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe("approved");
      }

      const updatedProfile = await prisma.driverProfile.findUnique({
        where: { userId: testDriver.id },
      });
      expect(updatedProfile?.isEligibleForMatching).toBe(true);
    });

    it("should reject user document with rejection reason", async () => {
      const anotherDoc = await prisma.userDocument.create({
        data: {
          userId: testDriver.id,
          type: "national_id",
          side: "back",
          fileUrl: "https://example.com/id-back.jpg",
          status: "pending",
        },
      });

      const res = await request(app)
        .patch(`/api/v1/admin/documents/users/${anotherDoc.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "rejected",
          rejectionReason: "Image is too blurry",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("rejected");
      expect(res.body.data.rejectionReason).toBe("Image is too blurry");
    });
  });

  describe("GET /api/v1/admin/documents/vehicles", () => {
    it("should list vehicle documents", async () => {
      const res = await request(app)
        .get("/api/v1/admin/documents/vehicles")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data)).toBe(true);
    });
  });

  describe("PATCH /api/v1/admin/documents/vehicles/:id", () => {
    it("should review vehicle document and set expiration date", async () => {
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      const res = await request(app)
        .patch(`/api/v1/admin/documents/vehicles/${vehicleDoc.id}`)
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          status: "approved",
          expiresAt,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("approved");
      expect(res.body.data.expiresAt).not.toBeNull();
    });
  });

  describe("Driver Identity Document Re-submission", () => {
    let resubmitAdminToken: string;

    const registerPayload = (idFrontUrl: string) => ({
      nationalIdNumber: `NID_R_${Date.now()}`,
      licenseNumber: `DL_R_${Date.now()}`,
      organizationId: null,
      activeVehicleId: null,
      documents: {
        nationalIdFrontUrl: idFrontUrl,
        nationalIdBackUrl: "https://example.com/id-back.jpg",
        licenseFrontUrl: "https://example.com/lic-front.jpg",
        licenseBackUrl: "https://example.com/lic-back.jpg",
      },
    });

    beforeAll(async () => {
      const admin = await createTestAdmin();
      resubmitAdminToken = admin.token;
    });

    it("re-submission after rejection clears the reason and re-enters the review queue", async () => {
      const drv = await createTestDriver();
      const driverToken = drv.token;

      const first = await request(app)
        .post("/api/v1/drivers/register")
        .set("Authorization", `Bearer ${driverToken}`)
        .send(registerPayload("https://example.com/id-v1.jpg"));
      expect(first.status).toBe(201);
      expect(first.body.success).toBe(true);

      const doc = await prisma.userDocument.findFirst({
        where: { userId: drv.user.id, type: "national_id", side: "front" },
      });
      expect(doc).toBeTruthy();

      const reject = await request(app)
        .patch(`/api/v1/admin/documents/users/${doc!.id}`)
        .set("Authorization", `Bearer ${resubmitAdminToken}`)
        .send({ status: "rejected", rejectionReason: "Image is too blurry" });
      expect(reject.status).toBe(200);

      const rejectedProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(rejectedProfile?.approvalStatus).toBe("rejected");

      const resubmit = await request(app)
        .post("/api/v1/drivers/register")
        .set("Authorization", `Bearer ${driverToken}`)
        .send(registerPayload("https://example.com/id-v2.jpg"));
      expect(resubmit.status).toBe(201);

      const pendingProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(pendingProfile?.approvalStatus).toBe("pending");
      expect(pendingProfile?.isEligibleForMatching).toBe(false);

      const updatedDoc = await prisma.userDocument.findUnique({
        where: { id: doc!.id },
      });
      expect(updatedDoc?.status).toBe("pending");
      expect(updatedDoc?.rejectionReason).toBeNull();
      expect(updatedDoc?.fileUrl).toBe("https://example.com/id-v2.jpg");

      const docs = await prisma.userDocument.findMany({
        where: { userId: drv.user.id },
      });
      expect(docs).toHaveLength(4);
      for (const d of docs) {
        const approve = await request(app)
          .patch(`/api/v1/admin/documents/users/${d.id}`)
          .set("Authorization", `Bearer ${resubmitAdminToken}`)
          .send({ status: "approved" });
        expect(approve.status).toBe(200);
      }

      const verifiedProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(verifiedProfile?.approvalStatus).toBe("verified");
    });

    it("re-submission by an already verified driver does not de-verify", async () => {
      const drv = await createTestDriver();
      const driverToken = drv.token;

      const first = await request(app)
        .post("/api/v1/drivers/register")
        .set("Authorization", `Bearer ${driverToken}`)
        .send(registerPayload("https://example.com/id-v1.jpg"));
      expect(first.status).toBe(201);

      const doc = await prisma.userDocument.findFirst({
        where: { userId: drv.user.id, type: "national_id", side: "front" },
      });
      expect(doc).toBeTruthy();

      const docs = await prisma.userDocument.findMany({
        where: { userId: drv.user.id },
      });
      for (const d of docs) {
        await request(app)
          .patch(`/api/v1/admin/documents/users/${d.id}`)
          .set("Authorization", `Bearer ${resubmitAdminToken}`)
          .send({ status: "approved" })
          .expect(200);
      }

      const verifiedProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(verifiedProfile?.approvalStatus).toBe("verified");

      const resubmit = await request(app)
        .post("/api/v1/drivers/register")
        .set("Authorization", `Bearer ${driverToken}`)
        .send(registerPayload("https://example.com/id-v2.jpg"));
      expect(resubmit.status).toBe(201);

      const afterProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(afterProfile?.approvalStatus).toBe("verified");

      const updatedDoc = await prisma.userDocument.findUnique({
        where: { id: doc!.id },
      });
      expect(updatedDoc?.status).toBe("pending");
      expect(updatedDoc?.rejectionReason).toBeNull();
      expect(updatedDoc?.fileUrl).toBe("https://example.com/id-v2.jpg");
    });
  });

  describe("C-2: verification requires every user document to be approved", () => {
    let c2AdminToken: string;

    beforeAll(async () => {
      const admin = await createTestAdmin();
      c2AdminToken = admin.token;
    });

    it("rejecting one doc blocks verification even after the others are approved", async () => {
      const drv = await createTestDriver();
      const driverToken = drv.token;

      const payload = {
        nationalIdNumber: `NID_C2_${Date.now()}`,
        licenseNumber: `DL_C2_${Date.now()}`,
        organizationId: null,
        activeVehicleId: null,
        documents: {
          nationalIdFrontUrl: "https://example.com/id-front.jpg",
          nationalIdBackUrl: "https://example.com/id-back.jpg",
          licenseFrontUrl: "https://example.com/lic-front.jpg",
          licenseBackUrl: "https://example.com/lic-back.jpg",
        },
      };

      const reg = await request(app)
        .post("/api/v1/drivers/register")
        .set("Authorization", `Bearer ${driverToken}`)
        .send(payload);
      expect(reg.status).toBe(201);

      const docs = await prisma.userDocument.findMany({
        where: { userId: drv.user.id },
      });
      expect(docs).toHaveLength(4);

      const rejectedDoc = docs[0];
      const rejectRes = await request(app)
        .patch(`/api/v1/admin/documents/users/${rejectedDoc.id}`)
        .set("Authorization", `Bearer ${c2AdminToken}`)
        .send({ status: "rejected", rejectionReason: "Unreadable scan" });
      expect(rejectRes.status).toBe(200);

      for (const d of docs.slice(1)) {
        const approve = await request(app)
          .patch(`/api/v1/admin/documents/users/${d.id}`)
          .set("Authorization", `Bearer ${c2AdminToken}`)
          .send({ status: "approved" });
        expect(approve.status).toBe(200);
      }

      const profile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(profile?.approvalStatus).not.toBe("verified");
      expect(profile?.approvalStatus).toBe("rejected");

      const reopen = await request(app)
        .patch(`/api/v1/admin/documents/users/${rejectedDoc.id}`)
        .set("Authorization", `Bearer ${c2AdminToken}`)
        .send({ status: "pending" });
      expect(reopen.status).toBe(200);

      const reopenedProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(reopenedProfile?.approvalStatus).toBe("pending");

      const approveRejected = await request(app)
        .patch(`/api/v1/admin/documents/users/${rejectedDoc.id}`)
        .set("Authorization", `Bearer ${c2AdminToken}`)
        .send({ status: "approved" });
      expect(approveRejected.status).toBe(200);

      const verifiedProfile = await prisma.driverProfile.findUnique({
        where: { userId: drv.user.id },
      });
      expect(verifiedProfile?.approvalStatus).toBe("verified");
    });
  });
});
