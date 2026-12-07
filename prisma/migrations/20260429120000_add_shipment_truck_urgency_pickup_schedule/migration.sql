ALTER TABLE "FreightRequest"
ADD COLUMN "truckType" TEXT,
ADD COLUMN "deliveryUrgency" TEXT,
ADD COLUMN "pickupSchedule" TIMESTAMP(3);
