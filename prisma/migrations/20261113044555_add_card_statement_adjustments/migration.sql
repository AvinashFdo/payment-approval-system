-- CreateEnum
CREATE TYPE "CardEntryStatus" AS ENUM ('ACTIVE', 'PENDING_ADD', 'PENDING_EDIT', 'PENDING_DELETE', 'REJECTED');

-- CreateEnum
CREATE TYPE "CardEntryDirection" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "CardEntryChangeAction" AS ENUM ('ADD', 'EDIT', 'DELETE');

-- CreateEnum
CREATE TYPE "CardEntryChangeStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'SUPERSEDED', 'APPLIED_DIRECT');

-- AlterEnum
ALTER TYPE "CardBalanceEntryType" ADD VALUE 'ADJUSTMENT';

-- AlterTable
ALTER TABLE "CardBalanceEntry" ADD COLUMN     "description" TEXT,
ADD COLUMN     "direction" "CardEntryDirection",
ADD COLUMN     "entryDate" DATE,
ADD COLUMN     "isCarriedForward" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "CardEntryStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateTable
CREATE TABLE "CardEntryChange" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "action" "CardEntryChangeAction" NOT NULL,
    "beforeData" JSONB,
    "afterData" JSONB,
    "proposedById" TEXT NOT NULL,
    "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "CardEntryChangeStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,

    CONSTRAINT "CardEntryChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CardEntryChange_cardId_year_month_idx" ON "CardEntryChange"("cardId", "year", "month");

-- CreateIndex
CREATE INDEX "CardEntryChange_entryId_idx" ON "CardEntryChange"("entryId");

-- CreateIndex
CREATE INDEX "CardBalanceEntry_cardId_year_month_status_idx" ON "CardBalanceEntry"("cardId", "year", "month", "status");
