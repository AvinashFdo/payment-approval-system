import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { redirect } from "next/navigation";
import { LoginButton } from "@/components/login-button";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const session = await getServerSession(authOptions);
  if (session?.user) redirect("/dashboard");

  const params = await searchParams;
  const error = params.error;

  const errorMessages: Record<string, string> = {
    "unauthorized-domain": "Your email domain is not authorised. Only @nexteducationgroup.com and @next.lk accounts are allowed.",
    "account-inactive": "Your account has been deactivated. Please contact your administrator.",
    "Configuration": "Authentication configuration error. Please contact your administrator.",
    "AccessDenied": "Access denied. Please use your company Microsoft account.",
    "OAuthCallback": "Authentication error. Please try again.",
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

          <LoginButton />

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
