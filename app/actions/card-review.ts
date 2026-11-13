"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireCardStatementApprover } from "@/lib/card-permissions";
import { AdjustmentError } from "@/lib/card-adjustments";
import { reviewStatementChanges, type SkippedChange } from "@/lib/card-review";

export type ReviewResultState =
  | { ok: true; decision: "approve" | "reject"; decided: number; skipped: SkippedChange[]; cascadedMonths: number }
  | { ok: false; error: string };

const inputSchema = z.object({
  cardId: z.string().min(1),
  changeIds: z.array(z.string().min(1)).min(1).max(100),
  decision: z.enum(["approve", "reject"]),
  reason: z.string().max(500).optional(),
});

// Approve or reject pending statement changes. Finance Director only: the helper reads the user from
// the database on every call, so FINANCE_TEAM (flagged or not), ADMIN, read-only roles and everyone
// else are refused here no matter what the page showed them. Atomic per batch; a change that is no
// longer PENDING is skipped with a message rather than applied.
export async function decideStatementChanges(
  cardId: string,
  changeIds: string[],
  decision: "approve" | "reject",
  reason?: string
): Promise<ReviewResultState> {
  let approver;
  try {
    approver = await requireCardStatementApprover();
  } catch {
    return { ok: false, error: "Only the Finance Director can approve or reject statement changes." };
  }

  const parsed = inputSchema.safeParse({ cardId, changeIds, decision, reason });
  if (!parsed.success) return { ok: false, error: "The selection is not valid." };

  try {
    const result = await db.$transaction(
      (tx) =>
        reviewStatementChanges(tx, {
          actor: { id: approver.user.id, name: approver.user.name },
          cardId: parsed.data.cardId,
          changeIds: parsed.data.changeIds,
          decision: parsed.data.decision,
          reason: parsed.data.reason,
        }),
      { timeout: 30000, maxWait: 10000 }
    );
    revalidatePath(`/finance/cards/${cardId}`);
    revalidatePath("/finance/cards");
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof AdjustmentError) return { ok: false, error: err.message };
    console.error("decideStatementChanges failed:", err);
    return { ok: false, error: "The decision could not be saved. Nothing was changed." };
  }
}
