-- Backfill existing delivered trips: mark accepted DriverOffer records as fulfilled
-- only when the same driver who accepted the offer also completed the trip.
-- This prevents incorrectly fulfilling offers that were accepted by a different
-- driver (e.g., if the original driver cancelled after acceptance and another
-- driver completed the trip).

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
