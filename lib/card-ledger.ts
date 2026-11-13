// Pure card-ledger arithmetic, shared by the server (balances, carry-forward) and the client
// (statement running balance). Deliberately imports nothing from lib/db so it is safe in a client
// bundle. All sums use Prisma.Decimal, never Number().

import { Prisma } from "@prisma/client";

type Dec = Prisma.Decimal;
type DecValue = string | number | Dec;

// Every query that feeds a balance or a carry-forward MUST spread this into its `where`, so a
// pending, rejected or otherwise non-active row can never be counted by accident.
export const ACTIVE_ENTRY_WHERE = { status: "ACTIVE" } satisfies Prisma.CardBalanceEntryWhereInput;

export interface LedgerEntryInput {
  type: string; // CardBalanceEntryType
  amount: DecValue;
  adjustedAmount?: DecValue | null; // "true value" override, PAYMENT rows only
  status?: string | null; // missing/null is treated as ACTIVE
  direction?: string | null; // DEBIT | CREDIT, ADJUSTMENT rows only
  entryDate?: Date | string | null;
  createdAt: Date | string;
}

export interface LedgerTotals {
  openingBalance: Dec;
  limitIncreases: Dec;
  totalLimit: Dec; // opening + limit increases (unchanged meaning)
  bankRepayments: Dec; // top ups
  adjustmentCredits: Dec;
  adjustmentDebits: Dec;
  adjustmentsNet: Dec; // credits minus debits
  totalSpent: Dec; // PAYMENT rows only (unchanged meaning)
  remainingBalance: Dec; // limit + topUps + adjustment credits - spent - adjustment debits
}

export interface LedgerLine<T extends LedgerEntryInput> {
  entry: T;
  counted: boolean; // false for any non-ACTIVE row
  running: Dec; // running balance after this row (unchanged for an uncounted row)
}

const ZERO = () => new Prisma.Decimal(0);

function isCounted(e: LedgerEntryInput): boolean {
  return e.status == null || e.status === "ACTIVE";
}

// Ordering key: the chosen calendar date for an adjustment, otherwise when the row was created.
function sortKey(e: LedgerEntryInput): number {
  return new Date((e.entryDate ?? e.createdAt) as Date | string).getTime();
}

export function sortLedgerEntries<T extends LedgerEntryInput>(entries: readonly T[]): T[] {
  // Array.prototype.sort is stable, so equal keys keep their input order.
  return [...entries].sort((a, b) => sortKey(a) - sortKey(b));
}

// The signed effect of one row on the balance (credit positive, debit negative), or null when the
// row does not move the balance at all.
function signedEffect(e: LedgerEntryInput): Dec | null {
  const amount = new Prisma.Decimal(e.amount);
  switch (e.type) {
    case "OPENING_BALANCE":
    case "LIMIT_INCREASE":
    case "BANK_REPAYMENT":
      return amount;
    case "PAYMENT":
      // Effective amount is the bank-statement true value when one was set.
      return (e.adjustedAmount != null ? new Prisma.Decimal(e.adjustedAmount) : amount).negated();
    case "ADJUSTMENT":
      if (e.direction === "CREDIT") return amount;
      if (e.direction === "DEBIT") return amount.negated();
      return null; // an adjustment with no direction cannot be applied
    default:
      return null;
  }
}

export function computeLedger<T extends LedgerEntryInput>(
  entries: readonly T[]
): { lines: LedgerLine<T>[]; totals: LedgerTotals } {
  let openingBalance = ZERO();
  let limitIncreases = ZERO();
  let bankRepayments = ZERO();
  let adjustmentCredits = ZERO();
  let adjustmentDebits = ZERO();
  let totalSpent = ZERO();
  let running = ZERO();
  const lines: LedgerLine<T>[] = [];

  for (const entry of sortLedgerEntries(entries)) {
    const counted = isCounted(entry);
    const effect = counted ? signedEffect(entry) : null;

    if (effect) {
      running = running.plus(effect);
      const amount = new Prisma.Decimal(entry.amount);
      if (entry.type === "OPENING_BALANCE") openingBalance = openingBalance.plus(amount);
      else if (entry.type === "LIMIT_INCREASE") limitIncreases = limitIncreases.plus(amount);
      else if (entry.type === "BANK_REPAYMENT") bankRepayments = bankRepayments.plus(amount);
      else if (entry.type === "PAYMENT") totalSpent = totalSpent.plus(effect.negated());
      else if (entry.type === "ADJUSTMENT") {
        if (entry.direction === "CREDIT") adjustmentCredits = adjustmentCredits.plus(amount);
        else adjustmentDebits = adjustmentDebits.plus(amount);
      }
    }
    lines.push({ entry, counted, running });
  }

  const totalLimit = openingBalance.plus(limitIncreases);
  const adjustmentsNet = adjustmentCredits.minus(adjustmentDebits);
  const remainingBalance = totalLimit.plus(bankRepayments).plus(adjustmentsNet).minus(totalSpent);

  return {
    lines,
    totals: {
      openingBalance, limitIncreases, totalLimit, bankRepayments,
      adjustmentCredits, adjustmentDebits, adjustmentsNet, totalSpent, remainingBalance,
    },
  };
}

// The closing balance rounded to 2 decimal places, as stored in a carry-forward opening row.
export function closingBalance(entries: readonly LedgerEntryInput[]): Dec {
  return computeLedger(entries).totals.remainingBalance.toDecimalPlaces(2);
}

// ── Projection: the balance "if all pending changes were approved" ───────────────────────────────

// An outstanding proposal against an existing ACTIVE row. Edits carry the proposed values; a delete
// carries none. Proposals live in CardEntryChange, so this is supplied by the caller.
export interface PendingLedgerChange {
  entryId: string;
  action: "EDIT" | "DELETE";
  after?: {
    amount?: DecValue;
    direction?: string | null;
    entryDate?: Date | string | null;
  } | null;
}

// Semantics (nothing writes the pending statuses yet, so this is the contract Stage 2 must meet):
//   ACTIVE rows         count, unless a PendingLedgerChange deletes them or replaces their values;
//   PENDING_ADD rows    count (they are proposed additions);
//   PENDING_EDIT, PENDING_DELETE and REJECTED rows are not counted here: an edit or delete is
//   expressed through `changes` against the original ACTIVE row, and a rejected row never counts.
export function projectBalanceIfApproved<T extends LedgerEntryInput & { id?: string }>(
  entries: readonly T[],
  changes: readonly PendingLedgerChange[] = []
): LedgerTotals {
  const byEntry = new Map(changes.map((c) => [c.entryId, c]));
  const projected: LedgerEntryInput[] = [];

  for (const e of entries) {
    if (e.status === "PENDING_ADD") {
      projected.push({ ...e, status: "ACTIVE" });
    } else if (isCounted(e)) {
      const change = e.id ? byEntry.get(e.id) : undefined;
      if (change?.action === "DELETE") continue;
      if (change?.action === "EDIT" && change.after) {
        projected.push({
          ...e,
          amount: change.after.amount ?? e.amount,
          direction: change.after.direction ?? e.direction,
          entryDate: change.after.entryDate ?? e.entryDate,
        });
      } else {
        projected.push(e);
      }
    }
  }

  return computeLedger(projected).totals;
}
