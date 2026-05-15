import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getUserForEdit } from "@/lib/data/admin";
import { getSeniorUsers } from "@/lib/data/users";
import { getDepartments } from "@/lib/data/departments";
import { EditUserForm } from "./edit-user-form";
import { humanRole } from "@/lib/format";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function AdminUserEditPage({ params }: Props) {
  const session = await requireRole("ADMIN");
  const { user: adminUser } = session;
  const { id } = await params;

  const target = await getUserForEdit(id);
  if (!target) notFound();

  const [seniorUsers, departments] = await Promise.all([
    getSeniorUsers(),
    getDepartments(),
  ]);
  const lmChoices = seniorUsers
    .filter((u) => u.id !== id)
    .map((u) => ({ id: u.id, name: u.name }));

  return (
    <AppShell user={adminUser}>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        {/* Breadcrumb */}
        <div className="mb-6">
          <Link href="/admin/users" className="text-sm text-indigo-600 hover:text-indigo-800">
            ← User Management
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-gray-900">Edit User</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Update role, department, line manager, and account status.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Form */}
          <div className="col-span-1 lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>User Details</CardTitle>
              </CardHeader>
              <CardContent>
                <EditUserForm
                  userId={target.id}
                  name={target.name}
                  email={target.email}
                  role={target.role}
                  company={target.company}
                  department={target.department}
                  lineManagerId={target.lineManagerId}
                  status={target.status}
                  lineManagers={lmChoices}
                  departments={departments}
                />
              </CardContent>
            </Card>
          </div>

          {/* Info sidebar */}
          <div className="space-y-4">
            <Card>
              <CardHeader><CardTitle>About This User</CardTitle></CardHeader>
              <CardContent className="text-sm space-y-3">
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">User ID</p>
                  <p className="font-mono text-xs text-gray-700 break-all">{target.id}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Current Status</p>
                  <p className="font-medium text-gray-800">{target.status}</p>
                </div>
                <div>
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Current Role</p>
                  <p className="font-medium text-gray-800">{humanRole(target.role)}</p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Activation Guide</CardTitle></CardHeader>
              <CardContent className="text-xs text-gray-600 space-y-2">
                <p>To activate a new user:</p>
                <ol className="list-decimal list-inside space-y-1 text-gray-600">
                  <li>Set the correct <strong>Company</strong></li>
                  <li>Set the correct <strong>Role</strong></li>
                  <li>Set <strong>Department</strong></li>
                  <li>Set <strong>Line Manager</strong> (if EMPLOYEE)</li>
                  <li>Change <strong>Status</strong> to <span className="font-medium text-green-700">ACTIVE</span></li>
                  <li>Click <strong>Save Changes</strong></li>
                </ol>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
