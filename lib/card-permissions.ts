// Permission model for editing credit card statements (manual adjustments).
//
// Every check here reads the user from the DATABASE on every call. It never trusts the session or
// JWT for role, status or the flag: the session is re-checked only about once a minute per server
// instance (lib/auth-refresh.ts) and never carries canEditCardStatements, so a revoked flag, a
// deactivated user or a changed role must take effect on the very next call. The session is used
// for one thing only, to learn WHO is calling (the user id).
//
// Used by the adjustment and review actions and the statement page:
//   - app/actions/card-adjustments.ts (submitStatementChanges): requireCardStatementEditor()
//       mode "direct"  -> apply at once (FINANCE_DIRECTOR or ADMIN), log APPLIED_DIRECT
//       mode "pending" -> record a PENDING proposal (FINANCE_TEAM with canEditCardStatements)
//   - app/actions/card-review.ts (decideStatementChanges): requireCardStatementApprover()
//       FINANCE_DIRECTOR only. ADMIN and FINANCE_TEAM are denied.
//   - app/finance/cards/[id]/page.tsx: getCardEditMode() and canApproveCardStatementChanges() decide
//       which controls are rendered (the actions re-check regardless).
// The existing card actions (top-ups, opening balance, limit increase, "edit true value") keep using
// requireFinanceRole() in app/actions/cards.ts and are not touched by these helpers.

import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { db } from "@/lib/db";

export type CardEditMode = "direct" | "pending";

async function loadUser(userId: string) {
  return db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, status: true, canEditCardStatements: true },
  });
}

// "direct" for an active FINANCE_DIRECTOR or ADMIN, "pending" for an active FINANCE_TEAM member who
// holds the flag, null for everyone else. A Finance Team member without the flag gets null: there
// is no fallback to "all Finance Team".
export async function getCardEditMode(userId: string): Promise<CardEditMode | null> {
  const user = await loadUser(userId);
  if (!user || user.status !== "ACTIVE") return null;
  if (user.role === "FINANCE_DIRECTOR" || user.role === "ADMIN") return "direct";
  if (user.role === "FINANCE_TEAM" && user.canEditCardStatements === true) return "pending";
  return null;
}

// Only an active FINANCE_DIRECTOR may approve or reject a pending change. ADMIN and FINANCE_TEAM
// (flagged or not) are denied.
export async function canApproveCardStatementChanges(userId: string): Promise<boolean> {
  const user = await loadUser(userId);
  return !!user && user.status === "ACTIVE" && user.role === "FINANCE_DIRECTOR";
}

async function sessionUserId(): Promise<string> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Not authenticated");
  return session.user.id;
}

export async function requireCardStatementEditor(): Promise<{
  mode: CardEditMode;
  user: { id: string; name: string; email: string; role: string };
}> {
  const id = await sessionUserId();
  const mode = await getCardEditMode(id);
  if (!mode) throw new Error("Not authorised to edit credit card statements");
  const user = (await loadUser(id))!;
  return { mode, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}

export async function requireCardStatementApprover(): Promise<{
  user: { id: string; name: string; email: string; role: string };
}> {
  const id = await sessionUserId();
  if (!(await canApproveCardStatementChanges(id))) {
    throw new Error("Only the Finance Director can approve or reject statement changes");
  }
  const user = (await loadUser(id))!;
  return { user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}
