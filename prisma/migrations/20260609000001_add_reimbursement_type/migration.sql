-- CreateEnum RequestType (idempotent)
DO $$ BEGIN
  CREATE TYPE "RequestType" AS ENUM ('PAYMENT', 'REIMBURSEMENT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Add requestType column with default PAYMENT (idempotent)
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "requestType" "RequestType" NOT NULL DEFAULT 'PAYMENT';

-- Add expenseDate column (idempotent)
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "expenseDate" TIMESTAMP(3);

-- Add reimbursementReceipt column (idempotent)
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "reimbursementReceipt" TEXT;

-- Make vendor nullable (idempotent — safe to run even if already nullable)
ALTER TABLE "PaymentRequest" ALTER COLUMN "vendor" DROP NOT NULL;
