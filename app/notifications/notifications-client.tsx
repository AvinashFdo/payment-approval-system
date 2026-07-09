"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle,
  XCircle,
  Clock,
  Bell,
  UserCheck,
  CreditCard,
} from "lucide-react";

interface Notification {
  id: string;
  title: string;
  message: string;
  requestId: string | null;
  link?: string | null;
  read: boolean;
  createdAt: string;
}

interface Props {
  initialNotifications: Notification[];
  initialUnreadCount: number;
  initialHasMore: boolean;
}

function getNotificationIcon(title: string) {
  const t = title.toLowerCase();
  if (t.includes("completed")) {
    return { Icon: CheckCircle, color: "text-green-500", bg: "bg-green-50" };
  }
  if (t.includes("rejected")) {
    return { Icon: XCircle, color: "text-red-500", bg: "bg-red-50" };
  }
  if (t.includes("approved")) {
    return { Icon: CheckCircle, color: "text-purple-500", bg: "bg-purple-50" };
  }
  if (t.includes("payment")) {
    return { Icon: CreditCard, color: "text-orange-500", bg: "bg-orange-50" };
  }
  if (t.includes("pending") || t.includes("awaiting") || t.includes("review")) {
    return { Icon: Clock, color: "text-blue-500", bg: "bg-blue-50" };
  }
  if (t.includes("activation") || t.includes("activated") || t.includes("user")) {
    return { Icon: UserCheck, color: "text-amber-500", bg: "bg-amber-50" };
  }
  return { Icon: Bell, color: "text-indigo-500", bg: "bg-indigo-50" };
}

function formatNotificationTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const mins = Math.floor(diff / 60000);

  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;

  const timeStr = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterdayStart = new Date(todayStart.getTime() - 86400000);
  const weekStart = new Date(todayStart.getTime() - 6 * 86400000);

  if (date >= todayStart) return `Today at ${timeStr}`;
  if (date >= yesterdayStart) return `Yesterday at ${timeStr}`;
  if (date >= weekStart) {
    const dayName = date.toLocaleDateString("en-US", { weekday: "long" });
    return `${dayName} at ${timeStr}`;
  }
  return (
    date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
    ` at ${timeStr}`
  );
}

function getDateGroup(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterdayStart = new Date(todayStart.getTime() - 86400000);
  const weekStart = new Date(todayStart.getTime() - 6 * 86400000);

  if (date >= todayStart) return "Today";
  if (date >= yesterdayStart) return "Yesterday";
  if (date >= weekStart) return "This Week";
  return "Older";
}

const GROUP_ORDER = ["Today", "Yesterday", "This Week", "Older"];

export function NotificationsClient({
  initialNotifications,
  initialUnreadCount,
  initialHasMore,
}: Props) {
  const router = useRouter();
  const [notifications, setNotifications] = useState(initialNotifications);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  const loadMore = useCallback(async () => {
    setLoading(true);
    try {
      const nextPage = page + 1;
      const res = await fetch(`/api/notifications?page=${nextPage}`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications: Notification[];
        hasMore: boolean;
      };
      setNotifications((prev) => [...prev, ...data.notifications]);
      setHasMore(data.hasMore);
      setPage(nextPage);
    } finally {
      setLoading(false);
    }
  }, [page]);

  async function handleMarkAllRead() {
    await fetch("/api/notifications/read-all", { method: "PATCH" });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  }

  async function handleClickNotification(n: Notification) {
    if (!n.read) {
      await fetch(`/api/notifications/${n.id}`, { method: "PATCH" });
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      router.refresh();
    }
    const dest = n.link ?? (n.requestId ? `/requests/${n.requestId}` : null);
    if (dest) router.push(dest);
  }

  // Group notifications by date
  const groups: Record<string, Notification[]> = {};
  for (const n of notifications) {
    const group = getDateGroup(n.createdAt);
    if (!groups[group]) groups[group] = [];
    groups[group].push(n);
  }

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Notifications</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {unreadCount > 0
              ? `${unreadCount} unread notification${unreadCount !== 1 ? "s" : ""}`
              : "You're all caught up"}
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            onClick={handleMarkAllRead}
            className="text-sm font-medium text-indigo-600 hover:text-indigo-800 transition-colors shrink-0"
          >
            Mark all as read
          </button>
        )}
      </div>

      {/* Empty state */}
      {notifications.length === 0 && (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mb-4">
            <Bell className="h-8 w-8 text-gray-300" />
          </div>
          <h3 className="text-sm font-semibold text-gray-700">
            You&apos;re all caught up
          </h3>
          <p className="text-sm text-gray-400 mt-1">No notifications yet</p>
        </div>
      )}

      {/* Grouped notification list */}
      {GROUP_ORDER.filter((g) => groups[g]).map((group) => (
        <div key={group}>
          <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2 px-1">
            {group}
          </h2>
          <div className="space-y-1.5">
            {groups[group].map((n) => {
              const { Icon, color, bg } = getNotificationIcon(n.title);
              return (
                <button
                  key={n.id}
                  onClick={() => handleClickNotification(n)}
                  className={`w-full text-left flex items-start gap-3 p-4 min-h-[64px] rounded-xl border transition-all hover:shadow-sm ${
                    n.read
                      ? "bg-white border-gray-100 hover:border-gray-200"
                      : "bg-indigo-50/60 border-indigo-100 hover:border-indigo-200"
                  }`}
                >
                  {/* Unread dot */}
                  <div className="flex items-center pt-2 shrink-0 w-2">
                    {!n.read && (
                      <div className="w-2 h-2 rounded-full bg-indigo-500" />
                    )}
                  </div>

                  {/* Type icon */}
                  <div
                    className={`flex items-center justify-center w-9 h-9 rounded-full shrink-0 ${bg}`}
                  >
                    <Icon className={`h-5 w-5 ${color}`} />
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm font-semibold leading-tight ${
                        n.read ? "text-gray-700" : "text-gray-900"
                      }`}
                    >
                      {n.title}
                    </p>
                    <p className="text-sm text-gray-500 mt-0.5 leading-snug line-clamp-2">
                      {n.message}
                    </p>
                    <p className="text-xs text-gray-400 mt-1.5">
                      {formatNotificationTime(n.createdAt)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}

      {/* Load more */}
      {hasMore && (
        <div className="pt-2 text-center">
          <button
            onClick={loadMore}
            disabled={loading}
            className="px-5 py-2 text-sm font-medium text-indigo-600 border border-indigo-200 rounded-lg hover:bg-indigo-50 disabled:opacity-50 transition-colors"
          >
            {loading ? "Loading..." : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}
