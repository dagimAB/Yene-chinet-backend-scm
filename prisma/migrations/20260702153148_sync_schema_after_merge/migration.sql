/*
  Warnings:

  - A unique constraint covering the columns `[tripId,reviewerUserId]` on the table `Review` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "TripPhotoType" AS ENUM ('pickup', 'delivery');

-- DropForeignKey
ALTER TABLE "Review" DROP CONSTRAINT "Review_tripId_fkey";

-- DropIndex
DROP INDEX "Review_tripId_key";

-- AlterTable
ALTER TABLE "DriverProfile" ADD COLUMN     "acceptedJobs" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "activeDispute" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cancelledRecently" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "cancelledRecentlyAt" TIMESTAMP(3),
ADD COLUMN     "cancelledTrips" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "completedTrips" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "insuranceExpiry" TIMESTAMP(3),
ADD COLUMN     "isEligibleForMatching" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totalOfferedJobs" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "FreightRequest" ADD COLUMN     "claimedByOrganizationId" UUID;

-- CreateTable
CREATE TABLE "MatchLog" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "driverUserId" UUID,
    "distanceScore" DOUBLE PRECISION,
    "ratingScore" DOUBLE PRECISION,
    "acceptanceScore" DOUBLE PRECISION,
    "totalScore" DOUBLE PRECISION,
    "notifiedAt" TIMESTAMP(3),
    "response" TEXT,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripPhoto" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "photoType" "TripPhotoType" NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TripPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteHistory" (
    "id" UUID NOT NULL,
    "driverUserId" UUID NOT NULL,
    "originZone" TEXT NOT NULL,
    "destinationZone" TEXT NOT NULL,
    "tripCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RouteHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreferredDriver" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "driverUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreferredDriver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GpsHistory" (
    "id" UUID NOT NULL,
    "driverUserId" UUID NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GpsHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MatchLog_freightRequestId_idx" ON "MatchLog"("freightRequestId");

-- CreateIndex
CREATE INDEX "MatchLog_driverUserId_idx" ON "MatchLog"("driverUserId");

-- CreateIndex
CREATE INDEX "TripPhoto_tripId_idx" ON "TripPhoto"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "RouteHistory_driverUserId_originZone_destinationZone_key" ON "RouteHistory"("driverUserId", "originZone", "destinationZone");

-- CreateIndex
CREATE UNIQUE INDEX "PreferredDriver_customerId_driverUserId_key" ON "PreferredDriver"("customerId", "driverUserId");

-- CreateIndex
CREATE INDEX "GpsHistory_driverUserId_idx" ON "GpsHistory"("driverUserId");

-- CreateIndex
CREATE INDEX "Review_reviewedUserId_idx" ON "Review"("reviewedUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Review_tripId_reviewerUserId_key" ON "Review"("tripId", "reviewerUserId");

-- CreateIndex
CREATE INDEX "Trip_assignedDriverUserId_idx" ON "Trip"("assignedDriverUserId");

-- CreateIndex
CREATE INDEX "Trip_status_idx" ON "Trip"("status");

-- CreateIndex
CREATE INDEX "Trip_assignedDriverUserId_status_idx" ON "Trip"("assignedDriverUserId", "status");

-- AddForeignKey
ALTER TABLE "MatchLog" ADD CONSTRAINT "MatchLog_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripPhoto" ADD CONSTRAINT "TripPhoto_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Review" ADD CONSTRAINT "Review_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteHistory" ADD CONSTRAINT "RouteHistory_driverUserId_fkey" FOREIGN KEY ("driverUserId") REFERENCES "DriverProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferredDriver" ADD CONSTRAINT "PreferredDriver_driverUserId_fkey" FOREIGN KEY ("driverUserId") REFERENCES "DriverProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferredDriver" ADD CONSTRAINT "PreferredDriver_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
