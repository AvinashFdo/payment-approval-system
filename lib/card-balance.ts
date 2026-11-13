import { db } from "@/lib/db";
import { ACTIVE_ENTRY_WHERE, closingBalance, computeLedger } from "@/lib/card-ledger";

export interface CardMonthBalance {
  openingBalance: number;
  limitIncreases: number;
  totalLimit: number;
  bankRepayments: number;
  adjustmentsNet: number; // ADJUSTMENT credits minus debits
  totalSpent: number;
  remainingBalance: number;
}

function shiftMonthBack(month: number, year: number): { month: number; year: number } {
  if (month === 1) return { month: 12, year: year - 1 };
  return { month: month - 1, year };
}

async function getOrCreateCarryForwardBalance(
  cardId: string,
  cardCurrency: string,
  month: number,
  year: number
): Promise<void> {
  // If an OPENING_BALANCE already exists for this month, nothing to do.
  const existing = await db.cardBalanceEntry.findFirst({
    where: { cardId, month, year, type: "OPENING_BALANCE", ...ACTIVE_ENTRY_WHERE },
  });
  if (existing) return;

  // Walk back up to 12 months looking for a month that has entries.
  let m = month;
  let y = year;
  for (let i = 0; i < 12; i++) {
    ({ month: m, year: y } = shiftMonthBack(m, y));

    const prevEntries = await db.cardBalanceEntry.findMany({
      where: { cardId, month: m, year: y, ...ACTIVE_ENTRY_WHERE },
    });
    if (prevEntries.length === 0) continue;

    // That month's closing balance (all amounts already in the card's base currency), from the
    // one shared ledger function.
    const closing = closingBalance(prevEntries);

    const MONTH_NAMES = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    const fromLabel = `${MONTH_NAMES[m - 1]} ${y}`;

    await db.cardBalanceEntry.create({
      data: {
        cardId,
        type: "OPENING_BALANCE",
        amount: closing,
        month,
        year,
        note: `Carried forward from ${fromLabel}`,
        createdBy: "system",
        isCarriedForward: true,
      },
    });
    return;
  }
  // No previous data found - leave month at 0 opening balance.
}

export async function getCardMonthBalance(
  cardId: string,
  month: number,
  year: number,
  cardCurrency?: string
): Promise<CardMonthBalance> {
  // Auto-carry-forward opening balance from previous month if none set.
  if (cardCurrency) {
    await getOrCreateCarryForwardBalance(cardId, cardCurrency, month, year);
  }

  const entries = await db.cardBalanceEntry.findMany({
    where: { cardId, month, year, ...ACTIVE_ENTRY_WHERE },
  });

  const { totals } = computeLedger(entries);

  return {
    openingBalance: totals.openingBalance.toNumber(),
    limitIncreases: totals.limitIncreases.toNumber(),
    totalLimit: totals.totalLimit.toNumber(),
    bankRepayments: totals.bankRepayments.toNumber(),
    adjustmentsNet: totals.adjustmentsNet.toNumber(),
    totalSpent: totals.totalSpent.toNumber(),
    remainingBalance: totals.remainingBalance.toNumber(),
  };
}
