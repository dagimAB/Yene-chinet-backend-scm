-- Fix backfill: ensure only DriverOffer records where the same driver who
-- accepted the offer also completed the trip are marked fulfilled.
--
-- The previous migration (20260717103000) did not filter by
-- "Trip"."assignedDriverUserId" = "DriverOffer"."driverUserId", which could
-- have incorrectly fulfilled offers accepted by a different driver for the
-- same freight request.
--
-- This migration:
-- 1. Reverts any DriverOffer that was incorrectly fulfilled (where the
--    accepting driver is NOT the completing driver) back to 'accepted'.
-- 2. Then applies the correct backfill with the driver-matching filter.

-- Step 1: Revert incorrectly fulfilled offers
UPDATE "DriverOffer"
SET status = 'accepted'::"OfferStatus",
    "updatedAt" = NOW()
WHERE status = 'fulfilled'::"OfferStatus"
  AND "freightRequestId" IN (
    SELECT "Trip"."freightRequestId" FROM "Trip"
    WHERE "Trip"."status" = 'delivered'::"TripStatus"
      AND "Trip"."assignedDriverUserId" <> "DriverOffer"."driverUserId"
  );

-- Step 2: Backfill (correctly) any accepted offers that belong to the
-- completing driver but were missed by the previous migration.
UPDATE "DriverOffer"
SET status = 'fulfilled'::"OfferStatus",
    "updatedAt" = NOW()
WHERE status = 'accepted'::"OfferStatus"
  AND EXISTS (
    SELECT 1 FROM "Trip"
    WHERE "Trip"."freightRequestId" = "DriverOffer"."freightRequestId"
      AND "Trip"."status" = 'delivered'::"TripStatus"
      AND "Trip"."assignedDriverUserId" = "DriverOffer"."driverUserId"
  );
