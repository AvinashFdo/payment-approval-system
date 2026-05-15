import { Sidebar } from "@/components/sidebar";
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
    <div className="flex h-screen overflow-hidden">
      <Sidebar user={user} />
      {/* On mobile, sidebar is fixed/overlay so the main area takes full width */}
      <div className="flex-1 overflow-y-auto pt-14 lg:pt-0 p-4 lg:p-8" style={{ background: "#f8fafc" }}>
        {children}
      </div>
    </div>
  );
}
