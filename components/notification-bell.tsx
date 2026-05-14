"use client";

import { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { Bell } from "lucide-react";

interface Props {
  collapsed: boolean;
}

export function NotificationBell({ collapsed }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    async function fetchCount() {
      try {
        const res = await fetch("/api/notifications?page=1");
        if (!res.ok) return;
        const data = (await res.json()) as { unreadCount: number };
        setUnreadCount(data.unreadCount);
      } catch {
        // silent fail
      }
    }
    void fetchCount();
    const interval = setInterval(fetchCount, 30000);
    return () => clearInterval(interval);
  }, []);

  const active = pathname === "/notifications";
  const badge = unreadCount > 9 ? "9+" : String(unreadCount);

  return (
    <button
      aria-label="Notifications"
      title="Notifications"
      onClick={() => router.push("/notifications")}
      className={`flex items-center rounded-lg text-sm font-medium transition-colors mt-2 ${
        active
          ? "bg-indigo-600 text-white"
          : "text-white/60 hover:text-white hover:bg-white/10"
      } ${collapsed ? "w-10 h-10 justify-center mx-auto" : "gap-3 px-2 py-2.5 w-full"}`}
    >
      <span className="relative shrink-0">
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span
            className="absolute -top-1.5 -right-1.5 flex items-center justify-center rounded-full bg-red-500 text-white font-bold leading-none"
            style={{ fontSize: 9, minWidth: 16, height: 16, padding: "0 3px" }}
          >
            {badge}
          </span>
        )}
      </span>
      {!collapsed && (
        <>
          <span className="whitespace-nowrap overflow-hidden text-ellipsis flex-1 text-left">
            Notifications
          </span>
          {unreadCount > 0 && (
            <span
              className="ml-auto shrink-0 flex items-center justify-center rounded-full bg-red-500 text-white font-bold leading-none"
              style={{ fontSize: 9, minWidth: 18, height: 18, padding: "0 4px" }}
            >
              {badge}
            </span>
          )}
        </>
      )}
    </button>
  );
}
