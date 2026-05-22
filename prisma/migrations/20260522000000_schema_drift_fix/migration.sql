-- ─────────────────────────────────────────────────────────────────────────────
-- Schema drift fix — idempotent (safe to run on a DB that already has these
-- changes applied, e.g. production RDS after manual schema evolution)
-- ─────────────────────────────────────────────────────────────────────────────

-- AlterEnum: ApprovalStage — add EXEC
DO $$ BEGIN
  ALTER TYPE "ApprovalStage" ADD VALUE 'EXEC';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum: RequestStatus — add EXEC_REVIEW
DO $$ BEGIN
  ALTER TYPE "RequestStatus" ADD VALUE 'EXEC_REVIEW';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum: RequestStatus — add WITHDRAWN
DO $$ BEGIN
  ALTER TYPE "RequestStatus" ADD VALUE 'WITHDRAWN';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum: Role — add CHAIRMAN
DO $$ BEGIN
  ALTER TYPE "Role" ADD VALUE 'CHAIRMAN';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum: Role — add COO
DO $$ BEGIN
  ALTER TYPE "Role" ADD VALUE 'COO';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum: Remove TOP_UP from CardBalanceEntryType (only if TOP_UP still exists)
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'CardBalanceEntryType' AND e.enumlabel = 'TOP_UP'
  ) THEN
    -- Migrate any remaining TOP_UP rows to LIMIT_INCREASE first
    UPDATE "CardBalanceEntry" SET type = 'LIMIT_INCREASE' WHERE type::text = 'TOP_UP';
    -- Create replacement type (drop leftover from any previous partial attempt)
    DROP TYPE IF EXISTS "CardBalanceEntryType_new";
    CREATE TYPE "CardBalanceEntryType_new" AS ENUM ('OPENING_BALANCE', 'LIMIT_INCREASE', 'BANK_REPAYMENT', 'PAYMENT');
    ALTER TABLE "CardBalanceEntry" ALTER COLUMN "type" TYPE "CardBalanceEntryType_new" USING ("type"::text::"CardBalanceEntryType_new");
    ALTER TYPE "CardBalanceEntryType" RENAME TO "CardBalanceEntryType_old";
    ALTER TYPE "CardBalanceEntryType_new" RENAME TO "CardBalanceEntryType";
    DROP TYPE "CardBalanceEntryType_old";
  END IF;
END $$;

-- AlterTable: CardBalanceEntry — cross-currency audit columns
ALTER TABLE "CardBalanceEntry" ADD COLUMN IF NOT EXISTS "exchangeRate"      DECIMAL(10,6);
ALTER TABLE "CardBalanceEntry" ADD COLUMN IF NOT EXISTS "originalAmount"    DECIMAL(10,2);
ALTER TABLE "CardBalanceEntry" ADD COLUMN IF NOT EXISTS "originalCurrency"  TEXT;

-- AlterTable: CreditCard — currency column
ALTER TABLE "CreditCard" ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'USD';

-- AlterTable: PaymentRequest — new columns
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "assignedExecId"      TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "budgetJustification" TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "budgetStatus"        TEXT;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "requestNumber"       TEXT NOT NULL DEFAULT '';

-- AlterTable: PaymentRequest — make company nullable
ALTER TABLE "PaymentRequest" ALTER COLUMN "company" DROP NOT NULL;

-- AlterTable: User — make company nullable
ALTER TABLE "User" ALTER COLUMN "company" DROP NOT NULL;

-- CreateTable: Notification
CREATE TABLE IF NOT EXISTS "Notification" (
    "id"        TEXT      NOT NULL,
    "userId"    TEXT      NOT NULL,
    "title"     TEXT      NOT NULL,
    "message"   TEXT      NOT NULL,
    "requestId" TEXT,
    "read"      BOOLEAN   NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: unique requestNumber
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentRequest_requestNumber_key" ON "PaymentRequest"("requestNumber");

-- AddForeignKey: PaymentRequest.assignedExecId → User
DO $$ BEGIN
  ALTER TABLE "PaymentRequest" ADD CONSTRAINT "PaymentRequest_assignedExecId_fkey"
    FOREIGN KEY ("assignedExecId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey: Notification.userId → User
DO $$ BEGIN
  ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
