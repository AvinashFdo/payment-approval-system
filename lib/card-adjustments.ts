// Core of the credit card statement adjustment feature: applies one BATCH of changes inside a
// caller-supplied transaction. Contains no auth, no session and no `use server`: the server action
// (app/actions/card-adjustments.ts) checks permission via requireCardStatementEditor() and passes
// the resulting mode here, so this can also be driven directly by tests.
//
// Modes (from lib/card-permissions.ts):
//   "direct"  FINANCE_DIRECTOR / ADMIN: changes apply at once, one APPLIED_DIRECT CardEntryChange each,
//             then the carry-forward cascade runs.
//   "pending" flagged FINANCE_TEAM: changes are only proposals. An edit or delete leaves the ACTIVE row
//             untouched; a new adjustment is a PENDING_ADD row. PENDING_EDIT / PENDING_DELETE statuses
//             are never written (unused by design). Pending changes never cascade.
//
// Everything throws AdjustmentError on a rule violation, so the surrounding transaction rolls back
// and the batch is all-or-nothing.

import { Prisma } from "@prisma/client";
import { cascadeCarryForward, type CascadeResult } from "@/lib/card-cascade";
import { EXCHANGE_RATE_UNAVAILABLE_MESSAGE } from "@/lib/exchange-rate";
import { isSupportedCurrency } from "@/lib/constants/currencies";

type Tx = Prisma.TransactionClient;

export class AdjustmentError extends Error {}

export interface AdjustmentValues {
  date: string; // plain calendar date, YYYY-MM-DD
  description: string;
  direction: "DEBIT" | "CREDIT";
  amount: string; // positive, up to 2 decimals, in `currency`
  currency?: string; // from the shared currency list; defaults to the card's own currency
}

// Live rates the caller looked up BEFORE opening the transaction: currency code -> how many units of
// the card's currency one unit of that currency is worth (the getExchangeRate(from, cardCurrency) value).
export type RateMap = Record<string, number>;

export type AdjustmentOp =
  | ({ kind: "add" } & AdjustmentValues)
  | ({ kind: "edit"; entryId: string } & AdjustmentValues)
  | { kind: "delete"; entryId: string }
  | { kind: "withdraw"; entryId: string };

export interface Actor {
  id: string;
  name: string;
  role: string;
}

export interface Snapshot {
  entryDate: string; // YYYY-MM-DD
  description: string;
  direction: "DEBIT" | "CREDIT";
  amount: string; // 2 decimals, ALWAYS in the card's currency (the converted value when one was entered in another)
  // Present only when the amount was entered in a currency other than the card's: exactly what the
  // Finance Director is shown and what approving applies.
  originalCurrency?: string;
  originalAmount?: string; // 2 decimals
  exchangeRate?: string; // 6 decimals
}

export interface ApplyResult {
  mode: "direct" | "pending";
  applied: number; // direct changes written
  proposed: number; // pending proposals created or updated
  withdrawn: number;
  superseded: number; // open changes overridden by a direct change
  cascade: CascadeResult | null;
}

const MAX_OPS = 50;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const AMOUNT_RE = /^\d{1,8}(\.\d{1,2})?$/;

// ── Validation ─────────────────────────────────────────────────────────────────────────────────

export interface ValidValues {
  entryDate: Date; // UTC midnight of the chosen calendar day: stored in a DATE column, so no drift
  month: number;
  year: number;
  description: string;
  direction: "DEBIT" | "CREDIT";
  amount: Prisma.Decimal; // in the card's currency
  originalCurrency: string | null;
  originalAmount: Prisma.Decimal | null;
  exchangeRate: Prisma.Decimal | null;
  snapshot: Snapshot;
}

export interface ConversionContext {
  cardCurrency: string;
  rates: RateMap;
}

// The stored conversion of an existing adjustment row, used to decide whether an edit must re-convert.
export interface ExistingConversion {
  amount: Prisma.Decimal;
  originalCurrency: string | null;
  originalAmount: Prisma.Decimal | null;
  exchangeRate: Prisma.Decimal | null;
}

const MAX_LEDGER_AMOUNT = new Prisma.Decimal("99999999.99"); // Decimal(10,2)

// An edit that leaves both the currency and the typed amount as they were keeps the stored rate and
// converted value, so correcting only the description or date never moves a converted figure.
export function reusesConversion(v: AdjustmentValues, existing: ExistingConversion | null | undefined, cardCurrency: string): boolean {
  const cur = v.currency ?? cardCurrency;
  const typed = String(v.amount ?? "").trim();
  return !!existing && cur !== cardCurrency && existing.originalCurrency === cur &&
    !!existing.originalAmount && AMOUNT_RE.test(typed) && existing.originalAmount.equals(new Prisma.Decimal(typed));
}

// Currencies that need a live rate for these ops (everything in a foreign currency except an edit
// that reuses its existing conversion). The server action looks these up before the transaction.
export function neededRateCurrencies(
  ops: AdjustmentOp[],
  cardCurrency: string,
  existingById: Map<string, ExistingConversion>
): string[] {
  const out = new Set<string>();
  for (const op of ops) {
    if (op.kind !== "add" && op.kind !== "edit") continue;
    const cur = op.currency ?? cardCurrency;
    if (cur === cardCurrency) continue;
    if (op.kind === "edit" && reusesConversion(op, existingById.get(op.entryId), cardCurrency)) continue;
    out.add(cur);
  }
  return Array.from(out);
}

export function validateValues(
  v: AdjustmentValues,
  viewMonth: number,
  viewYear: number,
  ctx: ConversionContext,
  existing?: ExistingConversion | null
): ValidValues {
  const m = DATE_RE.exec(String(v.date ?? ""));
  if (!m) throw new AdjustmentError("Enter a valid date.");
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const entryDate = new Date(Date.UTC(y, mo - 1, d));
  if (entryDate.getUTCFullYear() !== y || entryDate.getUTCMonth() !== mo - 1 || entryDate.getUTCDate() !== d) {
    throw new AdjustmentError("Enter a valid date.");
  }
  // Month and year come from the date itself, and must be the statement month being viewed.
  if (mo !== viewMonth || y !== viewYear) {
    throw new AdjustmentError("The date must fall inside the statement month being viewed.");
  }

  const description = String(v.description ?? "").trim();
  if (!description) throw new AdjustmentError("A description is required.");
  if (description.length > 200) throw new AdjustmentError("The description must be 200 characters or fewer.");

  if (v.direction !== "DEBIT" && v.direction !== "CREDIT") throw new AdjustmentError("Choose Debit or Credit.");

  const currency = v.currency ?? ctx.cardCurrency;
  if (!isSupportedCurrency(currency) && currency !== ctx.cardCurrency) throw new AdjustmentError("Choose a supported currency.");

  const raw = String(v.amount ?? "").trim();
  if (!AMOUNT_RE.test(raw)) throw new AdjustmentError("Enter a positive amount with at most 2 decimal places.");
  const typed = new Prisma.Decimal(raw);
  if (typed.lte(0)) throw new AdjustmentError("The amount must be greater than zero.");

  let amount = typed;
  let originalCurrency: string | null = null;
  let originalAmount: Prisma.Decimal | null = null;
  let exchangeRate: Prisma.Decimal | null = null;

  if (currency !== ctx.cardCurrency) {
    originalCurrency = currency;
    originalAmount = typed;
    if (reusesConversion(v, existing, ctx.cardCurrency) && existing) {
      amount = existing.amount;
      exchangeRate = existing.exchangeRate;
    } else {
      const live = ctx.rates[currency];
      if (live == null || !Number.isFinite(live) || live <= 0) throw new AdjustmentError(EXCHANGE_RATE_UNAVAILABLE_MESSAGE);
      // The rate is kept to 6 decimals (as stored), and the amount is converted with that same rate, so
      // what is shown, approved and stored always reproduce each other.
      exchangeRate = new Prisma.Decimal(live).toDecimalPlaces(6);
      amount = typed.mul(exchangeRate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    }
    if (amount.lte(0)) throw new AdjustmentError("That amount is too small to convert.");
    if (amount.gt(MAX_LEDGER_AMOUNT)) throw new AdjustmentError("The converted amount is too large.");
  }

  const snapshot: Snapshot = {
    entryDate: v.date, description, direction: v.direction, amount: amount.toFixed(2),
    ...(originalCurrency && originalAmount && exchangeRate
      ? { originalCurrency, originalAmount: originalAmount.toFixed(2), exchangeRate: exchangeRate.toFixed(6) }
      : {}),
  };

  return { entryDate, month: mo, year: y, description, direction: v.direction, amount, originalCurrency, originalAmount, exchangeRate, snapshot };
}

// The ledger columns that carry a conversion, for a create or update (nulls clear an old conversion).
function conversionData(v: ValidValues) {
  return {
    originalCurrency: v.originalCurrency,
    originalAmount: v.originalAmount,
    exchangeRate: v.exchangeRate,
  };
}

function rowSnapshot(r: {
  entryDate: Date | null; description: string | null; direction: string | null; amount: Prisma.Decimal;
  originalCurrency: string | null; originalAmount: Prisma.Decimal | null; exchangeRate: Prisma.Decimal | null;
}): Snapshot {
  return {
    entryDate: r.entryDate ? r.entryDate.toISOString().slice(0, 10) : "",
    description: r.description ?? "",
    direction: (r.direction ?? "DEBIT") as "DEBIT" | "CREDIT",
    amount: r.amount.toFixed(2),
    ...(r.originalCurrency && r.originalAmount && r.exchangeRate
      ? { originalCurrency: r.originalCurrency, originalAmount: r.originalAmount.toFixed(2), exchangeRate: r.exchangeRate.toFixed(6) }
      : {}),
  };
}

const same = (a: Snapshot, b: Snapshot) =>
  a.entryDate === b.entryDate && a.description === b.description && a.direction === b.direction && a.amount === b.amount &&
  (a.originalCurrency ?? null) === (b.originalCurrency ?? null) && (a.originalAmount ?? null) === (b.originalAmount ?? null) &&
  (a.exchangeRate ?? null) === (b.exchangeRate ?? null);

// ── The batch ──────────────────────────────────────────────────────────────────────────────────

export async function applyStatementChanges(
  tx: Tx,
  args: { actor: Actor; mode: "direct" | "pending"; cardId: string; month: number; year: number; ops: AdjustmentOp[]; rates?: RateMap }
): Promise<ApplyResult> {
  const { actor, mode, cardId, month, year, ops } = args;
  const rates = args.rates ?? {};

  if (!Array.isArray(ops) || ops.length === 0) throw new AdjustmentError("There are no changes to submit.");
  if (ops.length > MAX_OPS) throw new AdjustmentError(`A batch can contain at most ${MAX_OPS} changes.`);

  const entryIds = ops.flatMap((o) => ("entryId" in o ? [o.entryId] : []));
  if (new Set(entryIds).size !== entryIds.length) {
    throw new AdjustmentError("The same entry appears more than once in this batch.");
  }

  const card = await tx.creditCard.findUnique({ where: { id: cardId }, select: { id: true, currency: true } });
  if (!card) throw new AdjustmentError("Card not found.");
  const ctx: ConversionContext = { cardCurrency: card.currency, rates };

  // Existing rows touched by this batch. Only ADJUSTMENT rows of this card and viewed month are editable here.
  const rows = entryIds.length
    ? await tx.cardBalanceEntry.findMany({ where: { id: { in: entryIds }, cardId, type: "ADJUSTMENT", month, year } })
    : [];
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const openChanges = entryIds.length
    ? await tx.cardEntryChange.findMany({ where: { entryId: { in: entryIds }, status: "PENDING" }, orderBy: { proposedAt: "asc" } })
    : [];
  const openFor = (id: string) => openChanges.filter((c) => c.entryId === id);

  const nameCache = new Map<string, string>();
  async function nameOf(userId: string): Promise<string> {
    if (!nameCache.has(userId)) {
      const u = await tx.user.findUnique({ where: { id: userId }, select: { name: true } });
      nameCache.set(userId, u?.name ?? "another user");
    }
    return nameCache.get(userId)!;
  }

  const result: ApplyResult = { mode, applied: 0, proposed: 0, withdrawn: 0, superseded: 0, cascade: null };
  const now = new Date();
  const isFD = actor.role === "FINANCE_DIRECTOR";

  const need = (id: string) => {
    const row = rowById.get(id);
    if (!row) throw new AdjustmentError("An adjustment in this batch no longer exists, or is not in this statement month.");
    if (row.status === "PENDING_EDIT" || row.status === "PENDING_DELETE") {
      throw new AdjustmentError("This entry is in an unsupported state. Contact an administrator.");
    }
    return row;
  };

  async function supersedeOpen(entryId: string) {
    const open = openFor(entryId);
    if (open.length) {
      await tx.cardEntryChange.updateMany({
        where: { id: { in: open.map((c) => c.id) } },
        data: { status: "SUPERSEDED", decidedById: actor.id, decidedAt: now },
      });
      result.superseded += open.length;
    }
  }

  async function refuseIfOthersOpen(entryId: string) {
    const other = openFor(entryId).find((c) => c.proposedById !== actor.id);
    if (other) throw new AdjustmentError(`This entry already has a pending change by ${await nameOf(other.proposedById)}. Ask them to withdraw it, or the Finance Director to decide it.`);
  }

  async function withdrawOpen(entryId: string) {
    const open = openFor(entryId)[0];
    if (!open) throw new AdjustmentError("There is no pending change to withdraw on that entry.");
    if (open.proposedById !== actor.id && !isFD) {
      throw new AdjustmentError("Only the person who proposed a change, or the Finance Director, can withdraw it.");
    }
    if (open.action === "ADD") await tx.cardBalanceEntry.delete({ where: { id: entryId } });
    await tx.cardEntryChange.update({ where: { id: open.id }, data: { status: "WITHDRAWN", decidedById: actor.id, decidedAt: now } });
    result.withdrawn += 1;
  }

  for (const op of ops) {
    if (op.kind === "withdraw") {
      need(op.entryId);
      if (mode === "pending" && openFor(op.entryId)[0]?.proposedById !== actor.id) {
        throw new AdjustmentError("Only the person who proposed a change, or the Finance Director, can withdraw it.");
      }
      await withdrawOpen(op.entryId);
      continue;
    }

    // ── add ──
    if (op.kind === "add") {
      const v = validateValues(op, month, year, ctx);
      const row = await tx.cardBalanceEntry.create({
        data: {
          cardId, type: "ADJUSTMENT", amount: v.amount, month: v.month, year: v.year, entryDate: v.entryDate,
          description: v.description, direction: v.direction, createdBy: actor.id, ...conversionData(v),
          status: mode === "direct" ? "ACTIVE" : "PENDING_ADD",
        },
      });
      await tx.cardEntryChange.create({
        data: {
          cardId, entryId: row.id, month: v.month, year: v.year, action: "ADD", beforeData: Prisma.JsonNull,
          afterData: v.snapshot as unknown as Prisma.InputJsonValue, proposedById: actor.id,
          ...(mode === "direct" ? { status: "APPLIED_DIRECT" as const, decidedById: actor.id, decidedAt: now } : { status: "PENDING" as const }),
        },
      });
      if (mode === "direct") result.applied += 1; else result.proposed += 1;
      continue;
    }

    const row = need(op.entryId);
    const before = rowSnapshot(row);

    // ── direct edit / delete ──
    if (mode === "direct") {
      if (op.kind === "edit") {
        const v = validateValues(op, month, year, ctx, row);
        await supersedeOpen(row.id);
        await tx.cardBalanceEntry.update({
          where: { id: row.id },
          data: { amount: v.amount, entryDate: v.entryDate, description: v.description, direction: v.direction, status: "ACTIVE", ...conversionData(v) },
        });
        await tx.cardEntryChange.create({
          data: {
            cardId, entryId: row.id, month, year, action: "EDIT", beforeData: before as unknown as Prisma.InputJsonValue,
            afterData: v.snapshot as unknown as Prisma.InputJsonValue, proposedById: actor.id,
            status: "APPLIED_DIRECT", decidedById: actor.id, decidedAt: now,
          },
        });
      } else {
        await supersedeOpen(row.id);
        await tx.cardBalanceEntry.delete({ where: { id: row.id } });
        await tx.cardEntryChange.create({
          data: {
            cardId, entryId: row.id, month, year, action: "DELETE", beforeData: before as unknown as Prisma.InputJsonValue,
            afterData: Prisma.JsonNull, proposedById: actor.id, status: "APPLIED_DIRECT", decidedById: actor.id, decidedAt: now,
          },
        });
      }
      result.applied += 1;
      continue;
    }

    // ── pending edit / delete (flagged Finance Team) ──
    const open = openFor(row.id);

    if (op.kind === "edit") {
      const v = validateValues(op, month, year, ctx, row);
      if (row.status === "ACTIVE") {
        await refuseIfOthersOpen(row.id);
        if (same(before, v.snapshot)) throw new AdjustmentError("Nothing was changed on that entry.");
        if (open.length) {
          const mine = open[0];
          if (mine.action !== "EDIT") throw new AdjustmentError("You already have a pending delete on this entry. Withdraw it first.");
          await tx.cardEntryChange.update({ where: { id: mine.id }, data: { afterData: v.snapshot as unknown as Prisma.InputJsonValue } });
        } else {
          await tx.cardEntryChange.create({
            data: {
              cardId, entryId: row.id, month, year, action: "EDIT", beforeData: before as unknown as Prisma.InputJsonValue,
              afterData: v.snapshot as unknown as Prisma.InputJsonValue, proposedById: actor.id, status: "PENDING",
            },
          });
        }
      } else if (row.status === "PENDING_ADD") {
        await refuseIfOthersOpen(row.id);
        const mine = open.find((c) => c.action === "ADD" && c.proposedById === actor.id);
        if (!mine) throw new AdjustmentError("Only the person who proposed a new adjustment can change it while it is pending.");
        await tx.cardBalanceEntry.update({
          where: { id: row.id },
          data: { amount: v.amount, entryDate: v.entryDate, description: v.description, direction: v.direction, ...conversionData(v) },
        });
        await tx.cardEntryChange.update({ where: { id: mine.id }, data: { afterData: v.snapshot as unknown as Prisma.InputJsonValue } });
      } else if (row.status === "REJECTED") {
        await refuseIfOthersOpen(row.id);
        // Editing a rejected row is a fresh proposal: back to PENDING_ADD with a new ADD change.
        await tx.cardBalanceEntry.update({
          where: { id: row.id },
          data: { amount: v.amount, entryDate: v.entryDate, description: v.description, direction: v.direction, status: "PENDING_ADD", ...conversionData(v) },
        });
        await tx.cardEntryChange.create({
          data: {
            cardId, entryId: row.id, month, year, action: "ADD", beforeData: Prisma.JsonNull,
            afterData: v.snapshot as unknown as Prisma.InputJsonValue, proposedById: actor.id, status: "PENDING",
          },
        });
      } else {
        throw new AdjustmentError("That entry cannot be edited.");
      }
      result.proposed += 1;
      continue;
    }

    // op.kind === "delete"
    if (row.status === "ACTIVE") {
      await refuseIfOthersOpen(row.id);
      if (open.length) {
        throw new AdjustmentError(open[0].action === "DELETE"
          ? "A delete is already pending on this entry."
          : "You already have a pending edit on this entry. Withdraw it first.");
      }
      await tx.cardEntryChange.create({
        data: {
          cardId, entryId: row.id, month, year, action: "DELETE", beforeData: before as unknown as Prisma.InputJsonValue,
          afterData: Prisma.JsonNull, proposedById: actor.id, status: "PENDING",
        },
      });
      result.proposed += 1;
    } else if (row.status === "PENDING_ADD") {
      // Deleting your own pending addition is the same as withdrawing it.
      const mine = open.find((c) => c.action === "ADD" && c.proposedById === actor.id);
      if (!mine) await refuseIfOthersOpen(row.id);
      await withdrawOpen(row.id);
    } else {
      throw new AdjustmentError("A rejected entry can only be removed by the Finance Director or an Admin.");
    }
  }

  // Direct changes alter the real ledger, so bring later months' carry-forward openings back in line.
  // Pending changes and withdrawals never reach this point with a ledger effect.
  if (mode === "direct" && result.applied > 0) {
    result.cascade = await cascadeCarryForward(tx, cardId, month, year);
  }

  return result;
}
