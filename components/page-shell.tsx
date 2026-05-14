import { AppShell } from "@/components/app-shell";
import type { Role } from "@prisma/client";

interface PageShellProps {
  title: string;
  description?: string;
  currentPath?: string;
  user: {
    name?: string | null;
    email?: string | null;
    role: Role;
    company: string;
  };
  children?: React.ReactNode;
}

export function PageShell({ title, description, user, children }: PageShellProps) {
  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
          {description && <p className="text-gray-500 mt-1 text-sm">{description}</p>}
        </div>

        {children ?? (
          <div className="bg-white border border-dashed border-gray-300 rounded-xl p-12 text-center">
            <p className="text-gray-400 text-sm">
              Placeholder — real UI coming in Phase 2
            </p>
          </div>
        )}
      </main>
    </AppShell>
  );
}
