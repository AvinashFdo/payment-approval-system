import { notFound, redirect } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { db } from "@/lib/db";
import { getCardMonthBalance } from "@/lib/card-balance";
import { ACTIVE_ENTRY_WHERE, projectBalanceIfApproved, type PendingLedgerChange } from "@/lib/card-ledger";
import { canApproveCardStatementChanges, getCardEditMode } from "@/lib/card-permissions";
import { CardStatement } from "./statement-client";

const ALLOWED_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "CHAIRMAN", "CEO", "COO", "ADMIN"] as const;

// Roles that see pending and rejected adjustment rows. Chairman, CEO and COO see confirmed (ACTIVE)
// rows only.
const PENDING_VISIBLE_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN"] as const;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string; year?: string }>;
}

interface ChangeData {
  entryDate?: string;
  description?: string;
  direction?: "DEBIT" | "CREDIT";
  amount?: string;
  originalCurrency?: string;
  originalAmount?: string;
  exchangeRate?: string;
}

const asData = (v: unknown): ChangeData | null => (v && typeof v === "object" ? (v as ChangeData) : null);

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

  const seesPending = (PENDING_VISIBLE_ROLES as readonly string[]).includes(user.role);
  // Read from the database, not the session: decides whether the "Edit statement" toggle is shown.
  const editorMode = await getCardEditMode(user.id);
  // Review controls (approve / reject): active Finance Director only, again read from the database.
  // The server actions enforce this independently of what is rendered here.
  const canReview = await canApproveCardStatementChanges(user.id);

  // Calculate balance first - this auto-creates a carry-forward OPENING_BALANCE if none exists.
  // The balance only ever counts ACTIVE entries.
  const balance = await getCardMonthBalance(id, month, year, card.currency);

  // Fetch balance entries for the selected month (after carry-forward may have been created).
  const rawEntries = await db.cardBalanceEntry.findMany({
    where: { cardId: id, month, year, ...(seesPending ? {} : ACTIVE_ENTRY_WHERE) },
    orderBy: { createdAt: "asc" },
  });

  // Every change on this statement month, oldest first: open proposals (PENDING), rejections, and the
  // latest change per entry. Only roles that may see pending work receive any of it.
  const monthChanges = seesPending
    ? await db.cardEntryChange.findMany({ where: { cardId: id, month, year }, orderBy: { proposedAt: "asc" } })
    : [];
  const openChanges = monthChanges.filter((c) => c.status === "PENDING");
  const rejections = monthChanges.filter((c) => c.status === "REJECTED").reverse(); // latest first
  const latestChange = (entryId: string) => [...monthChanges].reverse().find((c) => c.entryId === entryId);

  // The last few decided changes on this card (any month), for the "Recent decisions" list.
  const recent = seesPending
    ? await db.cardEntryChange.findMany({
        where: { cardId: id, status: { in: ["APPROVED", "REJECTED", "APPLIED_DIRECT"] } },
        orderBy: { decidedAt: "desc" },
        take: 5,
      })
    : [];

  const userIds = Array.from(new Set([
    ...openChanges.map((c) => c.proposedById),
    ...rejections.map((c) => c.decidedById).filter((x): x is string => !!x),
    ...recent.flatMap((c) => [c.proposedById, c.decidedById].filter((x): x is string => !!x)),
  ]));
  const people = userIds.length ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [];
  const nameOf = (uid: string | null) => people.find((p) => p.id === uid)?.name ?? "Unknown user";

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
    const open = openChanges.find((c) => c.entryId === e.id);
    const rejection = rejections.find((c) => c.entryId === e.id && c.action === "ADD");
    // A rejected EDIT or DELETE leaves the row ACTIVE and unchanged. The person who proposed it is
    // shown the reason on the row, for as long as that rejection is the latest word on the entry.
    const last = latestChange(e.id);
    const lastRejection =
      last && last.status === "REJECTED" && (last.action === "EDIT" || last.action === "DELETE") && last.proposedById === user.id
        ? { action: last.action as "EDIT" | "DELETE", reason: last.rejectionReason ?? null, byName: nameOf(last.decidedById) }
        : null;
    return {
      id: e.id,
      type: e.type as "OPENING_BALANCE" | "LIMIT_INCREASE" | "BANK_REPAYMENT" | "PAYMENT" | "ADJUSTMENT",
      amount: Number(e.amount),
      originalAmount: e.originalAmount != null ? Number(e.originalAmount) : null,
      originalCurrency: e.originalCurrency ?? null,
      exchangeRate: e.exchangeRate != null ? Number(e.exchangeRate) : null,
      adjustedAmount: e.adjustedAmount != null ? Number(e.adjustedAmount) : null,
      adjustedBy: e.adjustedBy ?? null,
      adjustedAt: e.adjustedAt ?? null,
      note: e.note,
      createdAt: e.createdAt,
      status: e.status,
      direction: e.direction ?? null,
      // A plain calendar date, passed as YYYY-MM-DD so no time zone can shift it.
      entryDate: e.entryDate ? e.entryDate.toISOString().slice(0, 10) : null,
      requestNumber: pr?.requestNumber ?? null,
      description: e.type === "ADJUSTMENT" ? e.description : (pr?.description ?? null),
      vendor: pr?.vendor ?? null,
      openChange: open
        ? {
            id: open.id,
            action: open.action as "ADD" | "EDIT" | "DELETE",
            proposedById: open.proposedById,
            proposedByName: nameOf(open.proposedById),
            after: (open.afterData as ChangeData | null) ?? null,
          }
        : null,
      rejectionReason: rejection?.rejectionReason ?? null,
      rejectedByName: rejection?.decidedById ? nameOf(rejection.decidedById) : null,
      lastRejection,
    };
  });

  // "If all pending changes are approved" figure. Only computed when something is actually pending.
  const projectionChanges: PendingLedgerChange[] = openChanges
    .filter((c) => c.action === "EDIT" || c.action === "DELETE")
    .map((c) => {
      const a = (c.afterData as ChangeData | null) ?? null;
      return {
        entryId: c.entryId,
        action: c.action as "EDIT" | "DELETE",
        after: a ? { amount: a.amount, direction: a.direction, entryDate: a.entryDate } : null,
      };
    });
  // Finance Director's review list: every open change on this month, with before and after values.
  const pendingChanges = canReview
    ? openChanges.map((c) => ({
        id: c.id,
        action: c.action as "ADD" | "EDIT" | "DELETE",
        entryId: c.entryId,
        proposedByName: nameOf(c.proposedById),
        proposedAt: c.proposedAt.toISOString(),
        before: asData(c.beforeData),
        after: asData(c.afterData),
      }))
    : [];

  const recentDecisions = recent.map((c) => {
    const snap = asData(c.afterData) ?? asData(c.beforeData);
    return {
      id: c.id,
      action: c.action as "ADD" | "EDIT" | "DELETE",
      status: c.status as "APPROVED" | "REJECTED" | "APPLIED_DIRECT",
      description: snap?.description ?? "an adjustment",
      direction: snap?.direction ?? null,
      amount: snap?.amount ?? null,
      originalCurrency: snap?.originalCurrency ?? null,
      originalAmount: snap?.originalAmount ?? null,
      exchangeRate: snap?.exchangeRate ?? null,
      monthLabel: `${c.month}/${c.year}`,
      proposedByName: nameOf(c.proposedById),
      decidedByName: nameOf(c.decidedById),
      decidedAt: c.decidedAt ? c.decidedAt.toISOString() : null,
      reason: c.rejectionReason ?? null,
    };
  });

  const hasPending = openChanges.length > 0;
  const projectedRemaining = hasPending
    ? projectBalanceIfApproved(rawEntries, projectionChanges).remainingBalance.toNumber()
    : null;

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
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
          adjustmentsNet={balance.adjustmentsNet}
          totalSpent={balance.totalSpent}
          remainingBalance={balance.remainingBalance}
          userRole={user.role}
          editorMode={editorMode}
          currentUserId={user.id}
          isFinanceDirector={user.role === "FINANCE_DIRECTOR"}
          pendingCount={openChanges.length}
          projectedRemaining={projectedRemaining}
          canReview={canReview}
          pendingChanges={pendingChanges}
          recentDecisions={recentDecisions}
        />
      </main>
    </AppShell>
  );
}
