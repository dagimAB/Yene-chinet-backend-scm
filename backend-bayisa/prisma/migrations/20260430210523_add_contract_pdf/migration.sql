-- CreateTable
CREATE TABLE "ContractPdf" (
    "id" UUID NOT NULL,
    "freightRequestId" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "size" INTEGER,
    "contentType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContractPdf_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContractPdf_freightRequestId_idx" ON "ContractPdf"("freightRequestId");

-- AddForeignKey
ALTER TABLE "ContractPdf" ADD CONSTRAINT "ContractPdf_freightRequestId_fkey" FOREIGN KEY ("freightRequestId") REFERENCES "FreightRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
