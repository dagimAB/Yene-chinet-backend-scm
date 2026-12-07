-- Add VehicleType enum and migrate existing string values

CREATE TYPE "VehicleType" AS ENUM ('PICKUP', 'MINI_TRUCK', 'MEDIUM_TRUCK', 'HEAVY_TRUCK');

ALTER TABLE "Vehicle"
  ALTER COLUMN "vehicleType" TYPE "VehicleType"
  USING (CASE "vehicleType"
    WHEN 'PICKUP' THEN 'PICKUP'::"VehicleType"
    WHEN 'picked' THEN 'PICKUP'::"VehicleType"
    WHEN 'Picked' THEN 'PICKUP'::"VehicleType"
    WHEN 'mini' THEN 'MINI_TRUCK'::"VehicleType"
    WHEN 'small' THEN 'MINI_TRUCK'::"VehicleType"
    WHEN 'sino' THEN 'MEDIUM_TRUCK'::"VehicleType"
    WHEN 'heavy' THEN 'HEAVY_TRUCK'::"VehicleType"
    WHEN 'medium' THEN 'MEDIUM_TRUCK'::"VehicleType"
    ELSE 'PICKUP'::"VehicleType"
  END);

ALTER TABLE "FreightRequest"
  ALTER COLUMN "truckType" TYPE "VehicleType"
  USING (CASE
    WHEN "truckType" IS NULL THEN NULL
    ELSE (CASE "truckType"
      WHEN 'PICKUP' THEN 'PICKUP'::"VehicleType"
      WHEN 'MINI_TRUCK' THEN 'MINI_TRUCK'::"VehicleType"
      WHEN 'MEDIUM_TRUCK' THEN 'MEDIUM_TRUCK'::"VehicleType"
      WHEN 'HEAVY_TRUCK' THEN 'HEAVY_TRUCK'::"VehicleType"
      WHEN 'pickup' THEN 'PICKUP'::"VehicleType"
      WHEN 'mini' THEN 'MINI_TRUCK'::"VehicleType"
      WHEN 'small' THEN 'MINI_TRUCK'::"VehicleType"
      WHEN 'sino' THEN 'MEDIUM_TRUCK'::"VehicleType"
      WHEN 'heavy' THEN 'HEAVY_TRUCK'::"VehicleType"
      WHEN 'medium' THEN 'MEDIUM_TRUCK'::"VehicleType"
      ELSE 'PICKUP'::"VehicleType"
    END)
  END);