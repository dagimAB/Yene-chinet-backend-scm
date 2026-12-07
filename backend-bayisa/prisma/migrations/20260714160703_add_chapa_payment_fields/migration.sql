/*
  Warnings:

  - A unique constraint covering the columns `[chapaTxRef]` on the table `Payment` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_tripId_fkey";

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "chapaResponse" JSONB,
ADD COLUMN     "chapaTxRef" TEXT,
ADD COLUMN     "freightRequestId" UUID,
ALTER COLUMN "tripId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_chapaTxRef_key" ON "Payment"("chapaTxRef");

-- CreateIndex
CREATE INDEX "Payment_freightRequestId_idx" ON "Payment"("freightRequestId");

-- CreateIndex
CREATE INDEX "Payment_tripId_idx" ON "Payment"("tripId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
