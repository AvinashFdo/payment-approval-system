import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { TableActionButton } from "@/components/table-action-button";
import { getPendingApprovals } from "@/lib/data/requests";
import { formatCurrency, formatDate, shortId, humanCompany } from "@/lib/format";
import { REQUEST_TYPE_OPTIONS } from "@/lib/constants/request-types";

const SPV_STATUSES = ["SPV_AWAITING_VERIFICATION", "SPV_AWAITING_APPROVAL", "SPV_AWAITING_FD"];

interface Props {
  searchParams: Promise<{ type?: string }>;
}

export default async function ApprovalsPage({ searchParams }: Props) {
  const session = await requireRole("LINE_MANAGER", "FINANCE_DIRECTOR", "CHAIRMAN", "CEO", "COO", "FINANCE_TEAM");
  const { user } = session;
  const { type = "" } = await searchParams;

  const requests = await getPendingApprovals(user.id, user.role, user.company ?? null, type || undefined);

  const heading =
    user.role === "LINE_MANAGER"
      ? "Pending Team Approvals"
      : user.role === "FINANCE_TEAM"
      ? "Vouchers to Verify"
      : user.role === "CHAIRMAN" || user.role === "CEO" || user.role === "COO"
      ? "Pending Executive Approvals"
      : "Pending Finance Director Approvals";

  function actionFor(status: string, id: string) {
    const href = SPV_STATUSES.includes(status) ? `/requests/${id}` : `/approvals/${id}`;
    const label = status === "SPV_AWAITING_VERIFICATION" ? "Verify →" : "Review →";
    return { href, label };
  }

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{heading}</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {requests.length} request{requests.length !== 1 ? "s" : ""} awaiting your review
            </p>
          </div>
          <form method="GET">
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                name="type"
                defaultValue={type}
                className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {REQUEST_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <Button type="submit" variant="outline">Filter</Button>
              {type && (
                <Link href="/approvals">
                  <Button type="button" variant="ghost">Clear</Button>
                </Link>
              )}
            </div>
          </form>
        </div>

        {requests.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-16 text-center">
            <div className="flex flex-col items-center gap-2">
              <div className="h-10 w-10 rounded-full bg-green-50 flex items-center justify-center">
                <svg className="h-5 w-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              </div>
              <p className="text-gray-500 text-sm">
                {type ? "No requests of this type awaiting your review." : "All caught up - no pending approvals."}
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Mobile: stacked cards */}
            <div className="sm:hidden space-y-3">
              {requests.map((req) => {
                const { href, label } = actionFor(req.status, req.id);
                return (
                  <div key={req.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                      <StatusBadge status={req.status} />
                    </div>
                    <div>
                      <p className="font-medium text-gray-900">{req.description}</p>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        <RequestTypeBadge requestType={req.requestType} />
                        {req.requestType === "PAYMENT" && req.totalCycles && req.totalCycles > 1 && (
                          <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600">
                            {req.billingCycle} · {req.currentCycle ?? 1}/{req.totalCycles}
                          </span>
                        )}
                      </div>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Requester</dt>
                        <dd className="text-gray-700 truncate">{req.requester.name}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Vendor</dt>
                        <dd className="text-gray-700 truncate">{req.vendor ?? req.payeeName ?? "-"}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Amount</dt>
                        <dd className="text-gray-900 font-medium">{formatCurrency(Number(req.amount), req.currency)}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Submitted</dt>
                        <dd className="text-gray-700">{formatDate(req.createdAt)}</dd>
                      </div>
                    </dl>
                    <TableActionButton href={href} label={label} fullWidth />
                  </div>
                );
              })}
            </div>

            {/* Desktop: table */}
            <div className="hidden sm:block bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Vendor</th>
                    <th className="px-4 py-3 min-w-[180px] text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Submitted</th>
                    <th className="px-4 py-3 min-w-[110px]" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {requests.map((req) => {
                    const { href, label } = actionFor(req.status, req.id);
                    return (
                      <tr key={req.id} className="hover:bg-indigo-50/30 transition-colors">
                        <td className="px-4 py-3 font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</td>
                        <td className="px-4 py-3 max-w-[180px]">
                          <p className="font-medium text-gray-900 truncate">{req.description}</p>
                          <div className="flex flex-wrap items-center gap-1 mt-0.5">
                            <RequestTypeBadge requestType={req.requestType} className="mt-0" />
                            {req.requestType === "PAYMENT" && req.totalCycles && req.totalCycles > 1 && (
                              <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600">
                                {req.billingCycle} · {req.currentCycle ?? 1}/{req.totalCycles}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-gray-600 max-w-[120px] truncate">{req.vendor ?? req.payeeName ?? "-"}</td>
                        <td className="px-4 py-3 text-xs">
                          <div className="font-medium text-gray-800">{req.requester.name}</div>
                          <div className="text-gray-400 whitespace-nowrap">{req.requester.department ?? humanCompany(req.requester.company)}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                          {formatCurrency(Number(req.amount), req.currency)}
                        </td>
                        <td className="px-4 py-3"><StatusBadge status={req.status} /></td>
                        <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">
                          {formatDate(req.createdAt)}
                        </td>
                        <td className="px-4 py-3 text-right min-w-[110px]">
                          <TableActionButton href={href} label={label} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          </>
        )}
      </main>
    </AppShell>
  );
}
