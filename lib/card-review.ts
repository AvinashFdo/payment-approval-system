// Finance Director review of pending statement changes (approve / reject), applied inside a
// caller-supplied transaction. No auth here: the server action (app/actions/card-review.ts) calls
// requireCardStatementApprover() (active FINANCE_DIRECTOR only, read from the database) first.
//
// Each change is claimed with a compare-and-set (UPDATE ... WHERE status = 'PENDING'), so a change
// that was withdrawn, superseded or already decided is SKIPPED with a clear reason and is never
// applied twice, even if two reviewers act at the same moment. Skipping is not an error: the rest of
// the batch is still applied. Everything else is all-or-nothing (one transaction).
//
// The proposed amount is already in the card's currency; when it was entered in another currency the
// change also carries the original currency, original amount and the rate, and approving writes those
// onto the row exactly as shown (no new lookup, so a changed live rate cannot alter what was approved).
//
// Approvals run the shared carry-forward cascade (lib/card-cascade.ts) for every month they touch,
// in the same transaction. Rejections change no ledger amount and never cascade.

import { Prisma } from "@prisma/client";
import { cascadeCarryForward } from "@/lib/card-cascade";
import { AdjustmentError, type Snapshot } from "@/lib/card-adjustments";

type Tx = Prisma.TransactionClient;

export interface ReviewActor {
  id: string;
  name: string;
}

export interface SkippedChange {
  changeId: string;
  label: string;
  reason: string;
}

export interface ReviewResult {
  decision: "approve" | "reject";
  decided: number;
  skipped: SkippedChange[];
  cascadedMonths: number;
}

const MAX_CHANGES = 100;
const MAX_REASON = 500;

const SKIP_REASON: Record<string, string> = {
  WITHDRAWN: "was withdrawn by the person who proposed it",
  SUPERSEDED: "was superseded by a direct change to the entry",
  APPROVED: "was already approved",
  REJECTED: "was already rejected",
  APPLIED_DIRECT: "was already applied directly",
};

// The conversion columns for a proposed snapshot. A snapshot without original fields (an amount entered
// in the card's own currency) clears any earlier conversion on the row.
function conversionFrom(s: Partial<Snapshot>) {
  return s.originalCurrency && s.originalAmount && s.exchangeRate
    ? { originalCurrency: s.originalCurrency, originalAmount: new Prisma.Decimal(s.originalAmount), exchangeRate: new Prisma.Decimal(s.exchangeRate) }
    : { originalCurrency: null, originalAmount: null, exchangeRate: null };
}

function labelOf(c: { action: string; beforeData: Prisma.JsonValue; afterData: Prisma.JsonValue }): string {
  const snap = (c.afterData ?? c.beforeData) as Partial<Snapshot> | null;
  const what = snap?.description ? `"${snap.description}"` : "an adjustment";
  return `${c.action === "ADD" ? "Add" : c.action === "EDIT" ? "Edit" : "Delete"} of ${what}`;
}

export async function reviewStatementChanges(
  tx: Tx,
  args: { actor: ReviewActor; cardId: string; changeIds: string[]; decision: "approve" | "reject"; reason?: string | null }
): Promise<ReviewResult> {
  const { actor, cardId, decision } = args;
  const ids = Array.from(new Set(args.changeIds));
  if (ids.length === 0) throw new AdjustmentError("Select at least one change.");
  if (ids.length > MAX_CHANGES) throw new AdjustmentError(`At most ${MAX_CHANGES} changes can be decided at once.`);

  const reason = (args.reason ?? "").trim();
  if (reason.length > MAX_REASON) throw new AdjustmentError(`The reason must be ${MAX_REASON} characters or fewer.`);

  const changes = await tx.cardEntryChange.findMany({ where: { id: { in: ids }, cardId } });
  const byId = new Map(changes.map((c) => [c.id, c]));
  const now = new Date();
  const skipped: SkippedChange[] = [];
  const touchedMonths = new Map<string, { month: number; year: number }>();
  let decided = 0;

  for (const id of ids) {
    const change = byId.get(id);
    if (!change) {
      skipped.push({ changeId: id, label: "A change", reason: "no longer exists, or belongs to another card" });
      continue;
    }
    const label = labelOf(change);

    if (change.status !== "PENDING") {
      skipped.push({ changeId: id, label, reason: SKIP_REASON[change.status] ?? "is no longer pending" });
      continue;
    }

    const row = await tx.cardBalanceEntry.findUnique({ where: { id: change.entryId } });
    const after = change.afterData as Partial<Snapshot> | null;

    // Check the ledger row is in the state this change expects BEFORE claiming it, so an
    // inconsistent change is skipped cleanly instead of half applied.
    if (decision === "approve") {
      if (change.action === "ADD" && (!row || row.status !== "PENDING_ADD")) {
        skipped.push({ changeId: id, label, reason: "refers to an entry that is no longer a pending addition" });
        continue;
      }
      if ((change.action === "EDIT" || change.action === "DELETE") && (!row || row.status !== "ACTIVE" || row.type !== "ADJUSTMENT")) {
        skipped.push({ changeId: id, label, reason: "refers to an entry that no longer exists" });
        continue;
      }
      if ((change.action === "ADD" || change.action === "EDIT") && !(after && after.amount && after.entryDate && after.direction)) {
        skipped.push({ changeId: id, label, reason: "has no proposed values to apply" });
        continue;
      }
    } else if (change.action === "ADD" && (!row || row.status !== "PENDING_ADD")) {
      skipped.push({ changeId: id, label, reason: "refers to an entry that is no longer a pending addition" });
      continue;
    }

    // Claim: only one transaction can move a change out of PENDING.
    const claimed = await tx.cardEntryChange.updateMany({
      where: { id, status: "PENDING" },
      data: {
        status: decision === "approve" ? "APPROVED" : "REJECTED",
        decidedById: actor.id,
        decidedAt: now,
        rejectionReason: decision === "reject" ? (reason || null) : null,
      },
    });
    if (claimed.count === 0) {
      skipped.push({ changeId: id, label, reason: "was decided by someone else a moment ago" });
      continue;
    }

    if (decision === "approve") {
      if (change.action === "ADD") {
        await tx.cardBalanceEntry.update({
          where: { id: change.entryId },
          data: {
            status: "ACTIVE",
            amount: new Prisma.Decimal(after!.amount!),
            entryDate: new Date(`${after!.entryDate}T00:00:00.000Z`),
            description: after!.description ?? row!.description,
            direction: after!.direction!,
            ...conversionFrom(after!),
          },
        });
      } else if (change.action === "EDIT") {
        await tx.cardBalanceEntry.update({
          where: { id: change.entryId },
          data: {
            amount: new Prisma.Decimal(after!.amount!),
            entryDate: new Date(`${after!.entryDate}T00:00:00.000Z`),
            description: after!.description ?? row!.description,
            direction: after!.direction!,
            ...conversionFrom(after!),
          },
        });
      } else {
        await tx.cardBalanceEntry.delete({ where: { id: change.entryId } });
      }
      touchedMonths.set(`${change.year}-${change.month}`, { month: change.month, year: change.year });
    } else if (change.action === "ADD") {
      // A rejected addition stays visible, marked REJECTED, with the reason on its change.
      await tx.cardBalanceEntry.update({ where: { id: change.entryId }, data: { status: "REJECTED" } });
    }
    // A rejected EDIT or DELETE leaves the ACTIVE row exactly as it was.
    decided += 1;
  }

  // Approvals alter a month's ACTIVE entries, so bring later carry-forward openings back in line.
  let cascadedMonths = 0;
  const months = Array.from(touchedMonths.values()).sort((a, b) => a.year - b.year || a.month - b.month);
  for (const m of months) {
    const r = await cascadeCarryForward(tx, cardId, m.month, m.year);
    cascadedMonths += r.steps.length;
  }

  return { decision, decided, skipped, cascadedMonths };
}
