import Link from "next/link";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { NewRequestButton } from "@/components/new-request-button";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { TableActionButton } from "@/components/table-action-button";
import { getMyRequests } from "@/lib/data/requests";
import { Pagination } from "@/components/pagination";
import { formatCurrency, formatDate, shortId } from "@/lib/format";
import { REQUEST_TYPE_OPTIONS } from "@/lib/constants/request-types";

const MY_STATUSES = [
  { value: "", label: "All Statuses" },
  { value: "SUBMITTED", label: "Submitted" },
  { value: "LM_REVIEW", label: "Awaiting LM Approval" },
  { value: "FD_REVIEW", label: "Awaiting FD Approval" },
  { value: "PENDING_PAYMENT", label: "Pending Payment" },
  { value: "COMPLETED", label: "Completed" },
  { value: "REJECTED", label: "Rejected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
];

interface Props {
  searchParams: Promise<{ search?: string; page?: string; status?: string; type?: string }>;
}

export default async function MyRequestsPage({ searchParams }: Props) {
  const session = await requireActiveUser();
  const { user } = session;
  const { search = "", page: pageStr = "1", status = "", type = "" } = await searchParams;
  const page = Math.max(1, parseInt(pageStr, 10) || 1);

  const { requests, total, pageSize } = await getMyRequests(user.id, { search, page, status: status || undefined, type: type || undefined });

  function buildBaseUrl() {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (status) p.set("status", status);
    if (type) p.set("type", type);
    const qs = p.toString();
    return `/requests/my${qs ? `?${qs}` : ""}`;
  }

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">My Requests</h1>
            <p className="text-sm text-gray-500 mt-0.5">{total} request{total !== 1 ? "s" : ""} submitted by you</p>
          </div>
          <NewRequestButton className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white h-10 px-4 py-2 transition-colors" />
        </div>

        <form method="GET" className="mb-5">
          <div className="flex flex-col sm:flex-row flex-wrap gap-2">
            <input
              name="search"
              defaultValue={search}
              placeholder="Search by description, vendor or ID…"
              className="flex h-10 w-full sm:max-w-sm rounded-md border border-input bg-white px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <select
              name="status"
              defaultValue={status}
              className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {MY_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <select
              name="type"
              defaultValue={type}
              className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {REQUEST_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <Button type="submit" variant="outline">Filter</Button>
            {(search || status || type) && (
              <Link href="/requests/my">
                <Button type="button" variant="ghost">Clear</Button>
              </Link>
            )}
          </div>
        </form>

        {requests.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-16 text-center">
            <div className="flex flex-col items-center gap-3">
              <p className="text-gray-400 text-sm">
                {search ? `No requests matching "${search}".` : "You haven't made any requests yet."}
              </p>
              {!search && (
                <NewRequestButton className="inline-flex items-center justify-center rounded-md text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white h-10 px-4 py-2 transition-colors" />
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile: stacked cards */}
            <div className="sm:hidden space-y-3">
              {requests.map((req) => (
                <div key={req.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                      <RequestTypeBadge requestType={req.requestType} />
                    </div>
                    <StatusBadge status={req.status} totalCycles={req.totalCycles} currentCycle={req.currentCycle} />
                  </div>
                  <p className="font-medium text-gray-900">{req.description}</p>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-gray-400 uppercase tracking-wide">Vendor</dt>
                      <dd className="text-gray-700 truncate">{req.vendor ?? req.payeeName ?? "-"}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-400 uppercase tracking-wide">Amount</dt>
                      <dd className="text-gray-900 font-medium">{formatCurrency(Number(req.amount), req.currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-400 uppercase tracking-wide">Date</dt>
                      <dd className="text-gray-700">{formatDate(req.createdAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-400 uppercase tracking-wide">Cycle</dt>
                      <dd className="text-gray-700">
                        {req.totalCycles && req.totalCycles > 1
                          ? `${req.billingCycle} · ${req.currentCycle ?? 1}/${req.totalCycles}`
                          : "-"}
                      </dd>
                    </div>
                  </dl>
                  <TableActionButton href={`/requests/${req.id}`} label="View →" fullWidth />
                </div>
              ))}
            </div>

            {/* Desktop: table */}
            <div className="hidden sm:block bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[540px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Cycle</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Vendor</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Date</th>
                    <th className="px-4 py-3 min-w-[110px]" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {requests.map((req) => (
                    <tr key={req.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                        <RequestTypeBadge requestType={req.requestType} />
                      </td>
                      <td className="px-4 py-3 max-w-[200px]">
                        <p className="font-medium text-gray-900 truncate">{req.description}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {req.totalCycles && req.totalCycles > 1 ? (
                          <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600">
                            {req.billingCycle} · {req.currentCycle ?? 1}/{req.totalCycles}
                          </span>
                        ) : (
                          <span className="text-gray-300">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-600 max-w-[130px] truncate">{req.vendor ?? req.payeeName ?? "-"}</td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                        {formatCurrency(Number(req.amount), req.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={req.status} totalCycles={req.totalCycles} currentCycle={req.currentCycle} />
                      </td>
                      <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">{formatDate(req.createdAt)}</td>
                      <td className="px-4 py-3 text-right min-w-[110px]">
                        <TableActionButton href={`/requests/${req.id}`} label="View →" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          </>
        )}

        <Pagination currentPage={page} totalCount={total} pageSize={pageSize} baseUrl={buildBaseUrl()} label="request" />
      </main>
    </AppShell>
  );
}
