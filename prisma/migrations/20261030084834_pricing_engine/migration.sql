-- CreateEnum
CREATE TYPE "PricingVersionStatus" AS ENUM ('draft', 'published', 'archived');

-- CreateEnum
CREATE TYPE "CatalogAuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'PUBLISH', 'RETIRE');

-- CreateEnum
CREATE TYPE "RateSource" AS ENUM ('SUBCATEGORY_VEHICLE', 'SUBCATEGORY_ALL', 'CATEGORY_VEHICLE', 'CATEGORY_ALL', 'MANUAL_REVIEW');

-- AlterTable
ALTER TABLE "FreightRequest" ADD COLUMN     "breakdown" JSONB,
ADD COLUMN     "distanceKm" DOUBLE PRECISION,
ADD COLUMN     "minimumFareApplied" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "platformFee" DOUBLE PRECISION,
ADD COLUMN     "pricingVersionId" UUID,
ADD COLUMN     "vatAmount" DOUBLE PRECISION,
ADD COLUMN     "vehicleCategoryId" UUID;

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "vehicleCategoryId" UUID;

-- CreateTable
CREATE TABLE "vehicle_categories" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseFare" DOUBLE PRECISION NOT NULL,
    "minimumFare" DOUBLE PRECISION NOT NULL,
    "perKmRate" DOUBLE PRECISION NOT NULL,
    "defaultWeightKg" DOUBLE PRECISION,
    "defaultVolumeM3" DOUBLE PRECISION,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "units" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "allowDecimals" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_categories" (
    "id" UUID NOT NULL,
    "parentId" UUID,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "defaultUnitId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_category_units" (
    "id" UUID NOT NULL,
    "materialCategoryId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "kgPerUnit" DOUBLE PRECISION NOT NULL,
    "m3PerUnit" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_category_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_rates" (
    "id" UUID NOT NULL,
    "materialCategoryId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "vehicleCategoryId" UUID,
    "rate" DOUBLE PRECISION NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "versionId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "item_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_rate_tiers" (
    "id" UUID NOT NULL,
    "itemRateId" UUID NOT NULL,
    "minQty" DOUBLE PRECISION NOT NULL,
    "maxQty" DOUBLE PRECISION,
    "rate" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "item_rate_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_rules" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "versionId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trip_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_versions" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "PricingVersionStatus" NOT NULL DEFAULT 'draft',
    "notes" TEXT,
    "publishedAt" TIMESTAMP(3),
    "publishedByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_audits" (
    "id" UUID NOT NULL,
    "versionId" UUID,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "action" "CatalogAuditAction" NOT NULL,
    "oldValue" JSONB,
    "newValue" JSONB,
    "reason" TEXT,
    "actorUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "catalog_audits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "freight_request_items" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "materialCategoryId" UUID NOT NULL,
    "unitId" UUID NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "appliedRate" DOUBLE PRECISION,
    "lineTotal" DOUBLE PRECISION,
    "rateSource" "RateSource",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "freight_request_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_categories_code_key" ON "vehicle_categories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "units_code_key" ON "units"("code");

-- CreateIndex
CREATE UNIQUE INDEX "material_categories_code_key" ON "material_categories"("code");

-- CreateIndex
CREATE INDEX "material_categories_parentId_idx" ON "material_categories"("parentId");

-- CreateIndex
CREATE INDEX "material_category_units_unitId_idx" ON "material_category_units"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "material_category_units_materialCategoryId_unitId_key" ON "material_category_units"("materialCategoryId", "unitId");

-- CreateIndex
CREATE INDEX "item_rates_materialCategoryId_unitId_vehicleCategoryId_idx" ON "item_rates"("materialCategoryId", "unitId", "vehicleCategoryId");

-- CreateIndex
CREATE INDEX "item_rates_versionId_idx" ON "item_rates"("versionId");

-- CreateIndex
CREATE INDEX "item_rate_tiers_itemRateId_idx" ON "item_rate_tiers"("itemRateId");

-- CreateIndex
CREATE UNIQUE INDEX "trip_rules_key_key" ON "trip_rules"("key");

-- CreateIndex
CREATE UNIQUE INDEX "pricing_versions_version_key" ON "pricing_versions"("version");

-- CreateIndex
CREATE INDEX "catalog_audits_entity_entityId_idx" ON "catalog_audits"("entity", "entityId");

-- CreateIndex
CREATE INDEX "freight_request_items_freightRequestId_idx" ON "freight_request_items"("freightRequestId");

-- CreateIndex
CREATE INDEX "FreightRequest_vehicleCategoryId_idx" ON "FreightRequest"("vehicleCategoryId");

-- CreateIndex
CREATE INDEX "FreightRequest_pricingVersionId_idx" ON "FreightRequest"("pricingVersionId");

-- CreateIndex
CREATE INDEX "Vehicle_vehicleCategoryId_idx" ON "Vehicle"("vehicleCategoryId");

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_vehicleCategoryId_fkey" FOREIGN KEY ("vehicleCategoryId") REFERENCES "vehicle_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreightRequest" ADD CONSTRAINT "FreightRequest_vehicleCategoryId_fkey" FOREIGN KEY ("vehicleCategoryId") REFERENCES "vehicle_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_categories" ADD CONSTRAINT "material_categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "material_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_category_units" ADD CONSTRAINT "material_category_units_materialCategoryId_fkey" FOREIGN KEY ("materialCategoryId") REFERENCES "material_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_category_units" ADD CONSTRAINT "material_category_units_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_rates" ADD CONSTRAINT "item_rates_materialCategoryId_fkey" FOREIGN KEY ("materialCategoryId") REFERENCES "material_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_rates" ADD CONSTRAINT "item_rates_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_rates" ADD CONSTRAINT "item_rates_vehicleCategoryId_fkey" FOREIGN KEY ("vehicleCategoryId") REFERENCES "vehicle_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_rate_tiers" ADD CONSTRAINT "item_rate_tiers_itemRateId_fkey" FOREIGN KEY ("itemRateId") REFERENCES "item_rates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_request_items" ADD CONSTRAINT "freight_request_items_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_request_items" ADD CONSTRAINT "freight_request_items_materialCategoryId_fkey" FOREIGN KEY ("materialCategoryId") REFERENCES "material_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "freight_request_items" ADD CONSTRAINT "freight_request_items_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
