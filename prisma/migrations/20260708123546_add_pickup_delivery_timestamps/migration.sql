-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "deliveryConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "pickupConfirmedAt" TIMESTAMP(3);
