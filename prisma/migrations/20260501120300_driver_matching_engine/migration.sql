-- AlterEnum
ALTER TYPE "OfferStatus" ADD VALUE 'candidate';

-- AlterTable
ALTER TABLE "driver_offers" ADD COLUMN     "sentAt" TIMESTAMP(3),
ALTER COLUMN "status" SET DEFAULT 'candidate',
ALTER COLUMN "expiresAt" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "driver_offers_freightRequestId_score_idx" ON "driver_offers"("freightRequestId", "score" DESC);
