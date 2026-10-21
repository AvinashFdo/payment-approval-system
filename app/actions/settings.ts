"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { APP_SETTINGS_ID, REQUIRE_PAYMENT_RECEIPT_KEY } from "@/lib/settings";

export type SettingsResult = { ok: true; changed: boolean } | { ok: false; error: string };

// ADMIN only. Settings changes are recorded in SettingChangeLog (and on the AppSettings row),
// never in AuditLog, so they can never appear in a request's History.
export async function setRequirePaymentReceipt(value: boolean): Promise<SettingsResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Unauthorized." };
  }
  if (typeof value !== "boolean") return { ok: false, error: "Invalid value." };

  const userId = session.user.id;

  const changed = await db.$transaction(async (tx) => {
    const current = await tx.appSettings.findUnique({
      where: { id: APP_SETTINGS_ID },
      select: { requirePaymentReceipt: true },
    });
    const oldValue = current?.requirePaymentReceipt ?? true; // no row means required

    if (oldValue === value) return false;

    await tx.appSettings.upsert({
      where: { id: APP_SETTINGS_ID },
      create: { id: APP_SETTINGS_ID, requirePaymentReceipt: value, updatedById: userId },
      update: { requirePaymentReceipt: value, updatedById: userId },
    });
    await tx.settingChangeLog.create({
      data: {
        setting: REQUIRE_PAYMENT_RECEIPT_KEY,
        oldValue: String(oldValue),
        newValue: String(value),
        changedById: userId,
      },
    });
    return true;
  });

  revalidatePath("/admin/settings");
  revalidatePath("/payments");
  return { ok: true, changed };
}
