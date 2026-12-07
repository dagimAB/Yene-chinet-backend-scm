/*
  Warnings:

  - You are about to drop the `driver_offers` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `matching_runs` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropForeignKey
ALTER TABLE "driver_offers" DROP CONSTRAINT "driver_offers_driverUserId_fkey";

-- DropForeignKey
ALTER TABLE "driver_offers" DROP CONSTRAINT "driver_offers_freightRequestId_fkey";

-- DropForeignKey
ALTER TABLE "driver_offers" DROP CONSTRAINT "driver_offers_matchingRunId_fkey";

-- DropForeignKey
ALTER TABLE "driver_offers" DROP CONSTRAINT "driver_offers_vehicleId_fkey";

-- DropForeignKey
ALTER TABLE "matching_runs" DROP CONSTRAINT "matching_runs_freightRequestId_fkey";

-- DropTable
DROP TABLE "driver_offers";

-- DropTable
DROP TABLE "matching_runs";

-- CreateTable
CREATE TABLE "MatchingRun" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "status" "MatchingRunStatus" NOT NULL DEFAULT 'queued',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "pickupLat" DOUBLE PRECISION NOT NULL,
    "pickupLng" DOUBLE PRECISION NOT NULL,
    "dropoffLat" DOUBLE PRECISION NOT NULL,
    "dropoffLng" DOUBLE PRECISION NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatchingRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverOffer" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "matchingRunId" UUID,
    "driverUserId" UUID NOT NULL,
    "vehicleId" UUID,
    "status" "OfferStatus" NOT NULL DEFAULT 'candidate',
    "score" DOUBLE PRECISION NOT NULL,
    "distanceMeters" INTEGER NOT NULL,
    "etaSeconds" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MatchingRun_freightRequestId_idx" ON "MatchingRun"("freightRequestId");

-- CreateIndex
CREATE INDEX "DriverOffer_freightRequestId_idx" ON "DriverOffer"("freightRequestId");

-- CreateIndex
CREATE INDEX "DriverOffer_driverUserId_idx" ON "DriverOffer"("driverUserId");

-- CreateIndex
CREATE UNIQUE INDEX "DriverOffer_freightRequestId_driverUserId_key" ON "DriverOffer"("freightRequestId", "driverUserId");

-- AddForeignKey
ALTER TABLE "MatchingRun" ADD CONSTRAINT "MatchingRun_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverOffer" ADD CONSTRAINT "DriverOffer_driverUserId_fkey" FOREIGN KEY ("driverUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverOffer" ADD CONSTRAINT "DriverOffer_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverOffer" ADD CONSTRAINT "DriverOffer_matchingRunId_fkey" FOREIGN KEY ("matchingRunId") REFERENCES "MatchingRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverOffer" ADD CONSTRAINT "DriverOffer_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
