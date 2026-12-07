DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'VehicleDocumentType' AND n.nspname = 'public'
  ) THEN
    CREATE TYPE "VehicleDocumentType" AS ENUM (
      'insurance',
      'ownership',
      'registration',
      'inspection'
    );
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "VehicleDocument" (
  "id" UUID NOT NULL,
  "vehicleId" UUID NOT NULL,
  "type" "VehicleDocumentType" NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "status" "DocumentStatus" NOT NULL DEFAULT 'pending',
  "issuedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "VehicleDocument_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VehicleDocument_vehicleId_idx"
ON "VehicleDocument" ("vehicleId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'VehicleDocument_vehicleId_fkey'
  ) THEN
    ALTER TABLE "VehicleDocument"
    ADD CONSTRAINT "VehicleDocument_vehicleId_fkey"
    FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END
$$;
