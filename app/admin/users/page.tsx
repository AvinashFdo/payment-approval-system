import Link from "next/link";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { getUsersForAdmin } from "@/lib/data/admin";
import { humanRole, humanCompany, humanDepartment } from "@/lib/format";
import { AddUserForm } from "./add-user-form";

interface Props {
  searchParams: Promise<{
    search?: string;
    role?: string;
    company?: string;
    status?: string;
    page?: string;
  }>;
}

type UserStatus = "PENDING" | "ACTIVE" | "INACTIVE";
type Role = "EMPLOYEE" | "LINE_MANAGER" | "FINANCE_DIRECTOR" | "FINANCE_TEAM" | "ADMIN" | "CHAIRMAN" | "CEO" | "COO";

const ROLE_BADGE: Record<Role, string> = {
  EMPLOYEE:         "bg-gray-100 text-gray-700",
  LINE_MANAGER:     "bg-blue-50 text-blue-700",
  FINANCE_DIRECTOR: "bg-purple-50 text-purple-700",
  FINANCE_TEAM:     "bg-indigo-50 text-indigo-700",
  ADMIN:            "bg-orange-50 text-orange-700",
  CHAIRMAN:         "bg-rose-50 text-rose-700",
  CEO:              "bg-pink-50 text-pink-700",
  COO:              "bg-fuchsia-50 text-fuchsia-700",
};

const STATUS_BADGE: Record<UserStatus, string> = {
  PENDING:  "bg-amber-50 text-amber-700",
  ACTIVE:   "bg-green-50 text-green-700",
  INACTIVE: "bg-gray-100 text-gray-500",
};

const ROLES: Role[] = ["EMPLOYEE", "LINE_MANAGER", "FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN", "CHAIRMAN", "CEO", "COO"];
const STATUSES: UserStatus[] = ["PENDING", "ACTIVE", "INACTIVE"];

export default async function AdminUsersPage({ searchParams }: Props) {
  const session = await requireRole("ADMIN");
  const { user } = session;
  const {
    search = "",
    role = "",
    company = "",
    status = "",
    page: pageStr = "1",
  } = await searchParams;
  const page = Math.max(1, parseInt(pageStr, 10) || 1);

  const { users, total, totalPages } = await getUsersForAdmin({
    search,
    role: role || undefined,
    company: company || undefined,
    status: status || undefined,
    page,
    pageSize: 20,
  });

  const hasFilters = !!(search || role || company || status);

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">User Management</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {total} user{total !== 1 ? "s" : ""} - Manage users, assign roles and line managers
          </p>
        </div>

        <AddUserForm />

        {/* Filters */}
        <form method="GET" className="mb-5">
          <div className="flex flex-col sm:flex-row flex-wrap gap-2">
          <input
            name="search"
            defaultValue={search}
            placeholder="Search name or email…"
            className="h-10 w-full sm:w-64 rounded-md border border-input bg-white px-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <select
            name="role"
            defaultValue={role}
            className="h-10 rounded-md border border-input bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">All Roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>{humanRole(r)}</option>
            ))}
          </select>
          <select
            name="company"
            defaultValue={company}
            className="h-10 rounded-md border border-input bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">All Companies</option>
            <option value="NEXT_EDUCATION_GROUP">NEXT Education Group</option>
            <option value="NEXT_CAMPUS">NEXT Campus</option>
          </select>
          <select
            name="status"
            defaultValue={status}
            className="h-10 rounded-md border border-input bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s.charAt(0) + s.slice(1).toLowerCase()}</option>
            ))}
          </select>
          <Button type="submit" variant="outline">Search</Button>
          {hasFilters && (
            <Link href="/admin/users">
              <Button type="button" variant="ghost">Clear</Button>
            </Link>
          )}
          </div>
        </form>

        {/* Table */}
        <div className="bg-white rounded-xl border border-gray-300 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[700px]">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Name</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Email</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Role</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Company</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Department</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Line Manager</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-gray-400">
                    {hasFilters ? "No users match the current filters." : "No users yet."}
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 font-medium text-gray-900">{u.name}</td>
                    <td className="px-4 py-3 text-gray-600 text-xs">{u.email}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${ROLE_BADGE[u.role as Role] ?? "bg-gray-100 text-gray-700"}`}>
                        {humanRole(u.role)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-600">{humanCompany(u.company)}</td>
                    <td className="px-4 py-3 text-xs text-gray-600">{u.department ? humanDepartment(u.department) : <span className="text-gray-300">-</span>}</td>
                    <td className="px-4 py-3 text-xs text-gray-600">{u.lineManager?.name ?? <span className="text-gray-300">-</span>}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[u.status as UserStatus] ?? "bg-gray-100 text-gray-500"}`}>
                        {u.status.charAt(0) + u.status.slice(1).toLowerCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/admin/users/${u.id}`}
                        className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 transition-colors"
                      >
                        Edit
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <p className="text-gray-500">Page {page} of {totalPages}</p>
            <div className="flex gap-2">
              {page > 1 && (
                <Link href={`/admin/users?page=${page - 1}&search=${search}&role=${role}&company=${company}&status=${status}`}>
                  <Button variant="outline" size="sm">← Previous</Button>
                </Link>
              )}
              {page < totalPages && (
                <Link href={`/admin/users?page=${page + 1}&search=${search}&role=${role}&company=${company}&status=${status}`}>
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
