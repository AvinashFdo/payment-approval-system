"use client";

import { signIn, signOut } from "next-auth/react";

interface DemoAccount { email: string; label: string; role: string }
interface Group { title: string; accounts: DemoAccount[] }

const GROUPS: Group[] = [
  {
    title: "NEXT Education Group (NEG)",
    accounts: [
      { email: "demo.employee.neg@demo.local", label: "Employee (NEG)", role: "EMPLOYEE" },
      { email: "demo.lm.neg@demo.local",        label: "Line Manager (NEG)", role: "LINE_MANAGER" },
      { email: "demo.ceo@demo.local",           label: "CEO", role: "CEO" },
      { email: "demo.finance1.neg@demo.local",  label: "Finance Team 1 (NEG)", role: "FINANCE_TEAM" },
      { email: "demo.finance2.neg@demo.local",  label: "Finance Team 2 (NEG)", role: "FINANCE_TEAM" },
    ],
  },
  {
    title: "NEXT Campus (NC)",
    accounts: [
      { email: "demo.employee.nc@demo.local", label: "Employee (NC)", role: "EMPLOYEE" },
      { email: "demo.lm.nc@demo.local",        label: "Line Manager (NC)", role: "LINE_MANAGER" },
      { email: "demo.coo@demo.local",          label: "COO", role: "COO" },
      { email: "demo.finance1.nc@demo.local",  label: "Finance Team 1 (NC)", role: "FINANCE_TEAM" },
      { email: "demo.finance2.nc@demo.local",  label: "Finance Team 2 (NC)", role: "FINANCE_TEAM" },
    ],
  },
  {
    title: "Global",
    accounts: [
      { email: "demo.fd@demo.local", label: "Finance Director", role: "FINANCE_DIRECTOR" },
      { email: "demo.md@demo.local", label: "Managing Director", role: "CHAIRMAN" },
    ],
  },
  {
    title: "DXB Operations (Faculty Payments)",
    accounts: [
      { email: "demo.employee.dxb@demo.local", label: "Employee (DXB)", role: "EMPLOYEE" },
      { email: "demo.lm.dxb@demo.local",        label: "Line Manager (DXB)", role: "LINE_MANAGER" },
      { email: "demo.hoa.dxb@demo.local",       label: "Head of Academics (DXB)", role: "HEAD_OF_ACADEMICS" },
    ],
  },
];

interface Props {
  currentUser: { name?: string | null; email?: string | null; role?: string | null } | null;
}

export function DevLoginClient({ currentUser }: Props) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      {/* Unmistakable local-only banner */}
      <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-center">
        <p className="text-sm font-semibold text-amber-800">
          LOCAL DEMO MODE - not available in production
        </p>
      </div>

      <h1 className="text-2xl font-bold text-gray-900">Demo Login (local only)</h1>
      <p className="mt-1 text-sm text-gray-500">
        One-click sign-in as a pre-seeded demo account. For showcasing the system on localhost.
      </p>

      {/* Current session + sign out */}
      {currentUser ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3">
          <div className="text-sm">
            <span className="text-gray-500">Currently signed in as </span>
            <span className="font-medium text-gray-900">{currentUser.name ?? currentUser.email}</span>
            {currentUser.role && <span className="text-gray-400"> · {currentUser.role}</span>}
          </div>
          <button
            onClick={() => signOut({ callbackUrl: "/dev-login" })}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Sign out
          </button>
        </div>
      ) : (
        <div className="mt-5 rounded-lg border border-gray-100 bg-gray-50 px-4 py-3 text-sm text-gray-500">
          Not signed in. Pick a demo account below.
        </div>
      )}

      <div className="mt-8 space-y-8">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">{group.title}</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {group.accounts.map((a) => (
                <button
                  key={a.email}
                  onClick={() => signIn("credentials", { email: a.email, callbackUrl: "/" })}
                  className="flex flex-col items-start rounded-lg border border-gray-200 bg-white px-4 py-3 text-left transition-colors hover:border-indigo-400 hover:bg-indigo-50/40"
                >
                  <span className="text-sm font-semibold text-gray-900">{a.label}</span>
                  <span className="mt-0.5 font-mono text-xs text-gray-400">{a.email}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
