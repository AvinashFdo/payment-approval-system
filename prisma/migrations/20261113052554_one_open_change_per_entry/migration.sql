-- At most one open (PENDING) change per ledger entry. A partial unique index: any number of decided
-- changes (APPROVED, REJECTED, WITHDRAWN, SUPERSEDED, APPLIED_DIRECT) may exist for an entry, but only
-- one PENDING. Prisma's schema language cannot express a partial index, so it is created here in SQL
-- only (it is not declared in schema.prisma). Additive: no data is changed.
CREATE UNIQUE INDEX "CardEntryChange_one_open_per_entry" ON "CardEntryChange"("entryId") WHERE "status" = 'PENDING';
