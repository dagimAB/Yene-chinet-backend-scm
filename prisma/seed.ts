import bcrypt from "bcrypt";
import prisma from "../src/config/prisma";

// Creates the initial admin account used by the web_admin dashboard and its
// Playwright tests. Safe defaults, overridable via env for local setups.
// Production seeding is limited to the pricing catalog and must be explicit.
const pricingOnly = process.argv.includes("--pricing-only");
const isProduction = process.env.NODE_ENV === "production";
const allowProductionSeed = process.env.ALLOW_PRODUCTION_SEED === "true";

if (isProduction && !(allowProductionSeed && pricingOnly)) {
  console.error(
    "Refusing to run seed script with NODE_ENV=production unless ALLOW_PRODUCTION_SEED=true and --pricing-only are set.",
  );
  process.exit(1);
}

if (isProduction) {
  console.warn("WARNING: seeding the pricing catalog against the production database.");
}

const ADMIN_EMAIL = process.env.ADMIN_SEED_EMAIL || "admin@yenechinet.com";
const ADMIN_PASSWORD = process.env.ADMIN_SEED_PASSWORD;
const ADMIN_PHONE = process.env.ADMIN_SEED_PHONE || "+251911000000";
const ADMIN_NAME = process.env.ADMIN_SEED_NAME || "YeneChinet Admin";

export async function seedAdmin() {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error(
      "ADMIN_SEED_PASSWORD is required (min 12 chars) for admin seeding.",
    );
  }

  const existing = await prisma.user.findFirst({
    where: { email: ADMIN_EMAIL, role: "admin", deletedAt: null },
  });

  if (existing) {
    console.log(`Admin already exists (${ADMIN_EMAIL}); skipping.`);
    return existing;
  }

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD as string, 12);

  const admin = await prisma.user.create({
    data: {
      role: "admin",
      fullName: ADMIN_NAME,
      email: ADMIN_EMAIL,
      phone: ADMIN_PHONE,
      passwordHash,
      status: "verified",
    },
  });

  console.log(`Admin seeded: ${ADMIN_EMAIL}`);
  return admin;
}

export async function seedPricing() {
  const vehicles = [
    { code: "PICKUP", name: "Pickup", baseFare: 1000, minimumFare: 1000, perKmRate: 25, defaultWeightKg: 1000, defaultVolumeM3: 3, minimumVolumeM3: null, minimumVolumeEnforcement: "BLOCK" as const, sortOrder: 1 },
    { code: "VAN", name: "Van", baseFare: 1500, minimumFare: 1500, perKmRate: 35, defaultWeightKg: 1500, defaultVolumeM3: 8, minimumVolumeM3: null, minimumVolumeEnforcement: "BLOCK" as const, sortOrder: 2 },
    { code: "ISUZU", name: "Isuzu", baseFare: 2000, minimumFare: 2000, perKmRate: 45, defaultWeightKg: 3000, defaultVolumeM3: 12, minimumVolumeM3: null, minimumVolumeEnforcement: "BLOCK" as const, sortOrder: 3 },
    { code: "SINO_TRUCK", name: "Sino Truck", baseFare: 5000, minimumFare: 5000, perKmRate: 90, defaultWeightKg: 10000, defaultVolumeM3: 25, minimumVolumeM3: 12, minimumVolumeEnforcement: "BLOCK" as const, sortOrder: 4 },
  ];

  for (const vehicle of vehicles) {
    await prisma.vehicleCategory.upsert({
      where: { code: vehicle.code },
      update: vehicle,
      create: vehicle,
    });
  }

  const units = [
    { code: "LOAD", name: "Load", symbol: "load", allowDecimals: false },
    { code: "M3", name: "Cubic meter", symbol: "m3", allowDecimals: true },
    { code: "TONNE", name: "Tonne", symbol: "t", allowDecimals: true },
    { code: "BAG", name: "Bag", symbol: "bag", allowDecimals: false },
    { code: "PIECE", name: "Piece", symbol: "pc", allowDecimals: false },
    { code: "KG", name: "Kilogram", symbol: "kg", allowDecimals: true },
  ];

  for (const unit of units) {
    await prisma.unit.upsert({
      where: { code: unit.code },
      update: unit,
      create: unit,
    });
  }

  // 1. Sand
  const sand = await prisma.materialCategory.upsert({
    where: { code: "SAND" },
    update: { name: "Sand", sortOrder: 1, isActive: true },
    create: { code: "SAND", name: "Sand", sortOrder: 1, isActive: true },
  });
  const sandRiver = await prisma.materialCategory.upsert({
    where: { code: "SAND_RIVER" },
    update: { name: "River sand", parentId: sand.id, sortOrder: 1, isActive: true },
    create: { code: "SAND_RIVER", name: "River sand", parentId: sand.id, sortOrder: 1, isActive: true },
  });
  const sandQuarry = await prisma.materialCategory.upsert({
    where: { code: "SAND_QUARRY" },
    update: { name: "Quarry sand", parentId: sand.id, sortOrder: 2, isActive: true },
    create: { code: "SAND_QUARRY", name: "Quarry sand", parentId: sand.id, sortOrder: 2, isActive: true },
  });
  const sandFine = await prisma.materialCategory.upsert({
    where: { code: "SAND_FINE" },
    update: { name: "Fine sand", parentId: sand.id, sortOrder: 3, isActive: true },
    create: { code: "SAND_FINE", name: "Fine sand", parentId: sand.id, sortOrder: 3, isActive: true },
  });

  // 2. Gravel and stone
  const gravel = await prisma.materialCategory.upsert({
    where: { code: "GRAVEL" },
    update: { name: "Gravel and stone", sortOrder: 2, isActive: true },
    create: { code: "GRAVEL", name: "Gravel and stone", sortOrder: 2, isActive: true },
  });
  const gravelAggregate = await prisma.materialCategory.upsert({
    where: { code: "GRAVEL_AGGREGATE" },
    update: { name: "Aggregate", parentId: gravel.id, sortOrder: 1, isActive: true },
    create: { code: "GRAVEL_AGGREGATE", name: "Aggregate", parentId: gravel.id, sortOrder: 1, isActive: true },
  });
  const gravelRubble = await prisma.materialCategory.upsert({
    where: { code: "GRAVEL_RUBBLE" },
    update: { name: "Rubble", parentId: gravel.id, sortOrder: 2, isActive: true },
    create: { code: "GRAVEL_RUBBLE", name: "Rubble", parentId: gravel.id, sortOrder: 2, isActive: true },
  });

  // 3. Cement
  const cement = await prisma.materialCategory.upsert({
    where: { code: "CEMENT" },
    update: { name: "Cement", sortOrder: 3, isActive: true },
    create: { code: "CEMENT", name: "Cement", sortOrder: 3, isActive: true },
  });
  const cementBag = await prisma.materialCategory.upsert({
    where: { code: "CEMENT_BAG" },
    update: { name: "Cement 50 kg bag", parentId: cement.id, sortOrder: 1, isActive: true },
    create: { code: "CEMENT_BAG", name: "Cement 50 kg bag", parentId: cement.id, sortOrder: 1, isActive: true },
  });

  // 4. Bricks and blocks
  const bricks = await prisma.materialCategory.upsert({
    where: { code: "BRICKS" },
    update: { name: "Bricks and blocks", sortOrder: 4, isActive: true },
    create: { code: "BRICKS", name: "Bricks and blocks", sortOrder: 4, isActive: true },
  });
  const brickStandard = await prisma.materialCategory.upsert({
    where: { code: "BRICK_STANDARD" },
    update: { name: "Brick", parentId: bricks.id, sortOrder: 1, isActive: true },
    create: { code: "BRICK_STANDARD", name: "Brick", parentId: bricks.id, sortOrder: 1, isActive: true },
  });
  const blockHollow = await prisma.materialCategory.upsert({
    where: { code: "BLOCK_HOLLOW" },
    update: { name: "Block", parentId: bricks.id, sortOrder: 2, isActive: true },
    create: { code: "BLOCK_HOLLOW", name: "Block", parentId: bricks.id, sortOrder: 2, isActive: true },
  });

  // 5. Furniture
  const furniture = await prisma.materialCategory.upsert({
    where: { code: "FURNITURE" },
    update: { name: "Furniture", sortOrder: 5, isActive: true },
    create: { code: "FURNITURE", name: "Furniture", sortOrder: 5, isActive: true },
  });
  const furnSofa = await prisma.materialCategory.upsert({
    where: { code: "FURN_SOFA" },
    update: { name: "Sofa", parentId: furniture.id, sortOrder: 1, isActive: true },
    create: { code: "FURN_SOFA", name: "Sofa", parentId: furniture.id, sortOrder: 1, isActive: true },
  });
  const furnBed = await prisma.materialCategory.upsert({
    where: { code: "FURN_BED" },
    update: { name: "Bed", parentId: furniture.id, sortOrder: 2, isActive: true },
    create: { code: "FURN_BED", name: "Bed", parentId: furniture.id, sortOrder: 2, isActive: true },
  });
  const furnWardrobe = await prisma.materialCategory.upsert({
    where: { code: "FURN_WARDROBE" },
    update: { name: "Wardrobe", parentId: furniture.id, sortOrder: 3, isActive: true },
    create: { code: "FURN_WARDROBE", name: "Wardrobe", parentId: furniture.id, sortOrder: 3, isActive: true },
  });
  const furnTable = await prisma.materialCategory.upsert({
    where: { code: "FURN_TABLE" },
    update: { name: "Table", parentId: furniture.id, sortOrder: 4, isActive: true },
    create: { code: "FURN_TABLE", name: "Table", parentId: furniture.id, sortOrder: 4, isActive: true },
  });
  const furnChair = await prisma.materialCategory.upsert({
    where: { code: "FURN_CHAIR" },
    update: { name: "Chair", parentId: furniture.id, sortOrder: 5, isActive: true },
    create: { code: "FURN_CHAIR", name: "Chair", parentId: furniture.id, sortOrder: 5, isActive: true },
  });

  // 6. Appliances
  const appliances = await prisma.materialCategory.upsert({
    where: { code: "APPLIANCES" },
    update: { name: "Appliances", sortOrder: 6, isActive: true },
    create: { code: "APPLIANCES", name: "Appliances", sortOrder: 6, isActive: true },
  });
  const appFridge = await prisma.materialCategory.upsert({
    where: { code: "APP_FRIDGE" },
    update: { name: "Refrigerator", parentId: appliances.id, sortOrder: 1, isActive: true },
    create: { code: "APP_FRIDGE", name: "Refrigerator", parentId: appliances.id, sortOrder: 1, isActive: true },
  });
  const appWasher = await prisma.materialCategory.upsert({
    where: { code: "APP_WASHER" },
    update: { name: "Washing machine", parentId: appliances.id, sortOrder: 2, isActive: true },
    create: { code: "APP_WASHER", name: "Washing machine", parentId: appliances.id, sortOrder: 2, isActive: true },
  });
  const appCooker = await prisma.materialCategory.upsert({
    where: { code: "APP_COOKER" },
    update: { name: "Cooker", parentId: appliances.id, sortOrder: 3, isActive: true },
    create: { code: "APP_COOKER", name: "Cooker", parentId: appliances.id, sortOrder: 3, isActive: true },
  });
  const appTv = await prisma.materialCategory.upsert({
    where: { code: "APP_TV" },
    update: { name: "TV", parentId: appliances.id, sortOrder: 4, isActive: true },
    create: { code: "APP_TV", name: "TV", parentId: appliances.id, sortOrder: 4, isActive: true },
  });

  // 7. Boxes and bags
  const boxesBags = await prisma.materialCategory.upsert({
    where: { code: "BOXES_BAGS" },
    update: { name: "Boxes and bags", sortOrder: 7, isActive: true },
    create: { code: "BOXES_BAGS", name: "Boxes and bags", sortOrder: 7, isActive: true },
  });
  const boxStandard = await prisma.materialCategory.upsert({
    where: { code: "BOX_STANDARD" },
    update: { name: "Box", parentId: boxesBags.id, sortOrder: 1, isActive: true },
    create: { code: "BOX_STANDARD", name: "Box", parentId: boxesBags.id, sortOrder: 1, isActive: true },
  });
  const bagSack = await prisma.materialCategory.upsert({
    where: { code: "BAG_SACK" },
    update: { name: "Bag", parentId: boxesBags.id, sortOrder: 2, isActive: true },
    create: { code: "BAG_SACK", name: "Bag", parentId: boxesBags.id, sortOrder: 2, isActive: true },
  });
  const mattress = await prisma.materialCategory.upsert({
    where: { code: "MATTRESS" },
    update: { name: "Mattress", parentId: boxesBags.id, sortOrder: 3, isActive: true },
    create: { code: "MATTRESS", name: "Mattress", parentId: boxesBags.id, sortOrder: 3, isActive: true },
  });

  // 8. Whole-house move
  const houseMove = await prisma.materialCategory.upsert({
    where: { code: "HOUSE_MOVE" },
    update: { name: "Whole-house move", sortOrder: 8, isActive: true },
    create: { code: "HOUSE_MOVE", name: "Whole-house move", sortOrder: 8, isActive: true },
  });
  const moveStudio = await prisma.materialCategory.upsert({
    where: { code: "MOVE_STUDIO" },
    update: { name: "Studio", parentId: houseMove.id, sortOrder: 1, isActive: true },
    create: { code: "MOVE_STUDIO", name: "Studio", parentId: houseMove.id, sortOrder: 1, isActive: true },
  });
  const move1Bed = await prisma.materialCategory.upsert({
    where: { code: "MOVE_1BED" },
    update: { name: "1 bedroom", parentId: houseMove.id, sortOrder: 2, isActive: true },
    create: { code: "MOVE_1BED", name: "1 bedroom", parentId: houseMove.id, sortOrder: 2, isActive: true },
  });
  const move2Bed = await prisma.materialCategory.upsert({
    where: { code: "MOVE_2BED" },
    update: { name: "2 bedrooms", parentId: houseMove.id, sortOrder: 3, isActive: true },
    create: { code: "MOVE_2BED", name: "2 bedrooms", parentId: houseMove.id, sortOrder: 3, isActive: true },
  });

  const unitByCode = new Map<string, string>(
    (await prisma.unit.findMany()).map((unit: any) => [unit.code, unit.id]),
  );
  const vehicleByCode = new Map<string, string>(
    (await prisma.vehicleCategory.findMany()).map((vehicle: any) => [
      vehicle.code,
      vehicle.id,
    ]),
  );

  const linkUnits = async (
    materialId: string,
    links: Array<{ unitCode: string; isDefault: boolean; kgPerUnit: number; m3PerUnit: number }>,
  ) => {
    for (const link of links) {
      const unitId = unitByCode.get(link.unitCode);
      if (!unitId) continue;
      await prisma.materialCategoryUnit.upsert({
        where: {
          materialCategoryId_unitId: {
            materialCategoryId: materialId,
            unitId,
          },
        },
        update: { isDefault: link.isDefault, kgPerUnit: link.kgPerUnit, m3PerUnit: link.m3PerUnit },
        create: {
          materialCategoryId: materialId,
          unitId,
          isDefault: link.isDefault,
          kgPerUnit: link.kgPerUnit,
          m3PerUnit: link.m3PerUnit,
        },
      });
    }
  };

  // Unit links
  // Sand
  await linkUnits(sand.id, [
    { unitCode: "M3", isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 19200, m3PerUnit: 12 },
  ]);
  await linkUnits(sandRiver.id, [
    { unitCode: "M3", isDefault: true, kgPerUnit: 1600, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 19200, m3PerUnit: 12 },
  ]);
  await linkUnits(sandQuarry.id, [
    { unitCode: "M3", isDefault: true, kgPerUnit: 1650, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 19800, m3PerUnit: 12 },
  ]);
  await linkUnits(sandFine.id, [
    { unitCode: "M3", isDefault: true, kgPerUnit: 1550, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 18600, m3PerUnit: 12 },
  ]);

  // Gravel
  await linkUnits(gravel.id, [
    { unitCode: "TONNE", isDefault: true, kgPerUnit: 1000, m3PerUnit: 0.6667 },
    { unitCode: "M3", isDefault: false, kgPerUnit: 1500, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 18000, m3PerUnit: 12 },
  ]);
  await linkUnits(gravelAggregate.id, [
    { unitCode: "TONNE", isDefault: true, kgPerUnit: 1000, m3PerUnit: 0.6667 },
    { unitCode: "M3", isDefault: false, kgPerUnit: 1500, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 18000, m3PerUnit: 12 },
  ]);
  await linkUnits(gravelRubble.id, [
    { unitCode: "TONNE", isDefault: true, kgPerUnit: 1000, m3PerUnit: 0.69 },
    { unitCode: "M3", isDefault: false, kgPerUnit: 1450, m3PerUnit: 1 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 17400, m3PerUnit: 12 },
  ]);

  // Cement
  await linkUnits(cement.id, [
    { unitCode: "BAG", isDefault: true, kgPerUnit: 50, m3PerUnit: 0.035 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 600, m3PerUnit: 4.2 },
  ]);
  await linkUnits(cementBag.id, [
    { unitCode: "BAG", isDefault: true, kgPerUnit: 50, m3PerUnit: 0.035 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 600, m3PerUnit: 4.2 },
  ]);

  // Bricks and blocks
  await linkUnits(bricks.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 5, m3PerUnit: 0.005 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 20000, m3PerUnit: 15 },
  ]);
  await linkUnits(brickStandard.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 2.5, m3PerUnit: 0.0015 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 30000, m3PerUnit: 18 },
  ]);
  await linkUnits(blockHollow.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 15, m3PerUnit: 0.012 },
    { unitCode: "LOAD", isDefault: false, kgPerUnit: 18000, m3PerUnit: 14.4 },
  ]);

  // Furniture
  await linkUnits(furniture.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 35, m3PerUnit: 0.8 },
  ]);
  await linkUnits(furnSofa.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 60, m3PerUnit: 1.5 },
  ]);
  await linkUnits(furnBed.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 50, m3PerUnit: 1.2 },
  ]);
  await linkUnits(furnWardrobe.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 70, m3PerUnit: 1.8 },
  ]);
  await linkUnits(furnTable.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 25, m3PerUnit: 0.6 },
  ]);
  await linkUnits(furnChair.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 6, m3PerUnit: 0.15 },
  ]);

  // Appliances
  await linkUnits(appliances.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 40, m3PerUnit: 0.4 },
  ]);
  await linkUnits(appFridge.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 65, m3PerUnit: 0.8 },
  ]);
  await linkUnits(appWasher.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 70, m3PerUnit: 0.4 },
  ]);
  await linkUnits(appCooker.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 45, m3PerUnit: 0.4 },
  ]);
  await linkUnits(appTv.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 15, m3PerUnit: 0.15 },
  ]);

  // Boxes and bags
  await linkUnits(boxesBags.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 15, m3PerUnit: 0.08 },
  ]);
  await linkUnits(boxStandard.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 15, m3PerUnit: 0.08 },
  ]);
  await linkUnits(bagSack.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 15, m3PerUnit: 0.06 },
  ]);
  await linkUnits(mattress.id, [
    { unitCode: "PIECE", isDefault: true, kgPerUnit: 25, m3PerUnit: 0.6 },
  ]);

  // Whole-house move
  await linkUnits(houseMove.id, [
    { unitCode: "LOAD", isDefault: true, kgPerUnit: 1400, m3PerUnit: 12 },
  ]);
  await linkUnits(moveStudio.id, [
    { unitCode: "LOAD", isDefault: true, kgPerUnit: 600, m3PerUnit: 6 },
  ]);
  await linkUnits(move1Bed.id, [
    { unitCode: "LOAD", isDefault: true, kgPerUnit: 1400, m3PerUnit: 12 },
  ]);
  await linkUnits(move2Bed.id, [
    { unitCode: "LOAD", isDefault: true, kgPerUnit: 2800, m3PerUnit: 22 },
  ]);

  // Item rates (provisional)
  const rateRows: Array<{
    materialCategoryId: string;
    unitId: string;
    vehicleCategoryId: string | null;
    rate: number;
  }> = [];

  const allMaterials = [
    sand, sandRiver, sandQuarry, sandFine,
    gravel, gravelAggregate, gravelRubble,
    cement, cementBag,
    bricks, brickStandard, blockHollow,
    furniture, furnSofa, furnBed, furnWardrobe, furnTable, furnChair,
    appliances, appFridge, appWasher, appCooker, appTv,
    boxesBags, boxStandard, bagSack, mattress,
    houseMove, moveStudio, move1Bed, move2Bed,
  ];

  const materialByCode = new Map<string, any>(
    allMaterials.map((m) => [m.code, m]),
  );

  const addRate = (
    materialCode: string,
    unitCode: string,
    vehicleCode: string | null,
    rate: number,
  ) => {
    const material = materialByCode.get(materialCode);
    if (!material) throw new Error(`Unknown material code: ${materialCode}`);
    const unitId = unitByCode.get(unitCode);
    if (!unitId) throw new Error(`Unknown unit code: ${unitCode}`);
    const vehicleCategoryId =
      vehicleCode === null ? null : vehicleByCode.get(vehicleCode) ?? null;
    if (vehicleCode && !vehicleCategoryId) {
      throw new Error(`Unknown vehicle code: ${vehicleCode}`);
    }
    rateRows.push({
      materialCategoryId: material.id,
      unitId,
      vehicleCategoryId,
      rate,
    });
  };

  // Sand (all vehicles & Sino Truck)
  addRate("SAND", "LOAD", null, 1200);
  addRate("SAND", "M3", null, 100);
  addRate("SAND_RIVER", "LOAD", "SINO_TRUCK", 1500);
  addRate("SAND_RIVER", "M3", "SINO_TRUCK", 90);

  // Cement
  addRate("CEMENT", "BAG", null, 6);
  addRate("CEMENT", "LOAD", null, 1200);

  // Gravel
  addRate("GRAVEL", "TONNE", null, 80);
  addRate("GRAVEL", "M3", null, 128);
  addRate("GRAVEL", "LOAD", null, 1500);

  // Bricks
  addRate("BRICKS", "PIECE", null, 3);
  addRate("BRICKS", "LOAD", null, 1500);

  // Household - Furniture
  addRate("FURNITURE", "PIECE", null, 80);
  addRate("FURN_SOFA", "PIECE", null, 120);
  addRate("FURN_BED", "PIECE", null, 100);
  addRate("FURN_WARDROBE", "PIECE", null, 140);
  addRate("FURN_CHAIR", "PIECE", null, 25);

  // Household - Appliances
  addRate("APPLIANCES", "PIECE", null, 100);
  addRate("APP_FRIDGE", "PIECE", null, 150);
  addRate("APP_WASHER", "PIECE", null, 120);
  addRate("APP_TV", "PIECE", null, 60);

  // Household - Boxes and bags
  addRate("BOXES_BAGS", "PIECE", null, 25);
  addRate("MATTRESS", "PIECE", null, 50);

  // Household - Whole-house move
  addRate("HOUSE_MOVE", "LOAD", null, 3500);
  addRate("MOVE_STUDIO", "LOAD", null, 2500);
  addRate("MOVE_1BED", "LOAD", null, 3500);
  addRate("MOVE_2BED", "LOAD", null, 5500);

  for (const row of rateRows) {
    const existing = await prisma.itemRate.findFirst({
      where: {
        materialCategoryId: row.materialCategoryId,
        unitId: row.unitId,
        vehicleCategoryId: row.vehicleCategoryId,
      },
    });
    if (existing) {
      await prisma.itemRate.update({
        where: { id: existing.id },
        data: { rate: row.rate, isActive: true },
      });
    } else {
      await prisma.itemRate.create({ data: { ...row, isActive: true } });
    }
  }

  const tripRules: Array<{ key: string; value: any }> = [
    { key: "vatRate", value: 0.15 },
    { key: "platformFeeRate", value: 0.05 },
    { key: "returnDistanceChargeable", value: false },
    { key: "seasonalRate", value: 0 },
    {
      key: "serviceFees",
      value: { fragile: 300, liftgate: 250 },
    },
    { key: "roadAdjustments", value: {} },
  ];

  for (const rule of tripRules) {
    await prisma.tripRule.upsert({
      where: { key: rule.key },
      update: { value: rule.value },
      create: { key: rule.key, value: rule.value },
    });
  }

  const published = await prisma.pricingVersion.findFirst({
    where: { version: 1 },
  });
  if (!published) {
    await prisma.pricingVersion.create({
      data: {
        version: 1,
        status: "published",
        notes: "Initial seeded pricing catalog",
      },
    });
  } else if (published.status !== "published") {
    await prisma.pricingVersion.update({
      where: { id: published.id },
      data: { status: "published", publishedAt: new Date() },
    });
  }

  console.log("Pricing catalog seeded.");
}

if (require.main === module) {
  (async () => {
    try {
      if (!pricingOnly) {
        await seedAdmin();
      }
      await seedPricing();
    } catch (error) {
      console.error(error);
      process.exit(1);
    } finally {
      await prisma.$disconnect();
    }
  })();
}