-- Remove counter-offer support from DriverOffer

ALTER TABLE "DriverOffer" DROP COLUMN IF EXISTS "offeredPrice";
ALTER TABLE "DriverOffer" DROP COLUMN IF EXISTS "includesServices";
ALTER TABLE "DriverOffer" DROP COLUMN IF EXISTS "excludesServices";
ALTER TABLE "DriverOffer" DROP COLUMN IF EXISTS "explanation";
ALTER TABLE "DriverOffer" DROP COLUMN IF EXISTS "deviationRatio";
ALTER TABLE "DriverOffer" DROP COLUMN IF EXISTS "requiresReview";
