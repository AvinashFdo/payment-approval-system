import { auth } from "@/auth";
import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";

export async function requireAuth() {
  const session = await auth();
  if (!session?.user) redirect("/login");
  return session;
}

export async function requireActiveUser() {
  const session = await requireAuth();
  if (session.user.status === "PENDING") redirect("/pending-activation");
  if (session.user.status === "INACTIVE") redirect("/login?error=account-inactive");
  return session;
}

export async function requireRole(...roles: Role[]) {
  const session = await requireActiveUser();
  if (!roles.includes(session.user.role)) redirect("/requests/my");
  return session;
}
