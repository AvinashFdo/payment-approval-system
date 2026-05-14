"use server";

import { db } from "@/lib/db";
import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Company } from "@prisma/client";

const schema = z.object({
  role: z.enum(["EMPLOYEE", "LINE_MANAGER", "FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN", "CHAIRMAN", "CEO", "COO"]),
  department: z.string().optional(),
  lineManagerId: z.string().optional(),
  status: z.enum(["PENDING", "ACTIVE", "INACTIVE"]),
});

export type UpdateUserResult = { ok: true } | { ok: false; error: string };

export async function updateUser(
  userId: string,
  formData: FormData,
): Promise<UpdateUserResult> {
  const session = await auth();
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Unauthorized." };
  }

  const parsed = schema.safeParse({
    role: formData.get("role"),
    department: formData.get("department") || undefined,
    lineManagerId: formData.get("lineManagerId") || undefined,
    status: formData.get("status"),
  });

  if (!parsed.success) {
    return { ok: false, error: "Invalid input." };
  }

  const { role, department, lineManagerId, status } = parsed.data;

  const targetUser = await db.user.findUnique({ where: { id: userId }, select: { company: true } });
  if (!targetUser) return { ok: false, error: "User not found." };

  await db.user.update({
    where: { id: userId },
    data: {
      role,
      status,
      department: department ?? null,
      lineManagerId: lineManagerId ?? null,
    },
  });

  if (department) {
    await db.department.upsert({
      where: { name: department },
      update: {},
      create: { name: department, company: targetUser.company as Company },
    });
  }

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
  return { ok: true };
}
