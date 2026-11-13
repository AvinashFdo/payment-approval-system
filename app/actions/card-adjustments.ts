"use server";

import { z } from "zod";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireCardStatementEditor } from "@/lib/card-permissions";
import { AdjustmentError, applyStatementChanges, neededRateCurrencies, type AdjustmentOp, type RateMap } from "@/lib/card-adjustments";
import { getExchangeRate, EXCHANGE_RATE_UNAVAILABLE_MESSAGE } from "@/lib/exchange-rate";
import { isSupportedCurrency } from "@/lib/constants/currencies";

export type StatementChangesResult =
  | { ok: true; mode: "direct" | "pending"; applied: number; proposed: number; withdrawn: number; superseded: number }
  | { ok: false; error: string };

const valuesShape = {
  date: z.string(),
  description: z.string(),
  direction: z.enum(["DEBIT", "CREDIT"]),
  amount: z.string(),
  currency: z.string().optional(),
};

const opSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), ...valuesShape }),
  z.object({ kind: z.literal("edit"), entryId: z.string().min(1), ...valuesShape }),
  z.object({ kind: z.literal("delete"), entryId: z.string().min(1) }),
  z.object({ kind: z.literal("withdraw"), entryId: z.string().min(1) }),
]);

const inputSchema = z.object({
  cardId: z.string().min(1),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000).max(2100),
  ops: z.array(opSchema).min(1).max(50),
});

// One batch, all or nothing. Permission is re-checked here on every call (read from the database,
// never the session): "direct" for a Finance Director or Admin, "pending" for a flagged Finance Team
// member, denied for everyone else. All validation is repeated server-side, whatever the client did.
export async function submitStatementChanges(
  cardId: string,
  month: number,
  year: number,
  ops: AdjustmentOp[]
): Promise<StatementChangesResult> {
  let editor;
  try {
    editor = await requireCardStatementEditor();
  } catch {
    return { ok: false, error: "You are not allowed to edit this statement." };
  }

  const parsed = inputSchema.safeParse({ cardId, month, year, ops });
  if (!parsed.success) return { ok: false, error: "The submitted changes are not valid." };

  // Currency checks and exchange-rate lookups happen BEFORE the transaction opens, so no network call
  // runs inside it and a failed lookup blocks the whole batch with nothing written.
  const card = await db.creditCard.findUnique({ where: { id: parsed.data.cardId }, select: { currency: true } });
  if (!card) return { ok: false, error: "Card not found." };
  const typedOps = parsed.data.ops as AdjustmentOp[];
  for (const op of typedOps) {
    if ((op.kind === "add" || op.kind === "edit") && op.currency !== undefined && op.currency !== card.currency && !isSupportedCurrency(op.currency)) {
      return { ok: false, error: "Choose a supported currency." };
    }
  }
  const editIds = typedOps.flatMap((o) => (o.kind === "edit" ? [o.entryId] : []));
  const existing = editIds.length
    ? await db.cardBalanceEntry.findMany({
        where: { id: { in: editIds }, cardId: parsed.data.cardId, type: "ADJUSTMENT" },
        select: { id: true, amount: true, originalCurrency: true, originalAmount: true, exchangeRate: true },
      })
    : [];
  const rates: RateMap = {};
  for (const cur of neededRateCurrencies(typedOps, card.currency, new Map(existing.map((e) => [e.id, e])))) {
    const rate = await getExchangeRate(cur, card.currency);
    if (rate === null) return { ok: false, error: EXCHANGE_RATE_UNAVAILABLE_MESSAGE };
    rates[cur] = rate;
  }

  try {
    const result = await db.$transaction(
      (tx) =>
        applyStatementChanges(tx, {
          actor: { id: editor.user.id, name: editor.user.name, role: editor.user.role },
          mode: editor.mode,
          cardId: parsed.data.cardId,
          month: parsed.data.month,
          year: parsed.data.year,
          ops: typedOps,
          rates,
        }),
      { timeout: 20000, maxWait: 10000 }
    );

    revalidatePath(`/finance/cards/${cardId}`);
    revalidatePath("/finance/cards");
    return { ok: true, mode: result.mode, applied: result.applied, proposed: result.proposed, withdrawn: result.withdrawn, superseded: result.superseded };
  } catch (err) {
    if (err instanceof AdjustmentError) return { ok: false, error: err.message };
    // The database allows only one open (PENDING) change per entry. Two people submitting on the same
    // entry at the same moment lands here; the whole batch was rolled back.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "Someone else just submitted a change on one of these entries. Refresh the page and try again. Nothing was changed." };
    }
    console.error("submitStatementChanges failed:", err);
    return { ok: false, error: "The changes could not be saved. Nothing was changed." };
  }
}
