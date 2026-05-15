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
      <div className="flex-1 overflow-y-auto p-8" style={{ background: "#f8fafc" }}>
        {children}
      </div>
    </div>
  );
}
