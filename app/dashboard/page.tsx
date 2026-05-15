import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { DashboardCharts } from "./dashboard-charts";
import {
  getDashboardKpis,
  getStatusBreakdown,
  getMonthlyVolume,
  getRecentRequests,
} from "@/lib/data/dashboard";
import { getDepartments } from "@/lib/data/departments";
import { formatCurrency, formatDate, shortId, humanCompany } from "@/lib/format";
import type { Company } from "@prisma/client";

interface Props {
  searchParams: Promise<{ company?: string; department?: string }>;
}

const VALID_COMPANIES: Company[] = ["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"];
function parseCompany(v: string | undefined): Company | undefined {
  if (v && VALID_COMPANIES.includes(v as Company)) return v as Company;
  return undefined;
}

interface KpiCardProps {
  label: string;
  value: string;
  sub?: string;
  change: number | null;
  accent: string;
}

function KpiCard({ label, value, sub, change, accent }: KpiCardProps) {
  return (
    <div className={`bg-white rounded-xl border border-gray-200 p-5 shadow-sm border-t-4 ${accent}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-2 text-3xl font-bold text-gray-900">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-gray-400">{sub}</p>}
      {change !== null && (
        <p className={`mt-2 text-xs font-medium ${change >= 0 ? "text-green-600" : "text-red-600"}`}>
          {change >= 0 ? "▲" : "▼"} {Math.abs(change)}% vs last month
        </p>
      )}
    </div>
  );
}

export default async function DashboardPage({ searchParams }: Props) {
  const session = await requireRole("FINANCE_DIRECTOR", "ADMIN", "CHAIRMAN", "CEO", "COO");
  const { user } = session;
  const { company: companyParam, department: departmentParam } = await searchParams;
  const companyFilter = parseCompany(companyParam);
  const departmentFilter = departmentParam || undefined;

  const [kpis, statusBreakdown, volumeData, recentRequests, allDepartments] = await Promise.all([
    getDashboardKpis(companyFilter, departmentFilter),
    getStatusBreakdown(companyFilter, departmentFilter),
    getMonthlyVolume(companyFilter, departmentFilter),
    getRecentRequests(companyFilter, departmentFilter),
    getDepartments(),
  ]);

  const totalRequests = statusBreakdown.reduce((sum, s) => sum + s.count, 0);
  const isFiltered = !!(companyFilter || departmentFilter);

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Finance Director Dashboard</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Overview of payment requests across all entities
          </p>
        </div>

        {/* KPI cards */}
        <div className="grid grid-cols-5 gap-4">
          <KpiCard
            label="Awaiting LM Approval"
            value={String(kpis.newRequests.value)}
            sub="Requests at Line Manager stage"
            change={kpis.newRequests.change}
            accent="border-t-blue-500"
          />
          <KpiCard
            label="Awaiting Exec Approval"
            value={String(kpis.awaitingExecApproval.value)}
            sub="Requests at Executive stage"
            change={kpis.awaitingExecApproval.change}
            accent="border-t-orange-600"
          />
          <KpiCard
            label="Awaiting FD Approval"
            value={String(kpis.pendingApproval.value)}
            sub="Requests ready for your review"
            change={kpis.pendingApproval.change}
            accent="border-t-amber-500"
          />
          <KpiCard
            label="Pending Payment"
            value={String(kpis.pendingPayment.value)}
            sub="Assigned to Finance Team"
            change={kpis.pendingPayment.change}
            accent="border-t-violet-500"
          />
          <KpiCard
            label="Completed This Month"
            value={formatCurrency(kpis.completedThisMonth.value, "USD")}
            sub={`${kpis.completedThisMonth.count} request${kpis.completedThisMonth.count !== 1 ? "s" : ""}`}
            change={kpis.completedThisMonth.change}
            accent="border-t-green-500"
          />
        </div>

        {/* Charts */}
        <DashboardCharts
          statusData={statusBreakdown}
          volumeData={volumeData}
          total={totalRequests}
        />

        {/* Recent requests */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
            <div>
              <h2 className="text-sm font-semibold text-gray-700">Recent Payment Requests</h2>
              <p className="text-xs text-gray-400 mt-0.5">Last 10 requests</p>
            </div>
            {/* Filters */}
            <form method="GET" className="flex items-center gap-2">
              <select
                name="company"
                defaultValue={companyParam ?? ""}
                className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All Companies</option>
                <option value="NEXT_EDUCATION_GROUP">NEXT Education Group</option>
                <option value="NEXT_CAMPUS">NEXT Campus</option>
              </select>
              <select
                name="department"
                defaultValue={departmentParam ?? ""}
                className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All Departments</option>
                {allDepartments.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <button
                type="submit"
                className="h-8 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Filter
              </button>
              {isFiltered && (
                <a
                  href="/dashboard"
                  className="h-8 flex items-center rounded-md border border-gray-200 px-3 text-xs text-gray-600 hover:bg-gray-50"
                >
                  Clear
                </a>
              )}
            </form>
          </div>

          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">ID</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Requester</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wide">Amount</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Assigned To</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Date</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {recentRequests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-gray-400">
                    No requests found.
                  </td>
                </tr>
              ) : (
                recentRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-indigo-50/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs text-gray-500">#{shortId(req.id)}</td>
                    <td className="px-4 py-3 text-xs">
                      <div className="font-medium text-gray-800">{req.requester.name}</div>
                      <div className="text-gray-400">{humanCompany(req.requester.company)}</div>
                    </td>
                    <td className="px-4 py-3 max-w-[160px] truncate font-medium text-gray-900">
                      {req.description}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                      {formatCurrency(Number(req.amount), req.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={req.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">
                      {req.assignedFinanceMember?.name ?? <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500 whitespace-nowrap">
                      {formatDate(req.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/requests/${req.id}`}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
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
      </main>
    </AppShell>
  );
}
