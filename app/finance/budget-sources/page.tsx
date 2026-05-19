import { requireActiveUser } from "@/lib/session";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { db } from "@/lib/db";
import { BudgetSourceManager } from "./budget-source-manager";

const ALLOWED_ROLES = ["FINANCE_DIRECTOR", "FINANCE_TEAM"] as const;

export default async function BudgetSourcesPage() {
  const session = await requireActiveUser();
  const { user } = session;

  if (!(ALLOWED_ROLES as readonly string[]).includes(user.role)) {
    redirect("/requests/my");
  }

  const sources = await db.budgetSource.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });

  return (
    <AppShell user={user}>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">Budget Sources</h1>
          <p className="text-gray-500 mt-1 text-sm">
            Manage the list of budget sources available when staff submit payment requests.
            Deactivated sources are hidden from the request form but preserved on existing requests.
          </p>
        </div>
        <BudgetSourceManager initialSources={sources} />
      </main>
    </AppShell>
  );
}
