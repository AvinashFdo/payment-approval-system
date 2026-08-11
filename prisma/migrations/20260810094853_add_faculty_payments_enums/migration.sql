-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RequestStatus" ADD VALUE 'SPV_AWAITING_LM_APPROVAL';
ALTER TYPE "RequestStatus" ADD VALUE 'SPV_AWAITING_HOA_APPROVAL';

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'HEAD_OF_ACADEMICS';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "VoucherSignatureRole" ADD VALUE 'LM_APPROVED_BY';
ALTER TYPE "VoucherSignatureRole" ADD VALUE 'HEAD_OF_ACADEMICS_APPROVED_BY';
