-- CreateEnum
CREATE TYPE "MinimumVolumeEnforcement" AS ENUM ('BLOCK', 'WARN', 'OFF');

-- AlterTable
ALTER TABLE "vehicle_categories"
ADD COLUMN "minimumVolumeM3" DOUBLE PRECISION,
ADD COLUMN "minimumVolumeEnforcement" "MinimumVolumeEnforcement" NOT NULL DEFAULT 'BLOCK';

-- Default existing Sino Truck capacity rule
UPDATE "vehicle_categories"
SET "minimumVolumeM3" = 12
WHERE "code" = 'SINO_TRUCK';
