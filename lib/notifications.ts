import { db } from "@/lib/db";

export async function createNotification(
  userId: string,
  title: string,
  message: string,
  requestId?: string,
  link?: string,
): Promise<void> {
  try {
    await db.notification.create({
      data: { userId, title, message, requestId: requestId ?? null, link: link ?? null },
    });
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}

export async function createNotificationForMany(
  userIds: string[],
  title: string,
  message: string,
  requestId?: string,
  link?: string,
): Promise<void> {
  if (userIds.length === 0) return;
  try {
    await db.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        title,
        message,
        requestId: requestId ?? null,
        link: link ?? null,
      })),
    });
  } catch (err) {
    console.error("Failed to create notifications:", err);
  }
}
