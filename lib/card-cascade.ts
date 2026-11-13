// Carry-forward cascade. When a change alters month M of a card's ledger, the NEXT month's stored
// carry-forward opening row no longer equals M's closing balance. This brings it back in line, then
// carries on month by month, and stops at the first month that has no carry-forward row or whose
// opening is a manual balance (not flagged isCarriedForward). Only ACTIVE entries count.
//
// One shared function: the direct-change path (FD / Admin adjustments) calls it, and the Stage 4
// approval path must call the same one. Pending changes never cascade.
//
// The core (`runCarryForwardCascade`) is pure apart from the two callbacks it is given, so it can be
// unit-tested with synthetic data. `cascadeCarryForward` is the database wrapper.

import type { Prisma, PrismaClient } from "@prisma/client";
import { ACTIVE_ENTRY_WHERE, closingBalance, type LedgerEntryInput } from "@/lib/card-ledger";

export interface CascadeEntry extends LedgerEntryInput {
  id: string;
  isCarriedForward?: boolean | null;
}

export interface MonthRef {
  month: number;
  year: number;
}

export interface CascadeStep {
  month: number;
  year: number;
  from: string; // stored opening before, 2 decimal places
  to: string; // opening after
}

export type CascadeStop = "no-carry-forward-row" | "manual-opening" | "limit-reached";

export interface CascadeResult {
  steps: CascadeStep[]; // months whose opening was rewritten
  stoppedAt: MonthRef; // the month the cascade stopped at (the one NOT rewritten)
  reason: CascadeStop;
}

function nextMonth({ month, year }: MonthRef): MonthRef {
  return month === 12 ? { month: 1, year: year + 1 } : { month: month + 1, year };
}

const MAX_MONTHS = 120; // safety bound, far more than any real card history

export async function runCarryForwardCascade(
  start: MonthRef,
  loadMonth: (m: MonthRef) => Promise<CascadeEntry[]>, // ACTIVE entries only
  setOpening: (entryId: string, amount: string) => Promise<void>
): Promise<CascadeResult> {
  let closing = closingBalance(await loadMonth(start));
  let current = start;
  const steps: CascadeStep[] = [];

  for (let i = 0; i < MAX_MONTHS; i++) {
    const next = nextMonth(current);
    const entries = await loadMonth(next);
    const openings = entries.filter((e) => e.type === "OPENING_BALANCE");

    if (openings.length === 0) return { steps, stoppedAt: next, reason: "no-carry-forward-row" };
    // Anything that is not exactly one flagged carry-forward opening is treated as a manual balance.
    if (openings.length !== 1 || openings[0].isCarriedForward !== true) {
      return { steps, stoppedAt: next, reason: "manual-opening" };
    }

    const opening = openings[0];
    const target = closing.toFixed(2);
    const stored = Number(opening.amount).toFixed(2);
    let patched = entries;
    if (stored !== target) {
      await setOpening(opening.id, target);
      steps.push({ month: next.month, year: next.year, from: stored, to: target });
      patched = entries.map((e) => (e.id === opening.id ? { ...e, amount: target } : e));
    }

    closing = closingBalance(patched);
    current = next;
  }
  return { steps, stoppedAt: current, reason: "limit-reached" };
}

type Client = PrismaClient | Prisma.TransactionClient;

// Database wrapper. Pass the transaction client so the cascade commits or rolls back together with
// the change that triggered it.
export async function cascadeCarryForward(
  client: Client,
  cardId: string,
  month: number,
  year: number
): Promise<CascadeResult> {
  return runCarryForwardCascade(
    { month, year },
    async (m) => {
      const rows = await client.cardBalanceEntry.findMany({
        where: { cardId, month: m.month, year: m.year, ...ACTIVE_ENTRY_WHERE },
      });
      return rows.map((r) => ({
        id: r.id,
        type: r.type,
        amount: r.amount,
        adjustedAmount: r.adjustedAmount,
        status: r.status,
        direction: r.direction,
        entryDate: r.entryDate,
        createdAt: r.createdAt,
        isCarriedForward: r.isCarriedForward,
      }));
    },
    async (entryId, amount) => {
      await client.cardBalanceEntry.update({ where: { id: entryId }, data: { amount } });
    }
  );
}
