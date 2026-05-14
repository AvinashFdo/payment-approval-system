import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { db } from "@/lib/db";
import { NotificationsClient } from "./notifications-client";

const PAGE_SIZE = 20;

export default async function NotificationsPage() {
  const { user } = await requireActiveUser();

  const [notifications, total, unreadCount] = await Promise.all([
    db.notification.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: PAGE_SIZE,
    }),
    db.notification.count({ where: { userId: user.id } }),
    db.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  return (
    <AppShell user={user}>
      <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <NotificationsClient
          initialNotifications={notifications.map((n) => ({
            ...n,
            createdAt: n.createdAt.toISOString(),
          }))}
          initialUnreadCount={unreadCount}
          initialHasMore={total > PAGE_SIZE}
        />
      </main>
    </AppShell>
  );
}
