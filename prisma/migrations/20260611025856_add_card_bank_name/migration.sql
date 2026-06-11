-- AlterTable
ALTER TABLE "CreditCard" ADD COLUMN     "bankName" TEXT;

-- AlterTable
ALTER TABLE "RecurringCycle" ALTER COLUMN "updatedAt" DROP DEFAULT;
