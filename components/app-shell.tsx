import { Sidebar } from "@/components/sidebar";
import { DEV_LOGIN_ENABLED } from "@/auth";
import type { Role } from "@prisma/client";

interface AppShellProps {
  user: {
    name?: string | null;
    email?: string | null;
    role: Role;
    company?: string | null;
  };
  children: React.ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  return (
    <div style={{ background: "#f8fafc" }}>
      {/* Sidebar is always position:fixed - see sidebar.tsx */}
      <Sidebar user={user} devLoginEnabled={DEV_LOGIN_ENABLED} />
      {/*
        Content shifts right by --sidebar-w (set by Sidebar via JS, seeded by
        CSS media query in globals.css). Body scroll is used instead of an
        overflow-y-auto container so there is no phantom scroll height.
        pt-14 clears the fixed mobile hamburger button; lg:pt-0 removes it
        on desktop where the button is hidden.
      */}
      <div
        className="pt-14 lg:pt-0 px-4 lg:px-8 min-h-screen"
        style={{
          marginLeft: "var(--sidebar-w, 0px)",
          transition: "margin-left 300ms cubic-bezier(0.4,0,0.2,1)",
        }}
      >
        {children}
      </div>
    </div>
  );
}
