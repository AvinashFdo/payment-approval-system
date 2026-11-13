import { requireActiveUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { db } from "@/lib/db";
import { getCardMonthBalance } from "@/lib/card-balance";
import { canApproveCardStatementChanges } from "@/lib/card-permissions";
import { CardManager } from "./card-manager";

const ALLOWED_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "CHAIRMAN", "CEO", "COO", "ADMIN"] as const;

export default async function CardsPage() {
  const session = await requireActiveUser();
  const { user } = session;

  if (!(ALLOWED_ROLES as readonly string[]).includes(user.role)) {
    redirect("/requests/my");
  }

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  const rawCards = await db.creditCard.findMany({
    orderBy: { createdAt: "asc" },
  });

  // Pending statement changes per card: shown on the tile to the Finance Director only (read from the
  // database, the same check the approve and reject actions use).
  const isApprover = await canApproveCardStatementChanges(user.id);
  const pendingByCard = new Map<string, { count: number; month: number; year: number }>();
  if (isApprover) {
    const pending = await db.cardEntryChange.findMany({
      where: { status: "PENDING" },
      select: { cardId: true, month: true, year: true },
      orderBy: [{ year: "asc" }, { month: "asc" }],
    });
    for (const p of pending) {
      const cur = pendingByCard.get(p.cardId);
      // Link to the oldest month that has something waiting
      if (cur) cur.count += 1; else pendingByCard.set(p.cardId, { count: 1, month: p.month, year: p.year });
    }
  }

  // Fetch balance for each card for the current month
  const cards = await Promise.all(
    rawCards.map(async (card) => {
      const balance = await getCardMonthBalance(card.id, month, year, card.currency);
      const hasOpeningBalance = await db.cardBalanceEntry.findFirst({
        where: { cardId: card.id, month, year, type: "OPENING_BALANCE" },
      });
      return {
        id: card.id,
        last4: card.last4,
        cardHolder: card.cardHolder,
        expiryMonth: card.expiryMonth,
        expiryYear: card.expiryYear,
        colorScheme: card.colorScheme,
        currency: card.currency,
        bankName: card.bankName,
        isActive: card.isActive,
        remainingBalance: balance.remainingBalance,
        totalAvailable: balance.totalLimit,
        totalSpent: balance.totalSpent,
        hasOpeningBalance: !!hasOpeningBalance,
        pendingChanges: pendingByCard.get(card.id) ?? null,
      };
    })
  );

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <CardManager cards={cards} currentMonth={month} currentYear={year} userRole={user.role} />
      </main>
    </AppShell>
  );
}
