-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "description" TEXT;

-- Nullable on purpose. Legacy rows packed the free text into `reason`
-- (e.g. "Payment: goods crushed on the left side") and have no separate
-- description. The admin display mapper renders such rows verbatim rather
-- than dropping the original text.