import request from "supertest";
import app from "../src/app";
import prisma from "../src/config/prisma";
import { createTestAdmin } from "./test-helpers";

describe("Admin Pricing Console APIs", () => {
  let adminToken: string;
  const created = {
    vehicleIds: [] as string[],
    unitIds: [] as string[],
    materialIds: [] as string[],
    rateIds: [] as string[],
  };
  let seededMaterialId: string;
  let seededUnitId: string;

  const stamp = Date.now().toString().slice(-6);

  beforeAll(async () => {
    const admin = await createTestAdmin();
    adminToken = admin.token;

    const catalog = await request(app)
      .get("/api/v1/admin/pricing/catalog")
      .set("Authorization", `Bearer ${adminToken}`);

    const material = (catalog.body.data.materials as any[]).find(
      (entry) => entry.units?.length > 0,
    );
    seededMaterialId = material.id;
    seededUnitId = material.units[0].unitId ?? material.units[0].unit?.id;
  });

  afterAll(async () => {
    await prisma.itemRate.deleteMany({ where: { id: { in: created.rateIds } } });
    await prisma.materialCategory.deleteMany({ where: { id: { in: created.materialIds } } });
    await prisma.unit.deleteMany({ where: { id: { in: created.unitIds } } });
    await prisma.vehicleCategory.deleteMany({ where: { id: { in: created.vehicleIds } } });
    await prisma.$disconnect();
  });

  it("rejects unauthenticated access", async () => {
    const res = await request(app).get("/api/v1/admin/pricing/catalog");
    expect(res.status).toBe(401);
  });

  it("returns the full catalog for the console", async () => {
    const res = await request(app)
      .get("/api/v1/admin/pricing/catalog")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(
      expect.objectContaining({
        vehicles: expect.any(Array),
        units: expect.any(Array),
        materials: expect.any(Array),
        rates: expect.any(Array),
        rules: expect.any(Array),
        versions: expect.any(Array),
      }),
    );
  });

  describe("vehicle categories", () => {
    let vehicleId: string;
    const code = `TSTV${stamp}`;

    it("creates a category", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/vehicles")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          code,
          name: "Test Vehicle",
          baseFare: 1200,
          minimumFare: 1200,
          perKmRate: 30,
          defaultWeightKg: 5000,
          defaultVolumeM3: 10,
          minimumVolumeM3: 8,
          minimumVolumeEnforcement: "WARN",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(code.toUpperCase());
      expect(res.body.data.minimumVolumeM3).toBe(8);
      expect(res.body.data.minimumVolumeEnforcement).toBe("WARN");
      vehicleId = res.body.data.id;
      created.vehicleIds.push(vehicleId);
    });

    it("updates the same category by id", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/vehicles")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          id: vehicleId,
          code,
          name: "Test Vehicle Updated",
          baseFare: 1300,
          minimumFare: 1250,
          perKmRate: 32,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe("Test Vehicle Updated");
      expect(res.body.data.baseFare).toBe(1300);
    });

    it("rejects a minimum volume above the volume limit", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/vehicles")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          id: vehicleId,
          code,
          name: "Test Vehicle Updated",
          baseFare: 1300,
          minimumFare: 1250,
          perKmRate: 32,
          minimumVolumeM3: 20,
        });

      expect(res.status).toBe(400);
    });

    it("lists the category", async () => {
      const res = await request(app)
        .get("/api/v1/admin/pricing/vehicles")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.map((entry: any) => entry.id)).toContain(vehicleId);
    });

    it("deletes the category", async () => {
      const res = await request(app)
        .delete(`/api/v1/admin/pricing/vehicles/${vehicleId}`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      created.vehicleIds = created.vehicleIds.filter((id) => id !== vehicleId);
    });
  });

  describe("units", () => {
    let unitId: string;
    const code = `TSTU${stamp}`;

    it("creates, lists and deletes a unit", async () => {
      const create = await request(app)
        .post("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ code, name: "Test Unit", symbol: "tu", allowDecimals: true });

      expect(create.status).toBe(200);
      unitId = create.body.data.id;
      created.unitIds.push(unitId);

      const list = await request(app)
        .get("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`);
      expect(list.body.data.map((entry: any) => entry.id)).toContain(unitId);

      const remove = await request(app)
        .delete(`/api/v1/admin/pricing/units/${unitId}`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(remove.status).toBe(200);
      created.unitIds = created.unitIds.filter((id) => id !== unitId);
    });

    it("generates a unit code from the symbol when code is omitted", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          name: `Generated Unit ${stamp}`,
          symbol: `gu${stamp}`,
          allowDecimals: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(`GU${stamp}`);
      created.unitIds.push(res.body.data.id);
    });

    it("keeps generated unit codes unique for duplicate symbols", async () => {
      const symbol = `du${stamp}`;
      const first = await request(app)
        .post("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: `Duplicate Unit ${stamp}`, symbol });
      const second = await request(app)
        .post("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: `Duplicate Unit Two ${stamp}`, symbol });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(first.body.data.code).toBe(`DU${stamp}`);
      expect(second.body.data.code).toBe(`DU${stamp}_2`);
      created.unitIds.push(first.body.data.id, second.body.data.id);
    });

    it("does not change the unit code when the unit is renamed", async () => {
      const createdUnit = await request(app)
        .post("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: `Immutable Unit ${stamp}`, symbol: `iu${stamp}` });
      const originalCode = createdUnit.body.data.code;

      const updated = await request(app)
        .post("/api/v1/admin/pricing/units")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          id: createdUnit.body.data.id,
          name: `Renamed Unit ${stamp}`,
          symbol: `ru${stamp}`,
          code: "SHOULD_NOT_APPLY",
        });

      expect(updated.status).toBe(200);
      expect(updated.body.data.code).toBe(originalCode);
      expect(updated.body.data.symbol).toBe(`ru${stamp}`);
      created.unitIds.push(createdUnit.body.data.id);
    });
  });

  describe("materials and rates", () => {
    let materialId: string;
    let rateId: string;

    it("creates a material category", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          code: `TSTM${stamp}`,
          name: "Test Material",
          units: [
            { unitId: seededUnitId, isDefault: true, kgPerUnit: 100, m3PerUnit: 0.1 },
          ],
        });

      expect(res.status).toBe(200);
      materialId = res.body.data.id;
      created.materialIds.push(materialId);
    });

    it("generates a material code from the name when code is omitted", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: `Generated Material ${stamp}` });

      expect(res.status).toBe(200);
      expect(res.body.data.code).toBe(`GENERATED_MATERIAL_${stamp}`);
      created.materialIds.push(res.body.data.id);
    });

    it("keeps generated codes unique for duplicate material names", async () => {
      const name = `Duplicate Material ${stamp}`;
      const first = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name });
      const second = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(first.body.data.code).toBe(`DUPLICATE_MATERIAL_${stamp}`);
      expect(second.body.data.code).toBe(`DUPLICATE_MATERIAL_${stamp}_2`);
      created.materialIds.push(first.body.data.id, second.body.data.id);
    });

    it("does not change the code when a material is renamed", async () => {
      const createdMaterial = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ name: `Immutable Material ${stamp}` });
      const originalCode = createdMaterial.body.data.code;

      const updated = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          id: createdMaterial.body.data.id,
          name: `Renamed Material ${stamp}`,
          code: "SHOULD_NOT_APPLY",
        });

      expect(updated.status).toBe(200);
      expect(updated.body.data.code).toBe(originalCode);
      expect(updated.body.data.name).toBe(`Renamed Material ${stamp}`);
      created.materialIds.push(createdMaterial.body.data.id);
    });

    it("creates an item rate for it", async () => {
      const res = await request(app)
        .post("/api/v1/admin/pricing/rates")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({
          materialCategoryId: materialId,
          unitId: seededUnitId,
          rate: 42,
          tiers: [{ minQty: 10, maxQty: null, rate: 40 }],
        });

      expect(res.status).toBe(200);
      rateId = res.body.data.id;
      created.rateIds.push(rateId);
    });

    it("lists rates and removes the created one", async () => {
      const list = await request(app)
        .get("/api/v1/admin/pricing/rates")
        .set("Authorization", `Bearer ${adminToken}`);
      expect(list.body.data.map((entry: any) => entry.id)).toContain(rateId);

      const remove = await request(app)
        .delete(`/api/v1/admin/pricing/rates/${rateId}`)
        .set("Authorization", `Bearer ${adminToken}`);
      expect(remove.status).toBe(200);
      created.rateIds = created.rateIds.filter((id) => id !== rateId);
    });

    it("blocks publishing while an active material has no units", async () => {
      const bare = await request(app)
        .post("/api/v1/admin/pricing/materials")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ code: `TSTB${stamp}`, name: "Bare Material" });

      expect(bare.status).toBe(200);
      const bareId = bare.body.data.id;
      created.materialIds.push(bareId);

      const version = await request(app)
        .post("/api/v1/admin/pricing/versions")
        .set("Authorization", `Bearer ${adminToken}`)
        .send({ notes: "publish validation probe" });

      expect(version.status).toBe(200);

      const publish = await request(app)
        .post(`/api/v1/admin/pricing/versions/${version.body.data.id}/publish`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(publish.status).toBe(422);
      expect(String(publish.body.message ?? publish.body.error)).toContain(
        "no allowed units",
      );
    });
  });

  it("updates trip rules in a batch", async () => {
    const res = await request(app)
      .patch("/api/v1/admin/pricing/trip-rules")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ rules: { vatRate: 0.15, platformFeeRate: 0.05 } });

    expect(res.status).toBe(200);
  });

  it("previews a quote without persisting", async () => {
    const res = await request(app)
      .post("/api/v1/admin/pricing/preview")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        vehicleCategory: "PICKUP",
        distanceKm: 10,
        items: [{ materialCategoryId: seededMaterialId, unitId: seededUnitId, quantity: 1 }],
      });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBeDefined();
    expect(res.body.data.breakdown).toBeDefined();
  });

  it("records catalog audit entries for mutations", async () => {
    const res = await request(app)
      .get("/api/v1/admin/pricing/audit?limit=50")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
    expect(res.body.data[0]).toEqual(
      expect.objectContaining({
        action: expect.any(String),
        entity: expect.any(String),
      }),
    );
  });
});
