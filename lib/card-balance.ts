import { db } from "@/lib/db";

export interface CardMonthBalance {
  openingBalance: number;
  limitIncreases: number;
  totalLimit: number;
  bankRepayments: number;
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
    where: { cardId, month, year, type: "OPENING_BALANCE" },
  });
  if (existing) return;

  // Walk back up to 12 months looking for a month that has entries.
  let m = month;
  let y = year;
  for (let i = 0; i < 12; i++) {
    ({ month: m, year: y } = shiftMonthBack(m, y));

    const prevEntries = await db.cardBalanceEntry.findMany({
      where: { cardId, month: m, year: y },
    });
    if (prevEntries.length === 0) continue;

    // Calculate that month's closing balance (all amounts already in card's base currency).
    let opening = 0;
    let limitIncreases = 0;
    let bankRepayments = 0;
    let totalSpent = 0;

    for (const e of prevEntries) {
      const amount = Number(e.amount);
      if (e.type === "OPENING_BALANCE") {
        opening += amount;
      } else if (e.type === "LIMIT_INCREASE") {
        limitIncreases += amount;
      } else if (e.type === "BANK_REPAYMENT") {
        bankRepayments += amount;
      } else if (e.type === "PAYMENT") {
        const effective = e.adjustedAmount != null ? Number(e.adjustedAmount) : amount;
        totalSpent += effective;
      }
    }

    const closingBalance = Math.round((opening + limitIncreases + bankRepayments - totalSpent) * 100) / 100;

    const MONTH_NAMES = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    const fromLabel = `${MONTH_NAMES[m - 1]} ${y}`;

    await db.cardBalanceEntry.create({
      data: {
        cardId,
        type: "OPENING_BALANCE",
        amount: closingBalance,
        month,
        year,
        note: `Carried forward from ${fromLabel}`,
        createdBy: "system",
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
    where: { cardId, month, year },
  });

  let openingBalance = 0;
  let limitIncreases = 0;
  let bankRepayments = 0;
  let totalSpent = 0;

  for (const entry of entries) {
    const amount = Number(entry.amount);
    if (entry.type === "OPENING_BALANCE") {
      openingBalance += amount;
    } else if (entry.type === "LIMIT_INCREASE") {
      limitIncreases += amount;
    } else if (entry.type === "BANK_REPAYMENT") {
      bankRepayments += amount;
    } else if (entry.type === "PAYMENT") {
      const effectiveAmount =
        entry.adjustedAmount != null ? Number(entry.adjustedAmount) : amount;
      totalSpent += effectiveAmount;
    }
  }

  const totalLimit = openingBalance + limitIncreases;
  const remainingBalance = totalLimit + bankRepayments - totalSpent;

  return { openingBalance, limitIncreases, totalLimit, bankRepayments, totalSpent, remainingBalance };
}
