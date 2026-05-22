-- AlterEnum
ALTER TYPE "ApprovalStage" ADD VALUE 'EXEC';

-- AlterEnum: Remove TOP_UP from CardBalanceEntryType
BEGIN;
CREATE TYPE "CardBalanceEntryType_new" AS ENUM ('OPENING_BALANCE', 'LIMIT_INCREASE', 'BANK_REPAYMENT', 'PAYMENT');
ALTER TABLE "CardBalanceEntry" ALTER COLUMN "type" TYPE "CardBalanceEntryType_new" USING ("type"::text::"CardBalanceEntryType_new");
ALTER TYPE "CardBalanceEntryType" RENAME TO "CardBalanceEntryType_old";
ALTER TYPE "CardBalanceEntryType_new" RENAME TO "CardBalanceEntryType";
DROP TYPE "public"."CardBalanceEntryType_old";
COMMIT;

-- AlterEnum
ALTER TYPE "RequestStatus" ADD VALUE 'EXEC_REVIEW';
ALTER TYPE "RequestStatus" ADD VALUE 'WITHDRAWN';

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'CHAIRMAN';
ALTER TYPE "Role" ADD VALUE 'COO';

-- AlterTable: CardBalanceEntry cross-currency columns
ALTER TABLE "CardBalanceEntry" ADD COLUMN "exchangeRate" DECIMAL(10,6),
ADD COLUMN "originalAmount" DECIMAL(10,2),
ADD COLUMN "originalCurrency" TEXT;

-- AlterTable: CreditCard currency column
ALTER TABLE "CreditCard" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';

-- AlterTable: PaymentRequest new columns + make company nullable
ALTER TABLE "PaymentRequest"
ADD COLUMN "assignedExecId" TEXT,
ADD COLUMN "budgetJustification" TEXT,
ADD COLUMN "budgetStatus" TEXT,
ADD COLUMN "requestNumber" TEXT NOT NULL DEFAULT '',
ALTER COLUMN "company" DROP NOT NULL;

-- AlterTable: User make company nullable
ALTER TABLE "User" ALTER COLUMN "company" DROP NOT NULL;

-- CreateTable: Notification
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "requestId" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: unique requestNumber
CREATE UNIQUE INDEX "PaymentRequest_requestNumber_key" ON "PaymentRequest"("requestNumber");

-- AddForeignKey: assignedExec
ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_assignedExecId_fkey" FOREIGN KEY ("assignedExecId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: Notification -> User
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
