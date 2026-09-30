import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

export default withAuth(
  function middleware() {
    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token }) => !!token,
    },
    pages: {
      signIn: "/login",
    },
  }
);

export const config = {
  matcher: [
    // dev-login is public route-wise; the page itself 404s unless dev-login is enabled.
    // api/cron is excluded the same way as api/auth - it authenticates itself via its own
    // CRON_SECRET bearer-token check (see app/api/cron/reminders/route.ts), not a session,
    // since its only caller is an external scheduler with no user session to present.
    "/((?!api/auth|api/cron|login|dev-login|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
