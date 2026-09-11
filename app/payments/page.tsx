import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Pagination } from "@/components/pagination";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { TableActionButton } from "@/components/table-action-button";
import { getAssignedPayments, getCompletedPayments, getPaymentTypeCounts } from "@/lib/data/payments";
import { formatCurrency, formatDate, shortId, humanCompany, getCycleDueDate, kpiFontClass } from "@/lib/format";
import { PaymentsExportPdfButton } from "./export-pdf-button";
import { PaymentsFilters } from "./payments-filters";

const PAGE_SIZE = 5;

function daysUntilDue(date: Date): number {
  const diff = new Date(date).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

interface Props {
  searchParams: Promise<{
    search?: string; page?: string; type?: string;
    // From/To submission-date range - Assigned Payments only, unprefixed to match its
    // existing bare-param convention. Never applies to Completed Payments, so there's no
    // completedFrom/completedTo equivalent.
    from?: string; to?: string;
    // Completed Payments' own independent search/type/page params - deliberately separate
    // from Assigned Payments' search/page/type above, so the two sections' filters never
    // interfere with each other (see PaymentsFilters' searchParam/typeParam/pageParam props).
    completedSearch?: string; completedPage?: string; completedType?: string;
  }>;
}

export default async function PaymentsPage({ searchParams }: Props) {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;

  const {
    search = "", page: pageStr = "1", type = "", from = "", to = "",
    completedSearch = "", completedPage: completedPageStr = "1", completedType = "",
  } = await searchParams;
  const page          = Math.max(1, parseInt(pageStr, 10) || 1);
  const completedPage = Math.max(1, parseInt(completedPageStr, 10) || 1);

  const [paymentsResult, completedResult, typeCounts] = await Promise.all([
    getAssignedPayments(user.company ?? null, search || undefined, page, type || undefined, from || undefined, to || undefined),
    getCompletedPayments(user.company ?? null, completedSearch || undefined, completedPage, completedType || undefined),
    getPaymentTypeCounts(user.company ?? null),
  ]);

  const { requests: payments, totalCount: paymentsTotal }   = paymentsResult;
  const { requests: completed, totalCount: completedTotal } = completedResult;

  function buildUrl(overrides: Record<string, string>) {
    const params = new URLSearchParams({
      search,
      type,
      page: String(page),
      from,
      to,
      completedSearch,
      completedType,
      completedPage: String(completedPage),
      ...overrides,
    });
    for (const [k, v] of Array.from(params.entries())) {
      if (!v) params.delete(k);
    }
    const qs = params.toString();
    return `/payments${qs ? `?${qs}` : ""}`;
  }

  // Base URLs for each pagination control (exclude that table's own page param) - each
  // preserves the OTHER section's filter/page state untouched, via buildUrl above.
  const assignedBaseUrl  = buildUrl({ page: "" });
  const completedBaseUrl = buildUrl({ completedPage: "" });

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* ── KPI cards ─────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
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
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Credit Card Payment Requests</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.creditCard))} text-gray-900`}>{typeCounts.creditCard}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Total for your company</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-amber-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Reimbursements</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.reimbursement))} text-gray-900`}>{typeCounts.reimbursement}</p>
            <p className="mt-0.5 text-xs text-gray-400 truncate">Total for your company</p>
          </div>
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 border-t-teal-500">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Supplier Payments</p>
            <p className={`mt-2 ${kpiFontClass(String(typeCounts.supplierPayment))} text-gray-900`}>{typeCounts.supplierPayment}</p>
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
          <PaymentsFilters search={search} type={type} from={from} to={to} showDateRange />

          {payments.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-12 text-center text-gray-400 text-sm">
              {search ? "No payments match your search." : "No payments pending - all caught up."}
            </div>
          ) : (
            <>
              {/* Mobile: stacked cards */}
              <div className="sm:hidden space-y-3">
                {payments.map((req) => {
                  const isRecurring     = (req.totalCycles ?? 0) > 1;
                  const currentCycle    = req.currentCycle ?? 1;
                  const isReimbursement = req.requestType === "REIMBURSEMENT";
                  const isSpv           = req.requestType === "SUPPLIER_PAYMENT";
                  const effectiveDueDate = isReimbursement
                    ? null
                    : isSpv
                    ? new Date(req.neededByDate)
                    : isRecurring
                    ? getCycleDueDate(req.neededByDate, req.billingCycle, currentCycle)
                    : new Date(req.neededByDate);
                  const days    = effectiveDueDate && !isSpv ? daysUntilDue(effectiveDueDate) : null;
                  const overdue = days !== null && days < 0;
                  const dueSoon = days !== null && days >= 0 && days <= 3;
                  return (
                    <div key={req.id} className={`rounded-xl border p-4 shadow-sm space-y-3 ${overdue ? "border-red-200 bg-red-50/40" : "border-gray-200 bg-white"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                          <RequestTypeBadge requestType={req.requestType} />
                        </div>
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
                      </div>
                      <div>
                        <p className="font-medium text-gray-900">{req.description}</p>
                        {isRecurring && (
                          <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 mt-0.5">
                            {req.billingCycle} · {currentCycle}/{req.totalCycles}
                          </span>
                        )}
                      </div>
                      <dl className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <dt className="text-gray-400 uppercase tracking-wide">Requester</dt>
                          <dd className="text-gray-700 truncate">{req.requester.name}</dd>
                        </div>
                        <div>
                          <dt className="text-gray-400 uppercase tracking-wide">Amount</dt>
                          <dd className="text-gray-900 font-medium">{formatCurrency(Number(req.amount), req.currency)}</dd>
                        </div>
                        <div>
                          <dt className="text-gray-400 uppercase tracking-wide">Due Date</dt>
                          <dd className="text-gray-700">{effectiveDueDate ? formatDate(effectiveDueDate) : "-"}</dd>
                        </div>
                      </dl>
                      <TableActionButton href={isSpv ? `/vouchers/${req.id}/process` : `/payments/${req.id}`} label="Process →" fullWidth />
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
                        <th className="px-4 py-3 min-w-[180px] text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                        <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Due Date</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Due In</th>
                        <th className="px-4 py-3 min-w-[110px]" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {payments.map((req) => {
                        const isRecurring     = (req.totalCycles ?? 0) > 1;
                        const currentCycle    = req.currentCycle ?? 1;
                        const isReimbursement = req.requestType === "REIMBURSEMENT";
                        const isSpv           = req.requestType === "SUPPLIER_PAYMENT";
                        const effectiveDueDate = isReimbursement
                          ? null
                          : isSpv
                          ? new Date(req.neededByDate) // voucher date - shown but never counted down
                          : isRecurring
                          ? getCycleDueDate(req.neededByDate, req.billingCycle, currentCycle)
                          : new Date(req.neededByDate);
                        // SPVs have no needed-by date, so never show a due/overdue countdown
                        const days   = effectiveDueDate && !isSpv ? daysUntilDue(effectiveDueDate) : null;
                        const overdue  = days !== null && days < 0;
                        const dueSoon  = days !== null && days >= 0 && days <= 3;
                        return (
                          <tr key={req.id} className={`transition-colors ${overdue ? "bg-red-50/40 hover:bg-red-50" : "hover:bg-gray-50"}`}>
                            <td className="px-4 py-3">
                              <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                              <RequestTypeBadge requestType={req.requestType} />
                            </td>
                            <td className="px-4 py-3 text-xs">
                              <div className="font-medium text-gray-900">{req.requester.name}</div>
                              <div className="text-gray-400 whitespace-nowrap">{humanCompany(req.requester.company)}</div>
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
                            <td className="px-4 py-3 text-right min-w-[110px]">
                              <TableActionButton href={isSpv ? `/vouchers/${req.id}/process` : `/payments/${req.id}`} label="Process →" />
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

          {/* Search / filter - independent of Assigned Payments' filter above (separate params) */}
          <PaymentsFilters
            search={completedSearch}
            type={completedType}
            searchParam="completedSearch"
            typeParam="completedType"
            pageParam="completedPage"
          />

          {completed.length === 0 ? (
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm px-4 py-10 text-center text-sm text-gray-400">
              {completedSearch ? "No completed payments match your search." : "No completed payments yet."}
            </div>
          ) : (
            <>
              {/* Mobile: stacked cards */}
              <div className="sm:hidden space-y-3">
                {completed.map((req) => (
                  <div key={req.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm space-y-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                      <RequestTypeBadge requestType={req.requestType} />
                    </div>
                    <div>
                      <p className="font-medium text-gray-900">{req.description}</p>
                      {(req.totalCycles ?? 0) > 1 && (
                        <span className="inline-flex items-center rounded-full bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600 mt-0.5">
                          {req.billingCycle} · {req.currentCycle ?? 1}/{req.totalCycles}
                        </span>
                      )}
                    </div>
                    <dl className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Requester</dt>
                        <dd className="text-gray-700 truncate">{req.requester.name}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Amount</dt>
                        <dd className="text-gray-900 font-medium">{formatCurrency(Number(req.amount), req.currency)}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Completed</dt>
                        <dd className="text-gray-700">{formatDate(req.updatedAt)}</dd>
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
                        <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                        <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Completed</th>
                        <th className="px-4 py-3 min-w-[110px]" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {completed.map((req) => (
                        <tr key={req.id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-4 py-3">
                            <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                            <RequestTypeBadge requestType={req.requestType} />
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="font-medium text-gray-900">{req.requester.name}</div>
                            <div className="text-gray-400 whitespace-nowrap">{humanCompany(req.requester.company)}</div>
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
          <Pagination currentPage={completedPage} totalCount={completedTotal} pageSize={PAGE_SIZE} baseUrl={completedBaseUrl} paramName="completedPage" label="payment" />
        </div>

      </main>
    </AppShell>
  );
}
