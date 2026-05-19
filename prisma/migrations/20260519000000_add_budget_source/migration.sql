-- CreateTable
CREATE TABLE "BudgetSource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetSource_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "PaymentRequest" ADD COLUMN "budgetSourceId" TEXT;

-- AddForeignKey
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_budgetSourceId_fkey" FOREIGN KEY ("budgetSourceId") REFERENCES "BudgetSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;
