import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { getPendingApprovals } from "@/lib/data/requests";
import { formatCurrency, formatDate, shortId, humanCompany } from "@/lib/format";

export default async function ApprovalsPage() {
  const session = await requireRole("LINE_MANAGER", "FINANCE_DIRECTOR", "CHAIRMAN", "CEO", "COO");
  const { user } = session;

  const requests = await getPendingApprovals(user.id, user.role);

  const heading =
    user.role === "LINE_MANAGER"
      ? "Pending Team Approvals"
      : user.role === "CHAIRMAN" || user.role === "CEO" || user.role === "COO"
      ? "Pending Executive Approvals"
      : "Pending Finance Director Approvals";

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">{heading}</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {requests.length} request{requests.length !== 1 ? "s" : ""} awaiting your review
          </p>
        </div>

        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Vendor</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Submitted</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center gap-2">
                      <div className="h-10 w-10 rounded-full bg-green-50 flex items-center justify-center">
                        <svg className="h-5 w-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </div>
                      <p className="text-gray-500 text-sm">All caught up - no pending approvals.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                requests.map((req) => (
                  <tr key={req.id} className="hover:bg-indigo-50/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</td>
                    <td className="px-4 py-3 max-w-[180px]">
                      <p className="font-medium text-gray-900 truncate">{req.description}</p>
                      {req.requestType === "REIMBURSEMENT" ? (
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 mt-0.5">
                          Reimbursement
                        </span>
                      ) : req.totalCycles && req.totalCycles > 1 ? (
                        <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 mt-0.5">
                          {req.billingCycle} · {req.currentCycle ?? 1}/{req.totalCycles}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-gray-600 max-w-[120px] truncate">{req.vendor}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-gray-800">{req.requester.name}</div>
                      <div className="text-gray-400">{req.requester.department ?? humanCompany(req.requester.company)}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                      {formatCurrency(Number(req.amount), req.currency)}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={req.status} /></td>
                    <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                      {formatDate(req.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/approvals/${req.id}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 transition-colors"
                      >
                        Review →
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
