-- CreateEnum
CREATE TYPE "VoucherSignatureRole" AS ENUM ('PREPARED_BY', 'VERIFIED_BY', 'APPROVED_BY', 'RECEIVED_BY');

-- CreateEnum
CREATE TYPE "SignatureType" AS ENUM ('TYPED', 'UPLOADED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RequestStatus" ADD VALUE 'SPV_AWAITING_VERIFICATION';
ALTER TYPE "RequestStatus" ADD VALUE 'SPV_AWAITING_APPROVAL';
ALTER TYPE "RequestStatus" ADD VALUE 'SPV_AWAITING_FD';

-- AlterEnum
ALTER TYPE "RequestType" ADD VALUE 'SUPPLIER_PAYMENT';

-- AlterTable
ALTER TABLE "PaymentRequest" ADD COLUMN     "accountingDept" TEXT,
ADD COLUMN     "amountInWords" TEXT,
ADD COLUMN     "bankAccountName" TEXT,
ADD COLUMN     "bankAccountNumber" TEXT,
ADD COLUMN     "bankReferenceNumber" TEXT,
ADD COLUMN     "costCentre" TEXT,
ADD COLUMN     "glAccount" TEXT,
ADD COLUMN     "invoiceDate" TIMESTAMP(3),
ADD COLUMN     "invoiceNo" TEXT,
ADD COLUMN     "payeeAddress" TEXT,
ADD COLUMN     "payeeBankName" TEXT,
ADD COLUMN     "payeeName" TEXT,
ADD COLUMN     "paymentReference" TEXT,
ADD COLUMN     "paymentTypeMethod" TEXT,
ADD COLUMN     "postingDate" TIMESTAMP(3),
ADD COLUMN     "processedByName" TEXT,
ADD COLUMN     "projectCode" TEXT,
ADD COLUMN     "vendorCode" TEXT,
ADD COLUMN     "voucherPdfUrl" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "lastTypedSignature" TEXT,
ADD COLUMN     "lastUploadedSignature" TEXT;

-- CreateTable
CREATE TABLE "VoucherSignature" (
    "id" TEXT NOT NULL,
    "paymentRequestId" TEXT NOT NULL,
    "role" "VoucherSignatureRole" NOT NULL,
    "signedById" TEXT NOT NULL,
    "signatureType" "SignatureType" NOT NULL,
    "signatureValue" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoucherSignature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VoucherSignature_paymentRequestId_role_key" ON "VoucherSignature"("paymentRequestId", "role");

-- AddForeignKey
ALTER TABLE "VoucherSignature" ADD CONSTRAINT "VoucherSignature_paymentRequestId_fkey" FOREIGN KEY ("paymentRequestId") REFERENCES "PaymentRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoucherSignature" ADD CONSTRAINT "VoucherSignature_signedById_fkey" FOREIGN KEY ("signedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
