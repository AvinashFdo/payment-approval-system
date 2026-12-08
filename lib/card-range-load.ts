// Read-only loader for the credit card statement date-range export. Reads the card's active entries
// in ONE query and hands them to the pure range builder (lib/card-range.ts). It never writes, and it
// never calls getOrCreateCarryForwardBalance, so exporting cannot create a carry-forward row.
//
// No auth here: the caller passes the signed-in user's role, and this function refuses any role that
// may not open a card statement. The server action (app/actions/card-range.ts) supplies it.

import { db } from "./db";
import { ACTIVE_ENTRY_WHERE } from "./card-ledger";
import { canViewCardStatements, seesPendingCardChanges } from "./constants/card-roles";
import { buildStatementRange, colomboDay, validateRange, type RangeEntryInput, type StatementRange } from "./card-range";

export type StatementRangeResult =
  | { ok: true; data: StatementRange & { last4: string; cardHolder: string; currency: string; pendingCount: number } }
  | { ok: false; error: string };

interface ChangeSnap { entryDate?: string }

export async function loadStatementRange(
  role: string,
  cardId: string,
  from: string,
  to: string,
  now: Date = new Date()
): Promise<StatementRangeResult> {
  if (!canViewCardStatements(role)) return { ok: false, error: "You do not have access to card statements." };
  // Card ids are cuids: reject anything else before it reaches a query.
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cardId)) return { ok: false, error: "Card not found." };

  const problem = validateRange(from, to, colomboDay(now));
  if (problem) return { ok: false, error: problem };

  const card = await db.creditCard.findUnique({ where: { id: cardId }, select: { id: true, last4: true, cardHolder: true, currency: true } });
  if (!card) return { ok: false, error: "Card not found." };

  // One query: every active entry on the card. The date filter is applied in code because the report
  // date of a row (adjustment entryDate, otherwise the Colombo day of createdAt) is not a column.
  const rows = await db.cardBalanceEntry.findMany({ where: { cardId, ...ACTIVE_ENTRY_WHERE } });

  // Enrich PAYMENT rows exactly as the statement page does (the note holds the request id).
  const requestIds = rows.filter((e) => e.type === "PAYMENT" && e.note).map((e) => e.note as string);
  const requests = requestIds.length
    ? await db.paymentRequest.findMany({ where: { id: { in: requestIds } }, select: { id: true, requestNumber: true, description: true, vendor: true } })
    : [];
  const byId = new Map(requests.map((r) => [r.id, r]));

  const entries: RangeEntryInput[] = rows.map((e) => {
    const pr = e.type === "PAYMENT" && e.note ? byId.get(e.note) : undefined;
    return {
      id: e.id, type: e.type, amount: e.amount, adjustedAmount: e.adjustedAmount, status: e.status,
      direction: e.direction, entryDate: e.entryDate, createdAt: e.createdAt, month: e.month, year: e.year,
      note: e.note, createdBy: e.createdBy, isCarriedForward: e.isCarriedForward,
      description: e.type === "ADJUSTMENT" ? e.description : (pr?.description ?? null),
      originalAmount: e.originalAmount, originalCurrency: e.originalCurrency, exchangeRate: e.exchangeRate,
      adjustedBy: e.adjustedBy, requestNumber: pr?.requestNumber ?? null, vendor: pr?.vendor ?? null,
    };
  });

  let range: StatementRange;
  try {
    range = buildStatementRange(entries, from, to);
  } catch (err) {
    console.error("[card-range] range build failed:", err instanceof Error ? err.message : "unknown");
    return { ok: false, error: "The statement could not be produced because its balances did not reconcile. Please contact support." };
  }

  // Pending changes whose date falls inside the range. Only roles that see pending work get a count
  // (Chairman, CEO and COO see confirmed rows only, so for them it is zero).
  let pendingCount = 0;
  if (seesPendingCardChanges(role)) {
    const pending = await db.cardEntryChange.findMany({
      where: { cardId, status: "PENDING" },
      select: { month: true, year: true, beforeData: true, afterData: true },
    });
    pendingCount = pending.filter((c) => {
      const snap = (c.afterData ?? c.beforeData) as ChangeSnap | null;
      const day = snap?.entryDate ?? `${c.year}-${String(c.month).padStart(2, "0")}-01`;
      return day >= from && day <= to;
    }).length;
  }

  return { ok: true, data: { ...range, last4: card.last4, cardHolder: card.cardHolder, currency: card.currency, pendingCount } };
}
