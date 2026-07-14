import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { TableActionButton } from "@/components/table-action-button";
import { getAllRequestsAdmin } from "@/lib/data/requests";
import { formatCurrency, formatDate, shortId, humanCompany } from "@/lib/format";
import { Pagination } from "@/components/pagination";
import { ExportPdfButton } from "./export-pdf-button";
import { AllRequestsFilters } from "./all-requests-filters";

interface Props {
  searchParams: Promise<{ search?: string; page?: string; company?: string; status?: string; type?: string }>;
}

export default async function AllRequestsPage({ searchParams }: Props) {
  const session = await requireRole("ADMIN", "FINANCE_DIRECTOR", "CHAIRMAN", "CEO", "COO", "FINANCE_TEAM");
  const { user } = session;
  const { search = "", page: pageStr = "1", company = "", status = "", type = "" } = await searchParams;
  const page = Math.max(1, parseInt(pageStr, 10) || 1);

  const { requests, total, pageSize } = await getAllRequestsAdmin({ search, page, company, status, type });

  function buildUrl(overrides: Record<string, string>) {
    const params = new URLSearchParams({ search, company, status, type, page: String(page), ...overrides });
    // Remove empty params for clean URLs
    for (const [k, v] of Array.from(params.entries())) {
      if (!v) params.delete(k);
    }
    const qs = params.toString();
    return `/requests${qs ? `?${qs}` : ""}`;
  }

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">All Requests</h1>
            <p className="text-sm text-gray-500 mt-0.5">{total} request{total !== 1 ? "s" : ""} found</p>
          </div>
          {(user.role === "FINANCE_DIRECTOR" || user.role === "FINANCE_TEAM") && (
            <ExportPdfButton search={search} company={company} status={status} type={type} />
          )}
        </div>

        {/* Filters */}
        <AllRequestsFilters search={search} company={company} status={status} type={type} />

        {requests.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-12 text-center text-gray-400 text-sm">
            {search || company || status || type ? "No requests match the selected filters." : "No requests yet."}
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
                      <dt className="text-gray-400 uppercase tracking-wide">Date</dt>
                      <dd className="text-gray-700">{formatDate(req.createdAt)}</dd>
                    </div>
                  </dl>
                  <TableActionButton href={`/requests/${req.id}`} label="View →" fullWidth />
                </div>
              ))}
            </div>

            {/* Desktop: table */}
            <div className="hidden sm:block bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 min-w-[180px] text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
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
                      <td className="px-4 py-3 text-gray-600 text-xs">
                        <div className="font-medium text-gray-900">{req.requester.name}</div>
                        <div className="text-gray-400 whitespace-nowrap">{humanCompany(req.requester.company)}</div>
                      </td>
                      <td className="px-4 py-3 max-w-[170px]">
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
                      <td className="px-4 py-3 text-gray-600 max-w-[120px] truncate">{req.vendor ?? req.payeeName ?? "-"}</td>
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

        <Pagination currentPage={page} totalCount={total} pageSize={pageSize} baseUrl={buildUrl({ page: "" })} label="request" />
      </main>
    </AppShell>
  );
}
