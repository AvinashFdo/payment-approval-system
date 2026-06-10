-- CreateEnum CycleStatus (idempotent)
DO $$ BEGIN
  CREATE TYPE "CycleStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Add recurring fields to PaymentRequest (idempotent)
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "duration"      INTEGER;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "currentCycle"  INTEGER DEFAULT 1;
ALTER TABLE "PaymentRequest" ADD COLUMN IF NOT EXISTS "totalCycles"   INTEGER;

-- CreateTable RecurringCycle (idempotent)
CREATE TABLE IF NOT EXISTS "RecurringCycle" (
    "id"           TEXT         NOT NULL,
    "requestId"    TEXT         NOT NULL,
    "cycleNumber"  INTEGER      NOT NULL,
    "status"       "CycleStatus" NOT NULL DEFAULT 'PENDING',
    "dueDate"      TIMESTAMP(3),
    "completedAt"  TIMESTAMP(3),
    "fileUrl"      TEXT,
    "fileName"     TEXT,
    "fileSize"     INTEGER,
    "uploadedById" TEXT,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RecurringCycle_pkey" PRIMARY KEY ("id")
);

-- CreateUniqueIndex (idempotent)
CREATE UNIQUE INDEX IF NOT EXISTS "RecurringCycle_requestId_cycleNumber_key"
    ON "RecurringCycle"("requestId", "cycleNumber");

-- AddForeignKey (idempotent)
DO $$ BEGIN
  ALTER TABLE "RecurringCycle"
    ADD CONSTRAINT "RecurringCycle_requestId_fkey"
    FOREIGN KEY ("requestId") REFERENCES "PaymentRequest"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
