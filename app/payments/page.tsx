import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/pagination";
import { getAssignedPayments, getCompletedPayments, getPaymentTypeCounts } from "@/lib/data/payments";
import { formatCurrency, formatDate, shortId, humanCompany, getCycleDueDate, kpiFontClass } from "@/lib/format";
import { PaymentsExportPdfButton } from "./export-pdf-button";

const PAGE_SIZE = 5;

function daysUntilDue(date: Date): number {
  const diff = new Date(date).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

interface Props {
  searchParams: Promise<{ search?: string; page?: string; completedPage?: string }>;
}

export default async function PaymentsPage({ searchParams }: Props) {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;

  const { search = "", page: pageStr = "1", completedPage: completedPageStr = "1" } = await searchParams;
  const page          = Math.max(1, parseInt(pageStr, 10) || 1);
  const completedPage = Math.max(1, parseInt(completedPageStr, 10) || 1);

  const [paymentsResult, completedResult, typeCounts] = await Promise.all([
    getAssignedPayments(user.company ?? null, search || undefined, page),
    getCompletedPayments(user.company ?? null, search || undefined, completedPage),
    getPaymentTypeCounts(user.company ?? null),
  ]);

  const { requests: payments, totalCount: paymentsTotal }   = paymentsResult;
  const { requests: completed, totalCount: completedTotal } = completedResult;

  function buildUrl(overrides: Record<string, string>) {
    const params = new URLSearchParams({
      search,
      page: String(page),
      completedPage: String(completedPage),
      ...overrides,
    });
    for (const [k, v] of Array.from(params.entries())) {
      if (!v) params.delete(k);
    }
    const qs = params.toString();
    return `/payments${qs ? `?${qs}` : ""}`;
  }

  // Base URLs for each pagination control (exclude that table's own page param)
  const assignedBaseUrl  = buildUrl({ page: "" });
  const completedBaseUrl = buildUrl({ completedPage: "" });

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* ── KPI cards ─────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-blue-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Pending Payments</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.pending))} text-gray-900`}>{typeCounts.pending}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Pending in your company&apos;s queue</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-green-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Completed</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.completed))} text-gray-900`}>{typeCounts.completed}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Completed for your company</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-indigo-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Credit Card Requests</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.creditCard))} text-gray-900`}>{typeCounts.creditCard}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Total for your company</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-amber-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Reimbursements</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.reimbursement))} text-gray-900`}>{typeCounts.reimbursement}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Total for your company</p>
          </div>
        </div>

        {/* ── Assigned Payments ─────────────────────────────────────────── */}
        <div>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Assigned Payments</h1>
              <p className="text-sm text-gray-500 mt-0.5">
                {paymentsTotal} request{paymentsTotal !== 1 ? "s" : ""} pending for your company
              </p>
            </div>
            <PaymentsExportPdfButton />
          </div>

          {/* Search / filter */}
          <form method="GET" className="mb-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                name="search"
                defaultValue={search}
                placeholder="Search by description, requester or ID..."
                className="flex h-10 w-full sm:max-w-xs rounded-md border border-input bg-white px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button type="submit" variant="outline">Search</Button>
              {search && (
                <Link href="/payments">
                  <Button type="button" variant="ghost">Clear</Button>
                </Link>
              )}
            </div>
          </form>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Due Date</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Due In</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {payments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-12 text-center text-gray-400 text-sm">
                        {search ? "No payments match your search." : "No payments pending - all caught up."}
                      </td>
                    </tr>
                  ) : (
                    payments.map((req) => {
                      const isRecurring     = (req.totalCycles ?? 0) > 1;
                      const currentCycle    = req.currentCycle ?? 1;
                      const isReimbursement = req.requestType === "REIMBURSEMENT";
                      const effectiveDueDate = isReimbursement
                        ? null
                        : isRecurring
                        ? getCycleDueDate(req.neededByDate, req.billingCycle, currentCycle)
                        : new Date(req.neededByDate);
                      const days   = effectiveDueDate ? daysUntilDue(effectiveDueDate) : null;
                      const overdue  = days !== null && days < 0;
                      const dueSoon  = days !== null && days >= 0 && days <= 3;
                      return (
                        <tr key={req.id} className={`transition-colors ${overdue ? "bg-red-50/40 hover:bg-red-50" : "hover:bg-gray-50"}`}>
                          <td className="px-4 py-3">
                            <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                            {isReimbursement && (
                              <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 mt-0.5">
                                Reimbursement
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="font-medium text-gray-900">{req.requester.name}</div>
                            <div className="text-gray-400">{humanCompany(req.requester.company)}</div>
                          </td>
                          <td className="px-4 py-3 max-w-[200px]">
                            <p className="font-medium text-gray-900 truncate">{req.description}</p>
                            {isRecurring && (
                              <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 mt-0.5">
                                {req.billingCycle} · {currentCycle}/{req.totalCycles}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                            {formatCurrency(Number(req.amount), req.currency)}
                          </td>
                          <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                            {effectiveDueDate ? formatDate(effectiveDueDate) : "-"}
                          </td>
                          <td className="px-4 py-3">
                            {days === null ? (
                              <span className="text-gray-400 text-xs">-</span>
                            ) : (
                              <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                                overdue  ? "bg-red-100 text-red-700"
                                : dueSoon ? "bg-amber-50 text-amber-700"
                                : "bg-gray-100 text-gray-600"
                              }`}>
                                {overdue ? `${Math.abs(days)}d overdue` : days === 0 ? "Today" : `${days}d`}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Link href={`/payments/${req.id}`} className="text-indigo-600 hover:text-indigo-800 text-xs font-medium">
                              Process →
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination currentPage={page} totalCount={paymentsTotal} pageSize={PAGE_SIZE} baseUrl={assignedBaseUrl} paramName="page" label="request" />
        </div>

        {/* ── Completed payments ─────────────────────────────────────────── */}
        <div>
          <div className="mb-4">
            <h2 className="text-xl font-bold text-gray-900">Completed Payments</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              {completedTotal} payment{completedTotal !== 1 ? "s" : ""} completed for your company
            </p>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Completed</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {completed.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-400">
                        {search ? "No completed payments match your search." : "No completed payments yet."}
                      </td>
                    </tr>
                  ) : (
                    completed.map((req) => (
                      <tr key={req.id} className="hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                          {req.requestType === "REIMBURSEMENT" && (
                            <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 mt-0.5">
                              Reimbursement
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium text-gray-900">{req.requester.name}</div>
                          <div className="text-gray-400">{humanCompany(req.requester.company)}</div>
                        </td>
                        <td className="px-4 py-3 max-w-[200px]">
                          <p className="font-medium text-gray-900 truncate">{req.description}</p>
                          {(req.totalCycles ?? 0) > 1 && (
                            <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 mt-0.5">
                              {req.billingCycle} · {req.currentCycle ?? 1}/{req.totalCycles}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                          {formatCurrency(Number(req.amount), req.currency)}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                          {formatDate(req.updatedAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link href={`/requests/${req.id}`} className="text-indigo-600 hover:text-indigo-800 text-xs font-medium">
                            View →
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <Pagination currentPage={completedPage} totalCount={completedTotal} pageSize={PAGE_SIZE} baseUrl={completedBaseUrl} paramName="completedPage" label="payment" />
        </div>

      </main>
    </AppShell>
  );
}
