/*
  Warnings:

  - You are about to drop the column `subscriptionService` on the `PaymentRequest` table. All the data in the column will be lost.
  - Added the required column `description` to the `PaymentRequest` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "PaymentRequest" DROP COLUMN "subscriptionService",
ADD COLUMN     "description" TEXT NOT NULL;
