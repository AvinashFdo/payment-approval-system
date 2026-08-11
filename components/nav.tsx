import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { humanRole } from "@/lib/format";
import type { Role } from "@prisma/client";

const NAV_LINKS: Record<Role, { href: string; label: string }[]> = {
  ADMIN: [
    { href: "/dashboard",    label: "Dashboard" },
    { href: "/requests/my",  label: "My Requests" },
    { href: "/requests",     label: "All Requests" },
    { href: "/admin/users",  label: "User Management" },
  ],
  CHAIRMAN: [
    { href: "/dashboard",    label: "Dashboard" },
    { href: "/requests/my",  label: "My Requests" },
    { href: "/requests",     label: "All Requests" },
    { href: "/approvals",    label: "Approvals" },
  ],
  CEO: [
    { href: "/dashboard",    label: "Dashboard" },
    { href: "/requests/my",  label: "My Requests" },
    { href: "/requests",     label: "All Requests" },
    { href: "/approvals",    label: "Approvals" },
  ],
  COO: [
    { href: "/dashboard",    label: "Dashboard" },
    { href: "/requests/my",  label: "My Requests" },
    { href: "/requests",     label: "All Requests" },
    { href: "/approvals",    label: "Approvals" },
  ],
  FINANCE_DIRECTOR: [
    { href: "/dashboard",    label: "Dashboard" },
    { href: "/requests/my",  label: "My Requests" },
    { href: "/requests",     label: "All Requests" },
    { href: "/approvals",    label: "Approvals" },
  ],
  LINE_MANAGER: [
    { href: "/requests/my",   label: "My Requests" },
    { href: "/requests/team", label: "Team Requests" },
    { href: "/approvals",     label: "Approvals" },
  ],
  FINANCE_TEAM: [
    { href: "/requests/my", label: "My Requests" },
    { href: "/payments",    label: "Payments" },
  ],
  // Faculty Payments (DXB Operations only) - Stage 3: real permissions, scoped entirely to the
  // Faculty Payments chain. See the matching comment in components/sidebar.tsx.
  HEAD_OF_ACADEMICS: [
    { href: "/requests/my",      label: "My Requests" },
    { href: "/requests/new",     label: "New Request" },
    { href: "/requests/faculty", label: "Faculty Payments" },
    { href: "/approvals",        label: "Approvals" },
  ],
  EMPLOYEE: [
    { href: "/requests/my",  label: "My Requests" },
    { href: "/requests/new", label: "New Request" },
  ],
};

interface NavProps {
  user: {
    name?: string | null;
    email?: string | null;
    role: Role;
    company: string;
  };
  currentPath?: string;
}

function isActive(currentPath: string | undefined, href: string): boolean {
  return currentPath === href;
}

export function Nav({ user, currentPath }: NavProps) {
  const links = NAV_LINKS[user.role] ?? [];

  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center">
              <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            </div>
            <span className="font-semibold text-gray-900 text-sm">Payment Approvals</span>
          </div>

          {/* Links */}
          <nav className="flex items-center gap-1">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  isActive(currentPath, link.href)
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* User + sign out */}
          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium text-gray-900">{user.name}</p>
              <p className="text-xs text-gray-500">
                {humanRole(user.role)} · {user.company.replace(/_/g, " ")}
              </p>
            </div>
            <SignOutButton variant="ghost" className="text-sm text-gray-500 hover:text-gray-900 p-0 h-auto">
              Sign out
            </SignOutButton>
          </div>
        </div>
      </div>
    </header>
  );
}
