-- Step 1: Add new values to the CardBalanceEntryType enum
-- (The UPDATE must be in a separate migration due to PostgreSQL's constraint
--  that new enum values must be committed before they can be used in DML)
ALTER TYPE "CardBalanceEntryType" ADD VALUE IF NOT EXISTS 'LIMIT_INCREASE';
ALTER TYPE "CardBalanceEntryType" ADD VALUE IF NOT EXISTS 'BANK_REPAYMENT';
