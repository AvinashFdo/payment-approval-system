import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { getLineManagers, getFinanceTeamMembers, getExecUsers } from "@/lib/data/users";
import { getDepartments } from "@/lib/data/departments";
import { RequestForm } from "./request-form";

export default async function NewRequestPage() {
  const session = await requireActiveUser();
  const { user } = session;

  const isLM = user.role === "LINE_MANAGER";
  const isFD = user.role === "FINANCE_DIRECTOR";

  const [lineManagers, financeTeamMembers, execUsers, departments] = await Promise.all([
    getLineManagers(),
    isFD ? getFinanceTeamMembers() : Promise.resolve([]),
    isLM ? getExecUsers(user.company) : Promise.resolve([]),
    getDepartments(),
  ]);

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">New Payment Request</h1>
          <p className="text-gray-500 mt-1 text-sm">
            Fill in the details below and submit for approval.
          </p>
        </div>

        <RequestForm
          userRole={user.role}
          userDepartment={user.department ?? null}
          userLineManagerId={user.lineManagerId ?? null}
          userCompany={user.company ?? null}
          lineManagers={lineManagers}
          financeTeamMembers={financeTeamMembers}
          execUsers={execUsers}
          departments={departments}
          userName={user.name ?? user.email ?? ""}
        />
      </main>
    </AppShell>
  );
}
