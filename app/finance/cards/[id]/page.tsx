import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { db } from "@/lib/db";
import { getCardMonthBalance } from "@/lib/card-balance";
import { CardStatement } from "./statement-client";

const ALLOWED_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "CHAIRMAN", "CEO", "COO"] as const;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; year?: string }>;
}

export default async function CardDetailPage({ params, searchParams }: Props) {
  const session = await requireActiveUser();
  const { user } = session;

  if (!(ALLOWED_ROLES as readonly string[]).includes(user.role)) {
    redirect("/requests/my");
  }

  const { id } = await params;
  const sp = await searchParams;

  const now = new Date();
  const month = sp.month ? parseInt(sp.month, 10) : now.getMonth() + 1;
  const year = sp.year ? parseInt(sp.year, 10) : now.getFullYear();

  const card = await db.creditCard.findUnique({ where: { id } });
  if (!card) notFound();

  // Calculate balance first - this auto-creates a carry-forward OPENING_BALANCE if none exists.
  const balance = await getCardMonthBalance(id, month, year, card.currency);

  // Fetch balance entries for the selected month (after carry-forward may have been created).
  const rawEntries = await db.cardBalanceEntry.findMany({
    where: { cardId: id, month, year },
    orderBy: { createdAt: "asc" },
  });

  // Enrich PAYMENT entries with PaymentRequest data
  // note field on PAYMENT entries stores the requestId
  const paymentRequestIds = rawEntries
    .filter((e) => e.type === "PAYMENT" && e.note)
    .map((e) => e.note as string);

  const paymentRequests =
    paymentRequestIds.length > 0
      ? await db.paymentRequest.findMany({
          where: { id: { in: paymentRequestIds } },
          select: { id: true, requestNumber: true, description: true, vendor: true },
        })
      : [];

  const prMap = Object.fromEntries(paymentRequests.map((r) => [r.id, r]));

  const entries = rawEntries.map((e) => {
    const pr = e.type === "PAYMENT" && e.note ? prMap[e.note] : null;
    return {
      id: e.id,
      type: e.type as "OPENING_BALANCE" | "LIMIT_INCREASE" | "BANK_REPAYMENT" | "PAYMENT",
      amount: Number(e.amount),
      originalAmount: e.originalAmount != null ? Number(e.originalAmount) : null,
      originalCurrency: e.originalCurrency ?? null,
      exchangeRate: e.exchangeRate != null ? Number(e.exchangeRate) : null,
      adjustedAmount: e.adjustedAmount != null ? Number(e.adjustedAmount) : null,
      adjustedBy: e.adjustedBy ?? null,
      adjustedAt: e.adjustedAt ?? null,
      note: e.note,
      createdAt: e.createdAt,
      requestNumber: pr?.requestNumber ?? null,
      description: pr?.description ?? null,
      vendor: pr?.vendor ?? null,
    };
  });

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Breadcrumb */}
        <div>
          <Link href="/finance/cards" className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Credit Cards
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-gray-900">
            Card **** {card.last4} - {card.cardHolder}
          </h1>
        </div>

        <CardStatement
          card={{
            id: card.id,
            last4: card.last4,
            cardHolder: card.cardHolder,
            expiryMonth: card.expiryMonth ?? undefined,
            expiryYear: card.expiryYear ?? undefined,
            colorScheme: card.colorScheme,
            currency: card.currency,
            bankName: card.bankName ?? undefined,
            isActive: card.isActive,
          }}
          entries={entries}
          month={month}
          year={year}
          openingBalance={balance.openingBalance}
          limitIncreases={balance.limitIncreases}
          totalLimit={balance.totalLimit}
          bankRepayments={balance.bankRepayments}
          totalSpent={balance.totalSpent}
          remainingBalance={balance.remainingBalance}
          userRole={user.role}
        />
      </main>
    </AppShell>
  );
}
