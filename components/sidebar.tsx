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
  Wallet,
  UserCog,
  PlusCircle,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Landmark,
  HelpCircle,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { NotificationBell } from "@/components/notification-bell";
import { NewRequestModal } from "@/components/new-request-modal";
import type { Role } from "@prisma/client";
import { signOut } from "next-auth/react";

type NavLink = { href: string; label: string; icon: LucideIcon };

const NAV_LINKS: Record<Role, NavLink[]> = {
  ADMIN: [
    { href: "/dashboard",   label: "Dashboard",       icon: LayoutDashboard },
    { href: "/requests/my", label: "My Requests",     icon: FileText },
    { href: "/requests",    label: "All Requests",    icon: Files },
    { href: "/finance/cards", label: "Credit Cards",   icon: CreditCard },
    { href: "/admin/users", label: "User Management", icon: UserCog },
    { href: "/admin/settings", label: "Settings",      icon: Settings },
  ],
  CHAIRMAN: [
    { href: "/dashboard",      label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my",    label: "My Requests",  icon: FileText },
    { href: "/requests",       label: "All Requests", icon: Files },
    { href: "/approvals",      label: "Approvals",    icon: CheckSquare },
    { href: "/finance/cards",  label: "Credit Cards", icon: CreditCard },
  ],
  CEO: [
    { href: "/dashboard",      label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my",    label: "My Requests",  icon: FileText },
    { href: "/requests",       label: "All Requests", icon: Files },
    { href: "/approvals",      label: "Approvals",    icon: CheckSquare },
    { href: "/finance/cards",  label: "Credit Cards", icon: CreditCard },
  ],
  COO: [
    { href: "/dashboard",      label: "Dashboard",    icon: LayoutDashboard },
    { href: "/requests/my",    label: "My Requests",  icon: FileText },
    { href: "/requests",       label: "All Requests", icon: Files },
    { href: "/approvals",      label: "Approvals",    icon: CheckSquare },
    { href: "/finance/cards",  label: "Credit Cards", icon: CreditCard },
  ],
  FINANCE_DIRECTOR: [
    { href: "/dashboard",              label: "Dashboard",      icon: LayoutDashboard },
    { href: "/requests/my",            label: "My Requests",    icon: FileText },
    { href: "/requests",               label: "All Requests",   icon: Files },
    { href: "/approvals",              label: "Approvals",      icon: CheckSquare },
    { href: "/finance/budget-sources", label: "Budget Sources", icon: Landmark },
    { href: "/finance/cards",          label: "Credit Cards",   icon: CreditCard },
  ],
  LINE_MANAGER: [
    { href: "/requests/my",   label: "My Requests",   icon: FileText },
    { href: "/requests/team", label: "Team Requests", icon: Users },
    { href: "/approvals",     label: "Approvals",     icon: CheckSquare },
  ],
  FINANCE_TEAM: [
    { href: "/requests/my",            label: "My Requests",    icon: FileText },
    { href: "/approvals",              label: "Approvals",      icon: CheckSquare },
    { href: "/payments",               label: "Payments",       icon: Wallet },
    { href: "/finance/budget-sources", label: "Budget Sources", icon: Landmark },
    { href: "/finance/cards",          label: "Credit Cards",   icon: CreditCard },
  ],
  // Faculty Payments (DXB Operations only) - Stage 3: real permissions. Narrower than every
  // other approver role here on purpose - this role is scoped entirely to the Faculty Payments
  // chain, so no Dashboard/All Requests/Credit Cards access (never needed - flag if that ever
  // changes). He can still submit his own requests like any other requester, hence My Requests
  // and New Request.
  HEAD_OF_ACADEMICS: [
    { href: "/requests/my",      label: "My Requests",      icon: FileText },
    { href: "/requests/new",     label: "New Request",      icon: PlusCircle },
    { href: "/requests/faculty", label: "Faculty Payments",  icon: Users },
    { href: "/approvals",        label: "Approvals",         icon: CheckSquare },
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
  CHAIRMAN:         "Managing Director",
  CEO:              "CEO",
  COO:              "COO",
  HEAD_OF_ACADEMICS: "Head of Academics",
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
  HEAD_OF_ACADEMICS: "bg-cyan-600",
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
  HEAD_OF_ACADEMICS: "bg-cyan-500/20 text-cyan-300",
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
  if (!company) return "-";
  if (company === "NEXT_EDUCATION_GROUP") return "NEXT Education Group";
  if (company === "NEXT_CAMPUS") return "NEXT Campus";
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
  // Exact match for finance sub-pages to avoid prefix collisions
  if (href.startsWith("/finance/")) return pathname === href || pathname.startsWith(href + "/");
  return pathname === href || pathname.startsWith(href + "/");
}

interface SidebarProps {
  user: {
    name?: string | null;
    email?: string | null;
    role: Role;
    company?: string | null;
  };
  devLoginEnabled?: boolean;
}

export function Sidebar({ user, devLoginEnabled = false }: SidebarProps) {
  // Demo users (only when dev-login is enabled) return to /dev-login on sign out
  // for fast role-switching; real users keep the normal /login behaviour.
  const isDemoUser = devLoginEnabled && (user.email?.toLowerCase().endsWith("@demo.local") ?? false);
  const signOutCallbackUrl = isDemoUser ? "/dev-login" : "/login";
  // Desktop: collapsed/expanded state (persisted to localStorage)
  const [collapsed, setCollapsed] = useState(true);
  // Mobile: overlay open/closed
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showNewRequestModal, setShowNewRequestModal] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const saved = localStorage.getItem("sidebar-collapsed");
    if (saved !== null) setCollapsed(JSON.parse(saved) as boolean);
  }, []);

  // Close mobile overlay on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem("sidebar-collapsed", JSON.stringify(next));
  }

  const links = NAV_LINKS[user.role] ?? [];
  const initials = getInitials(user.name);

  // On mobile overlay: always show expanded (icons + labels).
  // On desktop: respect the collapsed/expanded toggle.
  const showLabels = mobileOpen || !collapsed;

  // Width: mobile overlay always 256px; desktop respects collapsed state.
  const sidebarWidth = mobileOpen ? 256 : collapsed ? 64 : 240;

  // Keep the --sidebar-w CSS variable in sync so the content area can use
  // margin-left: var(--sidebar-w) instead of relying on flex layout.
  useEffect(() => {
    const update = () => {
      const isDesktop = window.innerWidth >= 1024; // Tailwind lg breakpoint
      const w = isDesktop ? (collapsed ? 64 : 240) : 0;
      document.documentElement.style.setProperty("--sidebar-w", `${w}px`);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [collapsed]);

  return (
    <>
      {/* ── Mobile hamburger button (fixed, top-left, hidden on desktop) ─── */}
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed top-4 left-4 z-50 flex h-9 w-9 items-center justify-center rounded-lg bg-[#1e1e2e] text-white shadow-md"
        aria-label="Open navigation menu"
      >
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {/* ── Mobile backdrop (closes sidebar when clicked) ────────────────── */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* ── Sidebar ──────────────────────────────────────────────────────── */}
      <aside
        className={[
          "flex flex-col shrink-0 h-screen overflow-hidden",
          "transition-all duration-300 ease-in-out",
          // Always fixed - content area uses margin-left via CSS variable
          "fixed inset-y-0 left-0 z-50",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        ].join(" ")}
        style={{ width: sidebarWidth, background: "#1e1e2e" }}
      >
        {/* Logo / brand */}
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
          {showLabels && (
            <span className="ml-3 font-bold text-white text-sm tracking-wide whitespace-nowrap">Payment Approvals</span>
          )}
        </div>

        {/* Nav links */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden py-4 space-y-0.5 px-2">
          {links.map((link) => {
            const active = isActive(pathname, link.href);
            const Icon = link.icon;

            // "New Request" opens a type picker modal instead of navigating directly
            if (link.href === "/requests/new") {
              return (
                <button
                  key={link.href}
                  type="button"
                  title={!showLabels ? link.label : undefined}
                  onClick={() => setShowNewRequestModal(true)}
                  className={[
                    "flex items-center rounded-lg text-sm font-medium transition-colors",
                    showLabels ? "gap-3 px-2 py-2.5 w-full" : "w-10 h-10 justify-center mx-auto",
                    active
                      ? "bg-indigo-600 text-white"
                      : "text-white/60 hover:text-white hover:bg-white/10",
                  ].join(" ")}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  {showLabels && (
                    <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                      {link.label}
                    </span>
                  )}
                </button>
              );
            }

            return (
              <Link
                key={link.href}
                href={link.href}
                title={!showLabels ? link.label : undefined}
                className={[
                  "flex items-center rounded-lg text-sm font-medium transition-colors",
                  showLabels ? "gap-3 px-2 py-2.5 w-full" : "w-10 h-10 justify-center mx-auto",
                  active
                    ? "bg-indigo-600 text-white"
                    : "text-white/60 hover:text-white hover:bg-white/10",
                ].join(" ")}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {showLabels && (
                  <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                    {link.label}
                  </span>
                )}
              </Link>
            );
          })}

          <NotificationBell collapsed={!showLabels} />

          {/* Help link */}
          <Link
            href="/help"
            title={!showLabels ? "Help" : undefined}
            className={[
              "flex items-center rounded-lg text-sm font-medium transition-colors",
              showLabels ? "gap-3 px-2 py-2.5 w-full" : "w-10 h-10 justify-center mx-auto",
              isActive(pathname, "/help")
                ? "bg-indigo-600 text-white"
                : "text-white/60 hover:text-white hover:bg-white/10",
            ].join(" ")}
          >
            <HelpCircle className="h-5 w-5 shrink-0" />
            {showLabels && (
              <span className="whitespace-nowrap overflow-hidden text-ellipsis">Help</span>
            )}
          </Link>
        </nav>

        {/* User section */}
        <div
          className="shrink-0 border-t p-3 space-y-2.5"
          style={{ background: "#2a2a3e", borderColor: "rgba(255,255,255,0.08)" }}
        >
          <div className={`flex items-center gap-3 ${!showLabels ? "justify-center" : ""}`}>
            <div
              className={`flex items-center justify-center rounded-full shrink-0 text-white text-xs font-bold ${ROLE_AVATAR_BG[user.role]}`}
              style={{ width: 34, height: 34 }}
            >
              {initials}
            </div>
            {showLabels && (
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

          <button
              type="button"
              title={!showLabels ? "Sign out" : undefined}
              onClick={() => signOut({ callbackUrl: signOutCallbackUrl })}
              className={[
                "flex items-center gap-2 w-full rounded-lg px-2 py-1.5 text-xs font-medium",
                "text-white/50 hover:text-white hover:bg-white/10 transition-colors",
                !showLabels ? "justify-center" : "",
              ].join(" ")}
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {showLabels && <span>Sign out</span>}
            </button>
        </div>

        {/* Desktop collapse/expand toggle */}
        <button
          onClick={toggle}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden lg:flex items-center justify-center h-9 shrink-0 border-t text-white/30 hover:text-white hover:bg-white/5 transition-colors"
          style={{ borderColor: "rgba(255,255,255,0.08)" }}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>

        {/* Mobile close button */}
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden flex items-center justify-center gap-1 h-9 shrink-0 border-t text-white/40 hover:text-white hover:bg-white/5 transition-colors text-xs"
          style={{ borderColor: "rgba(255,255,255,0.08)" }}
        >
          <ChevronLeft className="h-4 w-4" />
          <span>Close</span>
        </button>
      </aside>

      {/* ── New Request type picker modal ─────────────────────────────── */}
      <NewRequestModal open={showNewRequestModal} onClose={() => setShowNewRequestModal(false)} />
    </>
  );
}
