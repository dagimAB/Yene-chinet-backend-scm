-- CreateEnum (guarded: already exists on live DB)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ScheduleType') THEN
        CREATE TYPE "ScheduleType" AS ENUM ('instant', 'scheduled');
    END IF;
END
$$;

-- AlterEnum (guarded: already applied on live DB)
ALTER TYPE "FreightRequestStatus" ADD VALUE IF NOT EXISTS 'scheduled';

-- AlterEnum (guarded: already applied on live DB)
ALTER TYPE "TripStatus" ADD VALUE IF NOT EXISTS 'scheduled';

-- AlterTable (guarded: columns missing on live DB)
ALTER TABLE "FreightRequest" ADD COLUMN IF NOT EXISTS "pickupWindowEnd" TIMESTAMP(3);
ALTER TABLE "FreightRequest" ADD COLUMN IF NOT EXISTS "scheduleType" "ScheduleType";
ALTER TABLE "FreightRequest" ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMP(3);

-- AlterTable (guarded: column missing on live DB)
ALTER TABLE "Trip" ADD COLUMN IF NOT EXISTS "scheduledPickupAt" TIMESTAMP(3);
