import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { db } from "@/lib/db";
import { authConfig } from "@/auth.config";
import { UserStatus } from "@prisma/client";
import type { Role, Company } from "@prisma/client";
import { sendEmail } from "@/lib/email";
import { newUserPendingToAdmin } from "@/lib/email-templates";
import { createNotificationForMany } from "@/lib/notifications";

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET,
  logger: {
    error: (code, ...message) => {
      console.error("[AUTH ERROR]", code, message);
    },
    warn: (code) => {
      console.warn("[AUTH WARN]", code);
    },
  },
  adapter: PrismaAdapter(db),
  session: {
    // JWT strategy: session is a signed cookie — no DB read needed in middleware.
    // The Prisma adapter is still used for User/Account management.
    strategy: "jwt",
  },
  callbacks: {
    ...authConfig.callbacks,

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
        // Any Microsoft 365 authenticated user is allowed in — they land on
        // /pending-activation until Admin assigns their company, role, and department.

        if (account?.provider === "microsoft-entra-id") {
          const existing = await db.user.findUnique({
            where: { email: user.email },
          });

          console.log("[AUTH] DB lookup result:", existing ? "user exists" : "new user");

          if (!existing) {
            const newUser = await db.user.create({
              data: {
                email: user.email,
                name: user.name ?? user.email,
                // company is not auto-detected — Admin assigns it during activation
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
              // In-app notifications for all ADMIN users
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
        }

        console.log("[AUTH] signIn returning true for", user.email);
        return true;
      } catch (err) {
        console.error("[AUTH] signIn callback threw an error:", err);
        return false;
      }
    },

    async jwt({ token, trigger }) {
      // Refresh role/status from DB on first sign-in or explicit update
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
});
