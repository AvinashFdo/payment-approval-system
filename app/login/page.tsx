import { auth, signIn } from "@/auth";
import { redirect } from "next/navigation";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  const params = await searchParams;
  const error = params.error;

  const errorMessages: Record<string, string> = {
    "unauthorized-domain": "Your email domain is not authorised. Only @nexteducationgroup.com and @next.lk accounts are allowed.",
    "account-inactive": "Your account has been deactivated. Please contact your administrator.",
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 to-indigo-950">
      <div className="w-full max-w-sm px-4">
        <div className="bg-white rounded-2xl shadow-2xl p-6 sm:p-10">
          {/* Logo */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-indigo-600 mb-5 shadow-lg">
              <svg className="w-9 h-9 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
              </svg>
            </div>
            <h1 className="text-xl font-bold text-gray-900 leading-tight">Payment Management</h1>
            <p className="text-sm text-gray-400 mt-1">NEXT Education Group &amp; NEXT Campus</p>
          </div>

          {error && (
            <div className="mb-6 p-3.5 rounded-xl bg-red-50 border border-red-100">
              <p className="text-sm text-red-700">
                {errorMessages[error] ?? "An error occurred. Please try again."}
              </p>
            </div>
          )}

          <form
            action={async () => {
              "use server";
              await signIn("microsoft-entra-id", { redirectTo: "/dashboard" });
            }}
          >
            <button
              type="submit"
              className="flex items-center justify-center gap-3 w-full h-11 rounded-xl border border-gray-200 bg-white text-sm font-medium text-gray-700 shadow-sm hover:shadow-md hover:border-gray-300 transition-all"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 21 21" fill="none">
                <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
              </svg>
              Continue with Microsoft
            </button>
          </form>

          <p className="text-center text-xs text-gray-400 mt-5">
            Use your @nexteducationgroup.com or @next.lk account
          </p>
        </div>

        <p className="text-center text-xs text-white/30 mt-6 tracking-wide">
          Secure &nbsp;•&nbsp; Encrypted &nbsp;•&nbsp; Compliant
        </p>
      </div>
    </div>
  );
}
