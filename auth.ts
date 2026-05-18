import NextAuth, { NextAuthOptions } from "next-auth";
import AzureADProvider from "next-auth/providers/azure-ad";
import { db } from "@/lib/db";
import { UserStatus } from "@prisma/client";
import type { Role, Company } from "@prisma/client";
import { sendEmail } from "@/lib/email";
import { newUserPendingToAdmin } from "@/lib/email-templates";
import { createNotificationForMany } from "@/lib/notifications";

export const authOptions: NextAuthOptions = {
  // No PrismaAdapter — using JWT strategy, users managed manually in signIn callback
  providers: [
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!, // set to "common" in Amplify console
      allowDangerousEmailAccountLinking: true,
    }),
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
    async signIn({ user, account }) {
      console.log("[AUTH] signIn callback fired", {
        email: user.email,
        provider: account?.provider,
      });

      if (!user.email) {
        console.error("[AUTH] signIn rejected: no email on user object");
        return false;
      }

      try {
        const existing = await db.user.findUnique({
          where: { email: user.email },
        });

        console.log("[AUTH] DB lookup result:", existing ? "user exists" : "new user");

        if (!existing) {
          const newUser = await db.user.create({
            data: {
              email: user.email,
              name: user.name ?? user.email,
              status: UserStatus.PENDING,
            },
          });

          console.log("[AUTH] New user created:", newUser.id);

          // Notify admin of pending activation — non-blocking
          try {
            const adminEmail = process.env.ADMIN_EMAIL;
            const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
            if (adminEmail) {
              await sendEmail(
                adminEmail,
                `New user pending activation: ${newUser.name}`,
                newUserPendingToAdmin(
                  newUser.name,
                  newUser.email,
                  `${appUrl}/admin/users/${newUser.id}`
                )
              );
            }
            const admins = await db.user.findMany({
              where: { role: "ADMIN", status: "ACTIVE" },
              select: { id: true },
            });
            await createNotificationForMany(
              admins.map((u) => u.id),
              "New User Pending Activation",
              `${newUser.name} (${newUser.email}) has signed in for the first time and needs activation`
            );
          } catch (emailError) {
            console.error("[AUTH] Email notification failed:", emailError);
          }
        }

        console.log("[AUTH] signIn returning true for", user.email);
        return true;
      } catch (err) {
        console.error("[AUTH] signIn callback threw an error:", err);
        return false;
      }
    },

    async jwt({ token, trigger }) {
      // Load user data from DB on first sign-in or when role is not yet set
      if (token.email && (trigger === "signIn" || trigger === "update" || !token.role)) {
        const dbUser = await db.user.findUnique({
          where: { email: token.email },
          select: {
            id: true,
            role: true,
            company: true,
            status: true,
            department: true,
            lineManagerId: true,
          },
        });

        if (dbUser) {
          token.id = dbUser.id;
          token.role = dbUser.role;
          token.company = dbUser.company ?? undefined;
          token.status = dbUser.status;
          token.department = dbUser.department ?? undefined;
          token.lineManagerId = dbUser.lineManagerId ?? undefined;
        }
      }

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
