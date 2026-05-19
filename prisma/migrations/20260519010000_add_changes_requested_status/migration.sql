-- AlterEnum
ALTER TYPE "RequestStatus" ADD VALUE 'CHANGES_REQUESTED';

-- AlterTable
ALTER TABLE "PaymentRequest" ADD COLUMN "changesRequestedByStage" "ApprovalStage";
