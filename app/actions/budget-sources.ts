"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const ALLOWED_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM"] as const;

async function requireFinanceRole() {
  const session = await getServerSession(authOptions);
  if (!session?.user) return null;
  if (!(ALLOWED_ROLES as readonly string[]).includes(session.user.role)) return null;
  return session;
}

// ── Create ─────────────────────────────────────────────────────────────────────

const createSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
  description: z.string().max(500).optional(),
});

export type BudgetSourceResult = { ok: true } | { ok: false; error: string };

export async function createBudgetSource(formData: FormData): Promise<BudgetSourceResult> {
  const session = await requireFinanceRole();
  if (!session) return { ok: false, error: "Unauthorised." };

  const parsed = createSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") || undefined,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  // Prevent duplicate names (case-insensitive)
  const existing = await db.budgetSource.findFirst({
    where: { name: { equals: parsed.data.name, mode: "insensitive" } },
  });
  if (existing) return { ok: false, error: "A budget source with that name already exists." };

  await db.budgetSource.create({
    data: {
      name: parsed.data.name,
      description: parsed.data.description ?? null,
    },
  });

  revalidatePath("/finance/budget-sources");
  return { ok: true };
}

// ── Toggle active / inactive ───────────────────────────────────────────────────

export async function toggleBudgetSource(id: string): Promise<BudgetSourceResult> {
  const session = await requireFinanceRole();
  if (!session) return { ok: false, error: "Unauthorised." };

  const source = await db.budgetSource.findUnique({ where: { id } });
  if (!source) return { ok: false, error: "Budget source not found." };

  await db.budgetSource.update({
    where: { id },
    data: { isActive: !source.isActive },
  });

  revalidatePath("/finance/budget-sources");
  return { ok: true };
}
