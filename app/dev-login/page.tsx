import { notFound } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions, DEV_LOGIN_ENABLED } from "@/auth";
import { DevLoginClient } from "./dev-login-client";

// LOCAL DEMO ONLY. In production (or without ENABLE_DEV_LOGIN) this route 404s.
export default async function DevLoginPage() {
  if (!DEV_LOGIN_ENABLED) notFound();

  const session = await getServerSession(authOptions);
  const currentUser = session?.user
    ? { name: session.user.name, email: session.user.email, role: session.user.role }
    : null;

  return (
    <main className="min-h-screen bg-gray-50">
      <DevLoginClient currentUser={currentUser} />
    </main>
  );
}
