-- CreateEnum
CREATE TYPE "MatchingRunStatus" AS ENUM ('queued', 'running', 'cancelled', 'failed', 'assigned');

-- CreateTable
CREATE TABLE "matching_runs" (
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

    CONSTRAINT "matching_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_offers" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "matchingRunId" UUID NOT NULL,
    "driverUserId" UUID NOT NULL,
    "vehicleId" UUID,
    "status" "OfferStatus" NOT NULL DEFAULT 'sent',
    "score" DOUBLE PRECISION NOT NULL,
    "distanceMeters" INTEGER NOT NULL,
    "etaSeconds" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "driver_offers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "matching_runs_freightRequestId_idx" ON "matching_runs"("freightRequestId");

-- CreateIndex
CREATE INDEX "driver_offers_driverUserId_status_idx" ON "driver_offers"("driverUserId", "status");

-- CreateIndex
CREATE INDEX "driver_offers_freightRequestId_status_idx" ON "driver_offers"("freightRequestId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "uniq_offer_per_driver_per_request" ON "driver_offers"("freightRequestId", "driverUserId");

-- AddForeignKey
ALTER TABLE "matching_runs" ADD CONSTRAINT "matching_runs_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_offers" ADD CONSTRAINT "driver_offers_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_offers" ADD CONSTRAINT "driver_offers_matchingRunId_fkey" FOREIGN KEY ("matchingRunId") REFERENCES "matching_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_offers" ADD CONSTRAINT "driver_offers_driverUserId_fkey" FOREIGN KEY ("driverUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "driver_offers" ADD CONSTRAINT "driver_offers_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
