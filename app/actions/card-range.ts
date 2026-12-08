"use server";

import { requireActiveUser } from "@/lib/session";
import { loadStatementRange, type StatementRangeResult } from "@/lib/card-range-load";

// Read-only: returns the ready-to-draw rows for a credit card statement over an exact day range.
// Same role list as the statement page (lib/constants/card-roles.ts); the loader refuses any other
// role, and nothing here writes.
export async function getStatementRange(cardId: string, from: string, to: string): Promise<StatementRangeResult> {
  const session = await requireActiveUser();
  if (typeof cardId !== "string" || typeof from !== "string" || typeof to !== "string") {
    return { ok: false, error: "Invalid request." };
  }
  return loadStatementRange(session.user.role, cardId, from, to);
}
