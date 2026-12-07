-- AlterTable
ALTER TABLE "Dispute" ADD COLUMN     "openedById" UUID,
ADD COLUMN     "openedByRole" TEXT;

-- CreateIndex
CREATE INDEX "Dispute_openedById_idx" ON "Dispute"("openedById");

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_openedById_fkey" FOREIGN KEY ("openedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Legacy rows are intentionally left with openedByRole = NULL: the true complainant
-- is unrecoverable, because reportDispute stored trip parties rather than the caller.
-- A null role renders as "Unknown" in the admin dashboard, which is correct; guessing
-- would reintroduce the misattribution bug for historical rows.