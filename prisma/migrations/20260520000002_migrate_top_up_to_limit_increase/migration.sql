-- Step 2: Migrate any existing TOP_UP entries to LIMIT_INCREASE
-- (Separate migration required: new enum values must be committed first)
UPDATE "CardBalanceEntry" SET "type" = 'LIMIT_INCREASE' WHERE "type" = 'TOP_UP';
