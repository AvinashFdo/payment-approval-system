import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

// Edge-safe auth: reads the JWT session cookie, never touches Prisma.
// Role/status guards live in page and layout server components.
export const { auth: middleware } = NextAuth(authConfig);

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
