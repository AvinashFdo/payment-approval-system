"use server";

import { redirect } from "next/navigation";

// In NextAuth v4, sign-out is handled client-side via signOut() from "next-auth/react".
// This server action is kept as a fallback redirect to the NextAuth signout endpoint.
export async function signOutAction() {
  redirect("/api/auth/signout?callbackUrl=/login");
}
