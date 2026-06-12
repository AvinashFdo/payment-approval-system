import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { getAssignedPayments, getCompletedPayments, getPaymentTypeCounts } from "@/lib/data/payments";
import { formatCurrency, formatDate, shortId, humanCompany, getCycleDueDate, kpiFontClass } from "@/lib/format";

function daysUntilDue(date: Date): number {
  const diff = new Date(date).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export default async function PaymentsPage() {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;

  const [payments, completed, typeCounts] = await Promise.all([
    getAssignedPayments(user.id),
    getCompletedPayments(user.id),
    getPaymentTypeCounts(user.id),
  ]);

  const { creditCard: creditCardCount, reimbursement: reimbursementCount } = typeCounts;

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">

        {/* ── KPI cards ─────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-blue-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Pending Payments</p>
            <p className={`mt-2 ${kpiFontClass(String(payments.length))} text-gray-900`}>{payments.length}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Assigned to you for processing</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-green-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Completed</p>
            <p className={`mt-2 ${kpiFontClass(String(completed.length))} text-gray-900`}>{completed.length}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Payments you have processed</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-indigo-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Credit Card Requests</p>
            <p className={`mt-2 ${kpiFontClass(String(creditCardCount))} text-gray-900`}>{creditCardCount}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Total assigned to you</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-amber-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Reimbursements</p>
            <p className={`mt-2 ${kpiFontClass(String(reimbursementCount))} text-gray-900`}>{reimbursementCount}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Total assigned to you</p>
          </div>
        </div>

        {/* ── Pending queue ─────────────────────────────────────────────── */}
        <div>
          <div className="mb-4">
            <h1 className="text-2xl font-bold text-gray-900">Assigned Payments</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {payments.length} request{payments.length !== 1 ? "s" : ""} assigned to you for processing
            </p>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[760px]">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Company</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Cycle</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Payee</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Due Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Due In</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-16 text-center">
                      <div className="flex flex-col items-center gap-2">
                        <div className="h-10 w-10 rounded-full bg-green-50 flex items-center justify-center">
                          <svg className="h-5 w-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                        <p className="text-gray-500 text-sm">No payments pending — all caught up.</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  payments.map((req) => {
                    const isRecurring = req.totalCycles != null && req.totalCycles > 1;
                    const currentCycle = req.currentCycle ?? 1;
                    // Use cycle-specific due date for recurring requests
                    const effectiveDueDate = isRecurring
                      ? getCycleDueDate(req.neededByDate, req.billingCycle, currentCycle)
                      : new Date(req.neededByDate);
                    const days = daysUntilDue(effectiveDueDate);
                    const overdue = days < 0;
                    const dueSoon = days >= 0 && days <= 3;
                    return (
                      <tr key={req.id} className={`transition-colors ${overdue ? "bg-red-50/40 hover:bg-red-50" : "hover:bg-gray-50"}`}>
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                          {req.requestType === "REIMBURSEMENT" && (
                            <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 mt-0.5">
                              Reimbursement
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-gray-800 font-medium">{req.requester.name}</td>
                        <td className="px-4 py-3 text-xs text-gray-600">{humanCompany(req.requester.company)}</td>
                        <td className="px-4 py-3 max-w-[150px] truncate text-gray-900">{req.description}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {isRecurring ? (
                            <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                              {currentCycle} of {req.totalCycles}
                            </span>
                          ) : (
                            <span className="text-gray-400 text-xs">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-600 max-w-[110px] truncate">{req.vendor}</td>
                        <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                          {formatCurrency(Number(req.amount), req.currency)}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                          {formatDate(effectiveDueDate)}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                            overdue
                              ? "bg-red-100 text-red-700"
                              : dueSoon
                              ? "bg-amber-50 text-amber-700"
                              : "bg-gray-100 text-gray-600"
                          }`}>
                            {overdue
                              ? `${Math.abs(days)}d overdue`
                              : days === 0
                              ? "Today"
                              : `${days}d`}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/payments/${req.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 transition-colors"
                          >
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
        </div>

        {/* ── Completed payments history ─────────────────────────────────── */}
        <div>
          <div className="mb-4">
            <h2 className="text-xl font-bold text-gray-900">Completed Payments</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              {completed.length} payment{completed.length !== 1 ? "s" : ""} you have processed
            </p>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Company</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Payee</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Completed</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {completed.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-gray-400">
                      No completed payments yet.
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
                      <td className="px-4 py-3 text-gray-800 font-medium">{req.requester.name}</td>
                      <td className="px-4 py-3 text-xs text-gray-600">{humanCompany(req.requester.company)}</td>
                      <td className="px-4 py-3 max-w-[140px] truncate text-gray-900">{req.description}</td>
                      <td className="px-4 py-3 text-xs text-gray-600 max-w-[110px] truncate">{req.vendor}</td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                        {formatCurrency(Number(req.amount), req.currency)}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 whitespace-nowrap">
                        {formatDate(req.updatedAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/requests/${req.id}`}
                          className="text-indigo-600 hover:text-indigo-800 text-xs font-medium"
                        >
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
        </div>

      </main>
    </AppShell>
  );
}
