import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/lib/db";
import { APP_SETTINGS_ID, REQUIRE_PAYMENT_RECEIPT_KEY } from "@/lib/settings";
import { LocalTimestamp } from "@/components/local-timestamp";
import { ReceiptSettingToggle } from "./receipt-setting-toggle";

export default async function AdminSettingsPage() {
  const session = await requireRole("ADMIN");
  const { user } = session;

  const [settings, changes] = await Promise.all([
    db.appSettings.findUnique({ where: { id: APP_SETTINGS_ID } }),
    db.settingChangeLog.findMany({
      where: { setting: REQUIRE_PAYMENT_RECEIPT_KEY },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const required = settings?.requirePaymentReceipt ?? true;

  const userIds = Array.from(
    new Set([...changes.map((c) => c.changedById), ...(settings?.updatedById ? [settings.updatedById] : [])]),
  );
  const people = userIds.length
    ? await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })
    : [];
  const nameOf = (id: string | null | undefined) =>
    (id && people.find((p) => p.id === id)?.name) || (id ? "Unknown user" : "-");

  const label = (v: string) => (v === "true" ? "ON" : "OFF");

  return (
    <AppShell user={user}>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
          <p className="text-sm text-gray-500 mt-0.5">System-wide settings. Changes apply immediately to everyone.</p>
        </div>

        <Card>
          <CardHeader><CardTitle>Payment completion</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <ReceiptSettingToggle initialRequired={required} />

            <div className="border-t border-gray-100 pt-4 text-xs text-gray-500">
              {settings ? (
                <p>
                  Last changed by <span className="font-medium text-gray-700">{nameOf(settings.updatedById)}</span> on{" "}
                  <LocalTimestamp date={settings.updatedAt.toISOString()} />
                </p>
              ) : (
                <p>Never changed. Using the default (receipt required).</p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Recent changes</CardTitle></CardHeader>
          <CardContent>
            {changes.length === 0 ? (
              <p className="text-sm text-gray-400">No changes yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {changes.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="text-gray-700">
                      Receipt requirement turned <span className="font-semibold">{label(c.newValue)}</span>
                      <span className="text-gray-400"> (was {label(c.oldValue)})</span>
                    </span>
                    <span className="text-xs text-gray-500">
                      {nameOf(c.changedById)} · <LocalTimestamp date={c.createdAt.toISOString()} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </main>
    </AppShell>
  );
}
