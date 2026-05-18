"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Company } from "@prisma/client";

const schema = z.object({
  role: z.enum(["EMPLOYEE", "LINE_MANAGER", "FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN", "CHAIRMAN", "CEO", "COO"]),
  company: z.enum(["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"]).optional(),
  department: z.string().optional(),
  lineManagerId: z.string().optional(),
  status: z.enum(["PENDING", "ACTIVE", "INACTIVE"]),
});

export type UpdateUserResult = { ok: true } | { ok: false; error: string };

export async function updateUser(
  userId: string,
  formData: FormData,
): Promise<UpdateUserResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Unauthorized." };
  }

  const parsed = schema.safeParse({
    role: formData.get("role"),
    company: formData.get("company") || undefined,
    department: formData.get("department") || undefined,
    lineManagerId: formData.get("lineManagerId") || undefined,
    status: formData.get("status"),
  });

  if (!parsed.success) {
    return { ok: false, error: "Invalid input." };
  }

  const { role, company, department, lineManagerId, status } = parsed.data;

  // Fetch current user record
  const targetUser = await db.user.findUnique({
    where: { id: userId },
    select: { company: true },
  });
  if (!targetUser) return { ok: false, error: "User not found." };

  // Company must be set before activating a user
  const effectiveCompany = company ?? targetUser.company;
  if (status === "ACTIVE" && !effectiveCompany) {
    return { ok: false, error: "Company must be assigned before activating this user." };
  }

  await db.user.update({
    where: { id: userId },
    data: {
      role,
      status,
      ...(company !== undefined ? { company } : {}),
      department: department ?? null,
      lineManagerId: lineManagerId ?? null,
    },
  });

  // Upsert department record (only if we have a company to associate it with)
  if (department && effectiveCompany) {
    await db.department.upsert({
      where: { name: department },
      update: {},
      create: { name: department, company: effectiveCompany as Company },
    });
  }

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);
  return { ok: true };
}
