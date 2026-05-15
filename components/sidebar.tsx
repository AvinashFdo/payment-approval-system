"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FileText,
  Files,
  Users,
  CheckSquare,
  CreditCard,
  UserCog,
  PlusCircle,
  ChevronLeft,
  ChevronRight,
  LogOut,
  type LucideIcon,
} from "lucide-react";
import { NotificationBell } from "@/components/notification-bell";
import type { Role } from "@prisma/client";
import { signOutAction } from "@/app/actions/auth";

type NavLink = { href: string; label: string; icon: LucideIcon };

const NAV_LINKS: Record<Role, NavLink[]> = {
  ADMIN: [
    { href: "/dashboard",   label: "Dashboard",       icon: LayoutDashboard },
    { href: "/requests/my", label: "My Requests",     icon: FileText },
    { href: "/requests",    label: "All Requests",    icon: Files },
    { href: "/admin/users", label: "User Management", icon: UserCog },
  ],
  CHAIRMAN: [
    { href: "/dashboard",   label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my", label: "My Requests",  icon: FileText },
    { href: "/requests",    label: "All Requests", icon: Files },
    { href: "/approvals",   label: "Approvals",    icon: CheckSquare },
  ],
  CEO: [
    { href: "/dashboard",   label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my", label: "My Requests",  icon: FileText },
    { href: "/requests",    label: "All Requests", icon: Files },
    { href: "/approvals",   label: "Approvals",    icon: CheckSquare },
  ],
  COO: [
    { href: "/dashboard",   label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my", label: "My Requests",  icon: FileText },
    { href: "/requests",    label: "All Requests", icon: Files },
    { href: "/approvals",   label: "Approvals",    icon: CheckSquare },
  ],
  FINANCE_DIRECTOR: [
    { href: "/dashboard",   label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my", label: "My Requests",  icon: FileText },
    { href: "/requests",    label: "All Requests", icon: Files },
    { href: "/approvals",   label: "Approvals",    icon: CheckSquare },
  ],
  LINE_MANAGER: [
    { href: "/requests/my",   label: "My Requests",   icon: FileText },
    { href: "/requests/team", label: "Team Requests", icon: Users },
    { href: "/approvals",     label: "Approvals",     icon: CheckSquare },
  ],
  FINANCE_TEAM: [
    { href: "/requests/my", label: "My Requests", icon: FileText },
    { href: "/payments",    label: "Payments",    icon: CreditCard },
  ],
  EMPLOYEE: [
    { href: "/requests/my",  label: "My Requests", icon: FileText },
    { href: "/requests/new", label: "New Request", icon: PlusCircle },
  ],
};

const ROLE_LABEL: Record<Role, string> = {
  EMPLOYEE:         "Employee",
  LINE_MANAGER:     "Line Manager",
  FINANCE_DIRECTOR: "Finance Director",
  FINANCE_TEAM:     "Finance Team",
  ADMIN:            "Admin",
  CHAIRMAN:         "Chairman",
  CEO:              "CEO",
  COO:              "COO",
};

const ROLE_AVATAR_BG: Record<Role, string> = {
  EMPLOYEE:         "bg-gray-500",
  LINE_MANAGER:     "bg-blue-500",
  FINANCE_DIRECTOR: "bg-purple-500",
  FINANCE_TEAM:     "bg-green-500",
  ADMIN:            "bg-orange-500",
  CHAIRMAN:         "bg-rose-600",
  CEO:              "bg-pink-600",
  COO:              "bg-fuchsia-600",
};

const ROLE_BADGE: Record<Role, string> = {
  EMPLOYEE:         "bg-gray-500/20 text-gray-300",
  LINE_MANAGER:     "bg-blue-500/20 text-blue-300",
  FINANCE_DIRECTOR: "bg-purple-500/20 text-purple-300",
  FINANCE_TEAM:     "bg-green-500/20 text-green-300",
  ADMIN:            "bg-orange-500/20 text-orange-300",
  CHAIRMAN:         "bg-rose-500/20 text-rose-300",
  CEO:              "bg-pink-500/20 text-pink-300",
  COO:              "bg-fuchsia-500/20 text-fuchsia-300",
};

function getInitials(name: string | null | undefined): string {
  if (!name) return "?";
  return name
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function humanCompany(company: string | null | undefined): string {
  if (!company) return "—";
  if (company === "NEXT_EDUCATION_GROUP") return "NEXT Education Group";
  if (company === "NEXT_CAMPUS") return "NEXT Campus";
  if (company === "NGES") return "NGES";
  return company;
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/requests") {
    if (pathname === "/requests") return true;
    return (
      pathname.startsWith("/requests/") &&
      !pathname.startsWith("/requests/my") &&
      !pathname.startsWith("/requests/new") &&
      !pathname.startsWith("/requests/team")
    );
  }
  return pathname === href || pathname.startsWith(href + "/");
}

interface SidebarProps {
  user: {
    name?: string | null;
    email?: string | null;
    role: Role;
    company?: string | null;
  };
}

export function Sidebar({ user }: SidebarProps) {
  const [collapsed, setCollapsed] = useState(true);
  const pathname = usePathname();

  useEffect(() => {
    const saved = localStorage.getItem("sidebar-collapsed");
    if (saved !== null) setCollapsed(JSON.parse(saved) as boolean);
  }, []);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("sidebar-collapsed", JSON.stringify(next));
  }

  const links = NAV_LINKS[user.role] ?? [];
  const initials = getInitials(user.name);

  return (
    <aside
      className="flex flex-col shrink-0 h-screen transition-[width] duration-300 ease-in-out overflow-hidden"
      style={{ width: collapsed ? 64 : 240, background: "#1e1e2e" }}
    >
      {/* Logo */}
      <div
        className="flex items-center h-16 px-4 shrink-0 border-b"
        style={{ borderColor: "rgba(255,255,255,0.08)" }}
      >
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-600 shrink-0">
          <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        </div>
        {!collapsed && (
          <span className="ml-3 font-bold text-white text-sm tracking-wide whitespace-nowrap">PMS</span>
        )}
      </div>

      {/* Nav links */}
      <nav className="flex-1 overflow-y-auto overflow-x-hidden py-4 space-y-0.5 px-2">
        {links.map((link) => {
          const active = isActive(pathname, link.href);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              title={collapsed ? link.label : undefined}
              className={`flex items-center rounded-lg text-sm font-medium transition-colors ${
                collapsed
                  ? "w-10 h-10 justify-center mx-auto"
                  : "gap-3 px-2 py-2.5"
              } ${
                active
                  ? "bg-indigo-600 text-white"
                  : "text-white/60 hover:text-white hover:bg-white/10"
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              {!collapsed && (
                <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                  {link.label}
                </span>
              )}
            </Link>
          );
        })}

        <NotificationBell collapsed={collapsed} />
      </nav>

      {/* User section */}
      <div
        className="shrink-0 border-t p-3 space-y-2.5"
        style={{ background: "#2a2a3e", borderColor: "rgba(255,255,255,0.08)" }}
      >
        <div className={`flex items-center gap-3 ${collapsed ? "justify-center" : ""}`}>
          <div
            className={`flex items-center justify-center rounded-full shrink-0 text-white text-xs font-bold ${ROLE_AVATAR_BG[user.role]}`}
            style={{ width: 34, height: 34 }}
          >
            {initials}
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-white truncate leading-tight">
                {user.name ?? user.email}
              </p>
              <p className="text-xs text-white/40 truncate mt-0.5">
                {humanCompany(user.company)}
              </p>
              <span
                className={`mt-1 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium ${ROLE_BADGE[user.role]}`}
              >
                {ROLE_LABEL[user.role]}
              </span>
            </div>
          )}
        </div>

        <form action={signOutAction}>
          <button
            type="submit"
            title={collapsed ? "Sign out" : undefined}
            className={`flex items-center gap-2 w-full rounded-lg px-2 py-1.5 text-xs font-medium text-white/50 hover:text-white hover:bg-white/10 transition-colors ${
              collapsed ? "justify-center" : ""
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </form>
      </div>

      {/* Collapse toggle */}
      <button
        onClick={toggle}
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        className="flex items-center justify-center h-9 shrink-0 border-t text-white/30 hover:text-white hover:bg-white/5 transition-colors"
        style={{ borderColor: "rgba(255,255,255,0.08)" }}
      >
        {collapsed ? (
          <ChevronRight className="h-4 w-4" />
        ) : (
          <ChevronLeft className="h-4 w-4" />
        )}
      </button>
    </aside>
  );
}
