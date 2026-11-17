import NextAuth, { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import CredentialsProvider from "next-auth/providers/credentials";
import { db } from "@/lib/db";
import { UserStatus } from "@prisma/client";
import type { Role, Company } from "@prisma/client";
import { refreshTokenUser } from "@/lib/auth-refresh";

// LOCAL DEMO ONLY. This must be false in every deployed environment.
// Both conditions are required and ENABLE_DEV_LOGIN lives ONLY in .env.local.
export const DEV_LOGIN_ENABLED =
  process.env.NODE_ENV === "development" && process.env.ENABLE_DEV_LOGIN === "true";

// Dev-only Credentials provider: passwordless sign-in as a pre-seeded @demo.local
// account. Included in the providers array ONLY when DEV_LOGIN_ENABLED is true, so
// production's provider set is exactly Azure AD (no behavioural change).
const devCredentialsProvider = CredentialsProvider({
  id: "credentials",
  name: "Demo Login",
  credentials: { email: { label: "Email", type: "text" } },
  async authorize(credentials) {
    if (!DEV_LOGIN_ENABLED) return null; // defence in depth
    const email = credentials?.email?.toLowerCase().trim();
    // Restrict to demo accounts — can never impersonate a real user, even locally
    if (!email || !email.endsWith("@demo.local")) return null;

    const user = await db.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, status: true },
    });
    if (!user || user.status !== UserStatus.ACTIVE) return null;

    return { id: user.id, email: user.email, name: user.name };
  },
});

export const authOptions: NextAuthOptions = {
  // No PrismaAdapter — using JWT strategy, users managed manually in signIn callback
  providers: [
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!, // set to "common" in Amplify console
      allowDangerousEmailAccountLinking: true,
    }),
    // Dev demo login — absent entirely in production
    ...(DEV_LOGIN_ENABLED ? [devCredentialsProvider] : []),
  ],
  session: { strategy: "jwt" },
  secret: process.env.NEXTAUTH_SECRET,
  pages: {
    signIn: "/login",
    error: "/login",
  },
  logger: {
    error(code, metadata) {
      console.error("[AUTH ERROR]", code, metadata);
    },
    warn(code) {
      console.warn("[AUTH WARN]", code);
    },
  },
  callbacks: {
    async signIn({ user }) {
      if (!user.email) {
        console.error("[AUTH] signIn rejected: no email on user object");
        return false;
      }

      try {
        const existing = await db.user.findUnique({
          where: { email: user.email },
          select: { status: true },
        });

        // Only pre-created ACTIVE users may sign in
        if (!existing || existing.status !== UserStatus.ACTIVE) {
          return false;
        }

        return true;
      } catch (err) {
        console.error("[AUTH] signIn callback threw an error:", err);
        return false;
      }
    },

    // Runs on every getServerSession() call. Re-checks the user in the database at most once per
    // 60 seconds per server instance (in-memory cache, see lib/auth-refresh.ts), so status, role,
    // company, department and Line Manager changes apply within about a minute. A missing or
    // non-ACTIVE user makes this throw, which NextAuth turns into an empty session (null).
    async jwt({ token, trigger }) {
      await refreshTokenUser(token, trigger, {
        load: (where) =>
          db.user.findUnique({
            where,
            select: {
              id: true,
              role: true,
              company: true,
              status: true,
              department: true,
              lineManagerId: true,
            },
          }),
      });
      return token;
    },

    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
        session.user.company = (token.company ?? null) as Company | null;
        session.user.status = token.status as UserStatus;
        session.user.department = token.department as string | undefined;
        session.user.lineManagerId = token.lineManagerId as string | undefined;
      }
      return session;
    },
  },
};

export default NextAuth(authOptions);
