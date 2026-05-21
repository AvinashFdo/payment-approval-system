-- AlterTable: add true-value adjustment fields to CardBalanceEntry
ALTER TABLE "CardBalanceEntry" ADD COLUMN "adjustedAmount" DECIMAL(10,2);
ALTER TABLE "CardBalanceEntry" ADD COLUMN "adjustedBy" TEXT;
ALTER TABLE "CardBalanceEntry" ADD COLUMN "adjustedAt" TIMESTAMP(3);
