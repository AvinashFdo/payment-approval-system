import { db } from "@/lib/db";

export interface CardMonthBalance {
  openingBalance: number;
  limitIncreases: number;
  totalLimit: number;
  bankRepayments: number;
  totalSpent: number;
  remainingBalance: number;
}

export async function getCardMonthBalance(
  cardId: string,
  month: number,
  year: number
): Promise<CardMonthBalance> {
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
      // Use the verified true value if available, otherwise fall back to the converted amount
      const effectiveAmount =
        entry.adjustedAmount != null ? Number(entry.adjustedAmount) : amount;
      totalSpent += effectiveAmount;
    }
  }

  const totalLimit = openingBalance + limitIncreases;
  const remainingBalance = totalLimit + bankRepayments - totalSpent;

  return { openingBalance, limitIncreases, totalLimit, bankRepayments, totalSpent, remainingBalance };
}
