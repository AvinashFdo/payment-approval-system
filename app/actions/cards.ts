"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { pickCardColor } from "@/lib/card-colors";
import { Prisma } from "@prisma/client";

// ADMIN has the same edit access to the existing card features as the Finance Director. It has no
// approval power over pending statement changes (see lib/card-permissions.ts).
const ALLOWED_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN"] as const;

async function requireFinanceRole() {
  const session = await getServerSession(authOptions);
  if (!session?.user) throw new Error("Not authenticated");
  if (!(ALLOWED_ROLES as readonly string[]).includes(session.user.role)) {
    throw new Error("Not authorised");
  }
  return session.user;
}

// ── Add Card ──────────────────────────────────────────────────────────────────

const addCardSchema = z.object({
  last4: z.string().regex(/^\d{4}$/, "Must be exactly 4 digits"),
  cardHolder: z.string().min(1, "Required"),
  expiryMonth: z.coerce.number().int().min(1).max(12).optional(),
  expiryYear: z.coerce.number().int().min(0).max(99).optional(),
  currency: z.enum(["USD", "LKR", "AED"]).default("USD"),
  bankName: z.string().optional(),
});

export type CardResult = { ok: true } | { ok: false; error: string };

export async function addCard(formData: FormData): Promise<CardResult> {
  try {
    await requireFinanceRole();
    const parsed = addCardSchema.safeParse({
      last4: formData.get("last4"),
      cardHolder: formData.get("cardHolder"),
      expiryMonth: formData.get("expiryMonth") || undefined,
      expiryYear: formData.get("expiryYear") || undefined,
      currency: formData.get("currency") || "USD",
      bankName: formData.get("bankName") || undefined,
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

    const existingCount = await db.creditCard.count();
    const colorScheme = JSON.stringify(pickCardColor(existingCount));

    await db.creditCard.create({
      data: {
        last4: parsed.data.last4,
        cardHolder: parsed.data.cardHolder,
        expiryMonth: parsed.data.expiryMonth ?? null,
        expiryYear: parsed.data.expiryYear ?? null,
        currency: parsed.data.currency,
        bankName: parsed.data.bankName?.trim() || null,
        colorScheme,
      },
    });

    revalidatePath("/finance/cards");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ── Toggle Card Active ─────────────────────────────────────────────────────────

export async function toggleCard(cardId: string): Promise<CardResult> {
  try {
    await requireFinanceRole();
    const card = await db.creditCard.findUnique({ where: { id: cardId } });
    if (!card) return { ok: false, error: "Card not found" };
    await db.creditCard.update({
      where: { id: cardId },
      data: { isActive: !card.isActive },
    });
    revalidatePath("/finance/cards");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ── Shared balance schema ─────────────────────────────────────────────────────

const balanceSchema = z.object({
  amount: z.string().min(1).refine((v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0, "Must be a positive number"),
  note: z.string().optional(),
});

function revalidateCard(cardId: string) {
  revalidatePath("/finance/cards");
  revalidatePath(`/finance/cards/${cardId}`);
}

// ── Set / Edit Opening Balance (upsert) ──────────────────────────────────────

export async function setOpeningBalance(
  cardId: string,
  month: number,
  year: number,
  formData: FormData
): Promise<CardResult> {
  try {
    const user = await requireFinanceRole();
    const parsed = balanceSchema.safeParse({
      amount: formData.get("amount"),
      note: formData.get("note") ?? undefined,
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

    const existing = await db.cardBalanceEntry.findFirst({
      where: { cardId, month, year, type: "OPENING_BALANCE" },
    });

    if (existing) {
      // Edit: update the existing opening balance entry
      await db.cardBalanceEntry.update({
        where: { id: existing.id },
        data: {
          amount: new Prisma.Decimal(parsed.data.amount),
          note: parsed.data.note?.trim() || null,
          // A hand-edited opening is a manual balance, no longer a system carry-forward, so the
          // carry-forward cascade must stop at it instead of overwriting it.
          isCarriedForward: false,
        },
      });
    } else {
      // Create a new opening balance entry
      await db.cardBalanceEntry.create({
        data: {
          cardId,
          type: "OPENING_BALANCE",
          amount: new Prisma.Decimal(parsed.data.amount),
          month,
          year,
          note: parsed.data.note?.trim() || null,
          createdBy: user.id,
        },
      });
    }

    revalidateCard(cardId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}


// ── Add Limit Increase ────────────────────────────────────────────────────────

export async function addLimitIncrease(
  cardId: string,
  month: number,
  year: number,
  formData: FormData
): Promise<CardResult> {
  try {
    const user = await requireFinanceRole();
    const parsed = balanceSchema.safeParse({
      amount: formData.get("amount"),
      note: formData.get("note") ?? undefined,
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

    await db.cardBalanceEntry.create({
      data: {
        cardId,
        type: "LIMIT_INCREASE",
        amount: new Prisma.Decimal(parsed.data.amount),
        month,
        year,
        note: parsed.data.note?.trim() || null,
        createdBy: user.id,
      },
    });

    revalidateCard(cardId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ── Add Bank Repayment ────────────────────────────────────────────────────────

export async function addBankRepayment(
  cardId: string,
  month: number,
  year: number,
  formData: FormData
): Promise<CardResult> {
  try {
    const user = await requireFinanceRole();
    const parsed = balanceSchema.safeParse({
      amount: formData.get("amount"),
      note: formData.get("note") ?? undefined,
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

    await db.cardBalanceEntry.create({
      data: {
        cardId,
        type: "BANK_REPAYMENT",
        amount: new Prisma.Decimal(parsed.data.amount),
        month,
        year,
        note: parsed.data.note?.trim() || null,
        createdBy: user.id,
      },
    });

    revalidateCard(cardId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ── Update Card ───────────────────────────────────────────────────────────────

const updateCardSchema = z.object({
  bankName: z.string().trim().min(1, "Bank name is required"),
  last4: z.string().regex(/^\d{4}$/, "Last 4 digits must be exactly 4 numeric characters"),
  cardHolder: z.string().trim().min(1, "Cardholder name is required"),
  expiryMonth: z.coerce.number().int().min(1).max(12).optional(),
  expiryYear: z.coerce.number().int().min(0).max(99).optional(),
  isActive: z.string().transform((v) => v === "true"),
});

export async function updateCard(cardId: string, formData: FormData): Promise<CardResult> {
  try {
    await requireFinanceRole();
    const parsed = updateCardSchema.safeParse({
      bankName: formData.get("bankName"),
      last4: formData.get("last4"),
      cardHolder: formData.get("cardHolder"),
      expiryMonth: formData.get("expiryMonth") || undefined,
      expiryYear: formData.get("expiryYear") || undefined,
      isActive: formData.get("isActive") ?? "false",
    });
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };

    await db.creditCard.update({
      where: { id: cardId },
      data: {
        bankName: parsed.data.bankName,
        last4: parsed.data.last4,
        cardHolder: parsed.data.cardHolder,
        expiryMonth: parsed.data.expiryMonth ?? null,
        expiryYear: parsed.data.expiryYear ?? null,
        isActive: parsed.data.isActive,
      },
    });

    revalidatePath("/finance/cards");
    revalidatePath(`/finance/cards/${cardId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ── Adjust Payment Entry (true value from bank statement) ─────────────────────

export async function adjustPaymentEntry(
  entryId: string,
  trueAmountStr: string,
): Promise<CardResult> {
  try {
    const user = await requireFinanceRole();

    const trueAmount = parseFloat(trueAmountStr);
    if (isNaN(trueAmount) || trueAmount <= 0) {
      return { ok: false, error: "True amount must be a positive number" };
    }

    const entry = await db.cardBalanceEntry.findUnique({
      where: { id: entryId },
      select: { cardId: true, type: true },
    });
    if (!entry) return { ok: false, error: "Entry not found" };
    if (entry.type !== "PAYMENT") return { ok: false, error: "Can only adjust PAYMENT entries" };

    await db.cardBalanceEntry.update({
      where: { id: entryId },
      data: {
        adjustedAmount: new Prisma.Decimal(trueAmount),
        adjustedBy: user.name ?? user.email ?? "Unknown",
        adjustedAt: new Date(),
        exchangeRate: null, // replaced by verified true value - no longer relevant
      },
    });

    revalidateCard(entry.cardId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" };
  }
}
