import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { TableActionButton } from "@/components/table-action-button";
import { DashboardCharts } from "./dashboard-charts";
import { DashboardFilters, StatusFilter, TypeFilter } from "./dashboard-filters";
import {
  getDashboardKpis,
  getStatusBreakdown,
  getMonthlyVolume,
  getRecentRequests,
  getPeriodRange,
} from "@/lib/data/dashboard";
import { getDepartments } from "@/lib/data/departments";
import { formatCurrency, formatDate, shortId, humanCompany, kpiFontClass } from "@/lib/format";
import type { Company, RequestStatus, RequestType } from "@prisma/client";

interface Props {
  searchParams: Promise<{
    period?:          string;
    dateFrom?:        string;
    dateTo?:          string;
    company?:         string;
    department?:      string;
    status?:          string;
    type?:            string;
    page?:            string;
    volumeCurrency?:  string;
  }>;
}

const VALID_STATUSES: RequestStatus[] = [
  "LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW", "PENDING_PAYMENT",
  "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED", "SUBMITTED",
];
function parseStatus(v: string | undefined): RequestStatus | undefined {
  if (v && VALID_STATUSES.includes(v as RequestStatus)) return v as RequestStatus;
  return undefined;
}

const VALID_REQUEST_TYPES: RequestType[] = ["PAYMENT", "REIMBURSEMENT", "SUPPLIER_PAYMENT"];
function parseType(v: string | undefined): RequestType | undefined {
  if (v && VALID_REQUEST_TYPES.includes(v as RequestType)) return v as RequestType;
  return undefined;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const VALID_COMPANIES: Company[] = ["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"];
function parseCompany(v: string | undefined): Company | undefined {
  if (v && VALID_COMPANIES.includes(v as Company)) return v as Company;
  return undefined;
}

const COMPLETED_LABELS: Record<string, string> = {
  this_month:    "Completed This Month",
  last_month:    "Completed Last Month",
  last_3_months: "Completed Last 3 Months",
  last_6_months: "Completed Last 6 Months",
  this_year:     "Completed This Year",
  custom:        "Completed in Period",
};

function formatPeriodSubtitle(period: string, start: Date, end: Date): string {
  const fmt = (d: Date, opts: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-US", opts);

  switch (period) {
    case "this_month":
    case "last_month":
      return fmt(start, { month: "long", year: "numeric" });
    case "this_year":
      return String(start.getFullYear());
    case "custom":
      return `${fmt(start, { month: "short", day: "numeric", year: "numeric" })} - ${fmt(end, { month: "short", day: "numeric", year: "numeric" })}`;
    default:
      return `${fmt(start, { month: "short", year: "numeric" })} - ${fmt(end, { month: "short", year: "numeric" })}`;
  }
}

// ── KPI card ──────────────────────────────────────────────────────────────────

interface KpiCardProps {
  label:     string;
  value?:    string;
  valueNode?: React.ReactNode;
  sub?:      string;
  accent:    string;
}

function KpiCard({ label, value, valueNode, sub, accent }: KpiCardProps) {
  return (
    <div className={`bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 ${accent}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</p>
      {valueNode
        ? <div className="mt-2">{valueNode}</div>
        : <p className={`mt-2 ${kpiFontClass(value ?? "")} text-gray-900`}>{value}</p>
      }
      {sub && <p className="mt-0.5 text-xs text-gray-400 truncate">{sub}</p>}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function DashboardPage({ searchParams }: Props) {
  const session = await requireRole("FINANCE_DIRECTOR", "ADMIN", "CHAIRMAN", "CEO", "COO");
  const { user } = session;

  const {
    period:          periodParam          = "this_month",
    dateFrom:        dateFromParam        = "",
    dateTo:          dateToParam          = "",
    company:         companyParam         = "",
    department:      departmentParam      = "",
    status:          statusParam          = "",
    type:            typeParam            = "",
    page:            pageParam            = "1",
    volumeCurrency:  volumeCurrencyParam  = "USD",
  } = await searchParams;

  const companyFilter    = parseCompany(companyParam);
  const departmentFilter = departmentParam || undefined;
  const statusFilter     = parseStatus(statusParam);
  const typeFilter       = parseType(typeParam);
  const periodRange      = getPeriodRange(periodParam, dateFromParam, dateToParam);
  const PAGE_SIZE        = 10;
  const currentPage      = Math.max(1, parseInt(pageParam, 10) || 1);

  const [kpis, statusBreakdown, volumeResult, requestsResult, allDepartments] = await Promise.all([
    getDashboardKpis(companyFilter, departmentFilter, periodRange),
    getStatusBreakdown(companyFilter, departmentFilter, periodRange),
    getMonthlyVolume(companyFilter, departmentFilter, periodRange, volumeCurrencyParam),
    getRecentRequests(companyFilter, departmentFilter, periodRange, statusFilter, currentPage, PAGE_SIZE, typeFilter),
    getDepartments(),
  ]);

  const { requests: recentRequests, totalCount: requestsTotalCount } = requestsResult;
  const totalPages = Math.ceil(requestsTotalCount / PAGE_SIZE);

  const { data: volumeData, granularity } = volumeResult;
  const totalRequests  = statusBreakdown.reduce((sum, s) => sum + s.count, 0);
  const completedLabel = COMPLETED_LABELS[periodParam] ?? "Completed in Period";
  const periodSubtitle = formatPeriodSubtitle(periodParam, periodRange.start, periodRange.end);

  const isFiltered = !!(
    companyFilter || departmentFilter || statusFilter || typeFilter ||
    (periodParam && periodParam !== "this_month") ||
    dateFromParam || dateToParam
  );

  // Build current search params object for the status/type filter URL builders
  const currentSearchParams: Record<string, string> = {};
  if (periodParam && periodParam !== "this_month") currentSearchParams.period = periodParam;
  if (dateFromParam) currentSearchParams.dateFrom = dateFromParam;
  if (dateToParam)   currentSearchParams.dateTo   = dateToParam;
  if (companyParam)  currentSearchParams.company  = companyParam;
  if (departmentParam) currentSearchParams.department = departmentParam;
  if (statusParam)   currentSearchParams.status   = statusParam;
  if (typeParam)      currentSearchParams.type     = typeParam;

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* Header + inline filters */}
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Showing data for: <span className="font-medium text-gray-700">{periodSubtitle}</span>
            </p>
          </div>
          <DashboardFilters
            periodParam={periodParam}
            dateFromParam={dateFromParam}
            dateToParam={dateToParam}
            companyParam={companyParam}
            departmentParam={departmentParam}
            statusParam={statusParam}
            departments={allDepartments}
            isFiltered={isFiltered}
          />
        </div>

        {/* KPI cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 items-start">
          <KpiCard
            label="Awaiting LM Approval"
            value={String(kpis.newRequests.value)}
            sub="Requests at Line Manager stage"
            accent="border-t-amber-500"
          />
          <KpiCard
            label="Awaiting Exec Approval"
            value={String(kpis.awaitingExecApproval.value)}
            sub="Requests at Executive stage"
            accent="border-t-orange-500"
          />
          <KpiCard
            label="Awaiting FD Approval"
            value={String(kpis.pendingApproval.value)}
            sub="Requests at Finance Director stage"
            accent="border-t-purple-500"
          />
          <KpiCard
            label="Pending Payment"
            value={String(kpis.pendingPayment.value)}
            sub="Assigned to Finance Team"
            accent="border-t-blue-500"
          />
          <KpiCard
            label={completedLabel}
            valueNode={(() => {
              const { byCurrency } = kpis.completedThisPeriod;
              if (byCurrency.length === 0) {
                return <p className="text-3xl font-bold text-gray-900">$0.00</p>;
              }
              const isMulti = byCurrency.length > 1;
              return (
                <div className="space-y-0.5">
                  {byCurrency.map(({ currency, total }) => {
                    const formatted = new Intl.NumberFormat("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(total);
                    const displayStr = `${currency} ${formatted}`;
                    return (
                      <p
                        key={currency}
                        className={`text-gray-900 ${isMulti ? "text-base font-bold" : kpiFontClass(displayStr)}`}
                      >
                        {displayStr}
                      </p>
                    );
                  })}
                </div>
              );
            })()}
            sub={`${kpis.completedThisPeriod.count} request${kpis.completedThisPeriod.count !== 1 ? "s" : ""}`}
            accent="border-t-green-500"
          />
        </div>

        {/* Charts */}
        <DashboardCharts
          statusData={statusBreakdown}
          volumeData={volumeData}
          total={totalRequests}
          granularity={granularity}
          volumeCurrency={volumeCurrencyParam}
        />

        {/* Requests table */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4 border-b border-gray-100">
            <div>
              <h2 className="text-sm font-semibold text-gray-700">Payment Requests</h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {requestsTotalCount} request{requestsTotalCount !== 1 ? "s" : ""} in period
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <StatusFilter currentParams={currentSearchParams} statusParam={statusParam} />
              <TypeFilter currentParams={currentSearchParams} typeParam={typeParam} />
            </div>
          </div>

          {recentRequests.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-gray-400">
              No requests found for this period.
            </div>
          ) : (
            <>
              {/* Mobile: stacked cards */}
              <div className="sm:hidden divide-y divide-gray-100">
                {recentRequests.map((req) => (
                  <div key={req.id} className="p-4 space-y-3">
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
                        <dt className="text-gray-400 uppercase tracking-wide">Amount</dt>
                        <dd className="text-gray-900 font-medium">{formatCurrency(Number(req.amount), req.currency)}</dd>
                      </div>
                      <div>
                        <dt className="text-gray-400 uppercase tracking-wide">Assigned To</dt>
                        <dd className="text-gray-700 truncate">{req.assignedFinanceMember?.name ?? "-"}</dd>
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
              <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm min-w-[800px]">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                    <th className="px-4 py-3 min-w-[180px] text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Assigned To</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Date</th>
                    <th className="px-4 py-3 min-w-[110px]" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {recentRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-indigo-50/30 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                        <RequestTypeBadge requestType={req.requestType} />
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-medium text-gray-800">{req.requester.name}</div>
                        <div className="text-gray-400 whitespace-nowrap">{humanCompany(req.requester.company)}</div>
                      </td>
                      <td className="px-4 py-3 max-w-[160px] truncate font-medium text-gray-900">
                        {req.description}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                        {formatCurrency(Number(req.amount), req.currency)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={req.status} totalCycles={req.totalCycles} currentCycle={req.currentCycle} />
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600">
                        {req.assignedFinanceMember?.name ?? <span className="text-gray-300">-</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                        {formatDate(req.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right min-w-[110px]">
                        <TableActionButton href={`/requests/${req.id}`} label="View →" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (() => {
          // Build a base URL that preserves all current filters but drops `page`
          const base = new URLSearchParams();
          if (periodParam && periodParam !== "this_month") base.set("period", periodParam);
          if (dateFromParam)  base.set("dateFrom",   dateFromParam);
          if (dateToParam)    base.set("dateTo",     dateToParam);
          if (companyParam)   base.set("company",    companyParam);
          if (departmentParam) base.set("department", departmentParam);
          if (statusParam)    base.set("status",     statusParam);
          if (typeParam)      base.set("type",       typeParam);

          function pageUrl(p: number) {
            const q = new URLSearchParams(base);
            if (p > 1) q.set("page", String(p));
            const qs = q.toString();
            return `/dashboard${qs ? `?${qs}` : ""}`;
          }

          // Compute page numbers to show (up to 5, centred on currentPage)
          const delta   = 2;
          const rangeStart = Math.max(1, currentPage - delta);
          const rangeEnd   = Math.min(totalPages, currentPage + delta);
          const pages: (number | "…")[] = [];
          if (rangeStart > 1) { pages.push(1); if (rangeStart > 2) pages.push("…"); }
          for (let p = rangeStart; p <= rangeEnd; p++) pages.push(p);
          if (rangeEnd < totalPages) { if (rangeEnd < totalPages - 1) pages.push("…"); pages.push(totalPages); }

          const from = (currentPage - 1) * PAGE_SIZE + 1;
          const to   = Math.min(currentPage * PAGE_SIZE, requestsTotalCount);

          const btnShared  = "inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-xs font-medium transition-colors";
          const btnNormal  = `${btnShared} border-gray-200 bg-white text-gray-600 hover:bg-gray-50`;
          const btnCurrent = `${btnShared} border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700`;
          const btnOff     = `${btnShared} border-gray-200 bg-white text-gray-400 opacity-40 cursor-default pointer-events-none`;

          return (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-500">
              <span>
                Showing {from}-{to} of {requestsTotalCount} request{requestsTotalCount !== 1 ? "s" : ""}
              </span>
              <div className="flex items-center gap-1">
                {currentPage <= 1
                  ? <span className={btnOff}>← Previous</span>
                  : <Link href={pageUrl(currentPage - 1)} className={btnNormal}>← Previous</Link>
                }
                {pages.map((p, i) =>
                  p === "…"
                    ? <span key={`ellipsis-${i}`} className="px-1 text-gray-400">…</span>
                    : p === currentPage
                      ? <span key={p} className={btnCurrent}>{p}</span>
                      : <Link key={p} href={pageUrl(p)} className={btnNormal}>{p}</Link>
                )}
                {currentPage >= totalPages
                  ? <span className={btnOff}>Next →</span>
                  : <Link href={pageUrl(currentPage + 1)} className={btnNormal}>Next →</Link>
                }
              </div>
            </div>
          );
        })()}
      </main>
    </AppShell>
  );
}
