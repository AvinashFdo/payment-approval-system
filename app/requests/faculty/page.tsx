import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { TableActionButton } from "@/components/table-action-button";
import { getFacultyPaymentRequests } from "@/lib/data/requests";
import { Pagination } from "@/components/pagination";
import { formatCurrency, formatDate, shortId } from "@/lib/format";
import { FacultyRequestsFilters } from "./faculty-requests-filters";

interface Props {
  searchParams: Promise<{ search?: string; page?: string; status?: string }>;
}

export default async function FacultyPaymentsPage({ searchParams }: Props) {
  const session = await requireRole("HEAD_OF_ACADEMICS");
  const { user } = session;
  const { search = "", page: pageStr = "1", status = "" } = await searchParams;
  const page = Math.max(1, parseInt(pageStr, 10) || 1);

  const { requests, total, pageSize } = await getFacultyPaymentRequests({ search, page, status: status || undefined });

  function buildBaseUrl() {
    const p = new URLSearchParams();
    if (search) p.set("search", search);
    if (status) p.set("status", status);
    const qs = p.toString();
    return `/requests/faculty${qs ? `?${qs}` : ""}`;
  }

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Faculty Payments</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              {total} Faculty Payment{total !== 1 ? "s" : ""}, across every stage
            </p>
          </div>
        </div>

        <FacultyRequestsFilters search={search} status={status} />

        {requests.length === 0 ? (
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-12 text-center text-gray-400 text-sm">
            {search || status ? "No Faculty Payments match these filters." : "No Faculty Payments yet."}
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
                    <StatusBadge status={req.status} />
                  </div>
                  <div>
                    <p className="font-medium text-gray-900">{req.description}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{req.requester.name}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-gray-400 uppercase tracking-wide">Payee</dt>
                      <dd className="text-gray-700 truncate">{req.payeeName ?? req.vendor ?? "-"}</dd>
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
              <table className="w-full text-sm min-w-[600px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 min-w-[180px] text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Payee</th>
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
                      </td>
                      <td className="px-4 py-3 max-w-[170px]">
                        <p className="font-medium text-gray-900 truncate">{req.description}</p>
                      </td>
                      <td className="px-4 py-3 text-gray-600 max-w-[120px] truncate">{req.payeeName ?? req.vendor ?? "-"}</td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                        {formatCurrency(Number(req.amount), req.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={req.status} />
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

        <Pagination currentPage={page} totalCount={total} pageSize={pageSize} baseUrl={buildBaseUrl()} label="voucher" />
      </main>
    </AppShell>
  );
}
