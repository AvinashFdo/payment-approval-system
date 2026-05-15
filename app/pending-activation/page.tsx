import { auth, signOut } from "@/auth";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";

export default async function PendingActivationPage() {
  const session = await auth();

  if (!session?.user) redirect("/login");

  // Active users should not see this page
  if (session.user.status === "ACTIVE") redirect("/dashboard");

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 sm:p-10 text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-amber-100 mb-4">
            <svg className="w-8 h-8 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>

          <h1 className="text-2xl font-bold text-gray-900 mb-2">Account Pending Activation</h1>
          <p className="text-gray-500 mb-2">
            Welcome, <span className="font-medium text-gray-700">{session.user.name}</span>.
          </p>
          <p className="text-gray-500 text-sm mb-8">
            Your account is pending activation. An administrator will assign your role, company,
            and department before you can access the system.
          </p>

          <div className="p-4 bg-blue-50 rounded-lg text-left mb-8">
            <p className="text-sm text-blue-700 font-medium mb-1">What happens next?</p>
            <ul className="text-sm text-blue-600 space-y-1 list-disc list-inside">
              <li>Your IT administrator reviews your account</li>
              <li>They assign your company, role, and department</li>
              <li>You receive an email confirmation</li>
              <li>You can then sign in and use the system</li>
            </ul>
          </div>

          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/login" });
            }}
          >
            <Button type="submit" variant="outline" className="w-full">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
