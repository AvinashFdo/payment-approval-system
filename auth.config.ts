import type { NextAuthConfig } from "next-auth";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";

const PUBLIC_PATHS = ["/login", "/pending-activation"];

export const authConfig = {
  trustHost: true,
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  providers: [
    MicrosoftEntraID({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      allowDangerousEmailAccountLinking: true,
    }),
  ],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const { pathname } = nextUrl;

      // Always allow NextAuth API routes and public pages
      if (pathname.startsWith("/api/auth")) return true;
      if (PUBLIC_PATHS.some((p) => pathname === p)) return true;

      // Everything else requires a session — no DB involved here.
      // Role/status guards live in individual page components.
      return !!auth?.user;
    },
  },
} satisfies NextAuthConfig;
