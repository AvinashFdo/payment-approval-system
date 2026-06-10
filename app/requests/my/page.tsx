import Link from "next/link";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/status-badge";
import { getMyRequests } from "@/lib/data/requests";
import { formatCurrency, formatDate, shortId } from "@/lib/format";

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
  searchParams: Promise<{ search?: string; page?: string; status?: string }>;
}

export default async function MyRequestsPage({ searchParams }: Props) {
  const session = await requireActiveUser();
  const { user } = session;
  const { search = "", page: pageStr = "1", status = "" } = await searchParams;
  const page = Math.max(1, parseInt(pageStr, 10) || 1);

  const { requests, total, totalPages } = await getMyRequests(user.id, { search, page, status: status || undefined });

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">My Requests</h1>
            <p className="text-sm text-gray-500 mt-0.5">{total} request{total !== 1 ? "s" : ""} submitted by you</p>
          </div>
          <Link href="/requests/new">
            <Button className="bg-indigo-600 hover:bg-indigo-700 text-white">+ New Request</Button>
          </Link>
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
            <Button type="submit" variant="outline">Filter</Button>
            {(search || status) && (
              <Link href="/requests/my">
                <Button type="button" variant="ghost">Clear</Button>
              </Link>
            )}
          </div>
        </form>

        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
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
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {requests.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <p className="text-gray-400 text-sm">
                        {search ? `No requests matching "${search}".` : "You haven't made any requests yet."}
                      </p>
                      {!search && (
                        <Link href="/requests/new">
                          <Button className="bg-indigo-600 hover:bg-indigo-700 text-white">+ New Request</Button>
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                requests.map((req) => (
                  <tr key={req.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-mono text-xs text-gray-500">{req.requestNumber || `#${shortId(req.id)}`}</p>
                      {req.requestType === "REIMBURSEMENT" && (
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700 mt-0.5">
                          Reimbursement
                        </span>
                      )}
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
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600 max-w-[130px] truncate">{req.vendor}</td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900 tabular-nums">
                      {formatCurrency(Number(req.amount), req.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={req.status} totalCycles={req.totalCycles} currentCycle={req.currentCycle} />
                    </td>
                    <td className="px-4 py-3 text-gray-500 text-xs whitespace-nowrap">{formatDate(req.createdAt)}</td>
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

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <p className="text-gray-500">Page {page} of {totalPages}</p>
            <div className="flex gap-2">
              {page > 1 && (
                <Link href={`/requests/my?page=${page - 1}&search=${search}`}>
                  <Button variant="outline" size="sm">← Previous</Button>
                </Link>
              )}
              {page < totalPages && (
                <Link href={`/requests/my?page=${page + 1}&search=${search}`}>
                  <Button variant="outline" size="sm">Next →</Button>
                </Link>
              )}
            </div>
          </div>
        )}
      </main>
    </AppShell>
  );
}
