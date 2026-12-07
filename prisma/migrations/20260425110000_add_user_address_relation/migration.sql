ALTER TABLE "User"
ADD COLUMN "addressId" UUID;

ALTER TABLE "User"
ADD CONSTRAINT "User_addressId_fkey"
FOREIGN KEY ("addressId") REFERENCES "Location"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

CREATE UNIQUE INDEX "User_addressId_key" ON "User"("addressId");
