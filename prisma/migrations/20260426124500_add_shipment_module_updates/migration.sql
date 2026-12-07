CREATE TYPE "FreightRequestStatus_new" AS ENUM (
  'pending',
  'matching',
  'driver_assigned',
  'in_transit',
  'delivered',
  'cancelled'
);

ALTER TABLE "FreightRequest"
ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "FreightRequest"
ALTER COLUMN "status" TYPE "FreightRequestStatus_new"
USING (
  CASE
    WHEN "status"::text = 'draft' THEN 'pending'::"FreightRequestStatus_new"
    WHEN "status"::text = 'pending_matching' THEN 'matching'::"FreightRequestStatus_new"
    WHEN "status"::text = 'offered' THEN 'matching'::"FreightRequestStatus_new"
    WHEN "status"::text = 'assigned' THEN 'driver_assigned'::"FreightRequestStatus_new"
    WHEN "status"::text = 'in_transit' THEN 'in_transit'::"FreightRequestStatus_new"
    WHEN "status"::text = 'completed' THEN 'delivered'::"FreightRequestStatus_new"
    WHEN "status"::text = 'cancelled' THEN 'cancelled'::"FreightRequestStatus_new"
  END
);

DROP TYPE "FreightRequestStatus";
ALTER TYPE "FreightRequestStatus_new" RENAME TO "FreightRequestStatus";

ALTER TABLE "FreightRequest"
ALTER COLUMN "status" SET DEFAULT 'pending';

CREATE TABLE "ShipmentPhoto" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShipmentPhoto_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ShipmentPhoto" ADD CONSTRAINT "ShipmentPhoto_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
