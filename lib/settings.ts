import { db } from "@/lib/db";

export const APP_SETTINGS_ID = "global";
export const REQUIRE_PAYMENT_RECEIPT_KEY = "requirePaymentReceipt";

// Whether Finance Team must upload proof of payment to complete a payment. A missing row means
// the default, which is required (today's behaviour), so an unconfigured database is always safe.
// Callers deciding whether to reject a submission must read this at action time, not trust a
// value rendered into the page earlier.
export async function getRequirePaymentReceipt(): Promise<boolean> {
  const row = await db.appSettings.findUnique({
    where: { id: APP_SETTINGS_ID },
    select: { requirePaymentReceipt: true },
  });
  return row?.requirePaymentReceipt ?? true;
}
