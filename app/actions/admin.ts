"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createNotification } from "@/lib/notifications";

const schema = z.object({
  name:  z.string().min(1, "Name is required"),
  email: z.string().email("Invalid email address"),
  role: z.enum(["EMPLOYEE", "LINE_MANAGER", "FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN", "CHAIRMAN", "CEO", "COO", "HEAD_OF_ACADEMICS"]),
  company: z.enum(["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"]).optional(),
  department: z.string().optional(),
  lineManagerId: z.string().optional(),
  status: z.enum(["PENDING", "ACTIVE", "INACTIVE"]),
  isSpvSeniorContact: z.boolean().optional(),
  skipsLineManagerReview: z.boolean().optional(),
  canEditCardStatements: z.boolean().optional(),
});

export type UpdateUserResult = { ok: true; warning?: string } | { ok: false; error: string };

export async function updateUser(
  userId: string,
  formData: FormData,
): Promise<UpdateUserResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Unauthorized." };
  }

  const parsed = schema.safeParse({
    name:  formData.get("name"),
    email: (formData.get("email") as string | null)?.trim().toLowerCase(),
    role: formData.get("role"),
    company: formData.get("company") || undefined,
    department: formData.get("department") || undefined,
    lineManagerId: formData.get("lineManagerId") || undefined,
    status: formData.get("status"),
    isSpvSeniorContact: formData.get("isSpvSeniorContact") === "true",
    skipsLineManagerReview: formData.get("skipsLineManagerReview") === "true",
    canEditCardStatements: formData.get("canEditCardStatements") === "true",
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const { name, email, role, department, lineManagerId, status, isSpvSeniorContact, skipsLineManagerReview, canEditCardStatements } = parsed.data;

  // Duplicate email check — only fail if the email belongs to a different user
  const emailConflict = await db.user.findFirst({
    where: { email, NOT: { id: userId } },
    select: { id: true },
  });
  if (emailConflict) {
    return { ok: false, error: "This email is already in use by another account." };
  }

  // FINANCE_DIRECTOR and CHAIRMAN are global roles - company is always null
  const GLOBAL_ROLES = ["FINANCE_DIRECTOR", "CHAIRMAN"] as const;
  const isGlobalRole = GLOBAL_ROLES.includes(role as typeof GLOBAL_ROLES[number]);
  const company = isGlobalRole ? undefined : parsed.data.company;

  // Fetch current user record to detect status change
  const targetUser = await db.user.findUnique({
    where: { id: userId },
    select: { status: true, company: true },
  });
  if (!targetUser) return { ok: false, error: "User not found." };

  const wasInactive = targetUser.status === "PENDING" || targetUser.status === "INACTIVE";
  const isBeingActivated = wasInactive && status === "ACTIVE";

  // Company must be set before activating a user (global roles are exempt)
  const effectiveCompany = isGlobalRole ? null : (company ?? targetUser.company);
  if (status === "ACTIVE" && !isGlobalRole && !effectiveCompany) {
    return { ok: false, error: "Company must be assigned before activating this user." };
  }

  const updatedUser = await db.user.update({
    where: { id: userId },
    data: {
      name,
      email,
      role,
      status,
      // Global roles (FD, Chairman) always get null company; others use submitted value
      company: isGlobalRole ? null : (company ?? null),
      department: department ?? null,
      lineManagerId: lineManagerId ?? null,
      isSpvSeniorContact: isSpvSeniorContact ?? false,
      // Only meaningful for EMPLOYEE (rare direct-to-executive reports, e.g. an exec's PA) and
      // HEAD_OF_ACADEMICS (same direct-to-executive scenario, for Faculty Payments' Head of
      // Academics) - reset to false for any other role so the flag can't linger unseen after a
      // role change.
      skipsLineManagerReview: role === "EMPLOYEE" || role === "HEAD_OF_ACADEMICS" ? (skipsLineManagerReview ?? false) : false,
      // Only meaningful for FINANCE_TEAM (may propose credit card statement adjustments, which the
      // Finance Director approves). Cleared on any other role so it cannot linger after a role change.
      canEditCardStatements: role === "FINANCE_TEAM" ? (canEditCardStatements ?? false) : false,
    },
    select: { id: true, name: true, email: true, role: true },
  });

  revalidatePath("/admin/users");
  revalidatePath(`/admin/users/${userId}`);

  // Soft warning: flag (don't block) if another FT member in this company is already the SPV senior contact
  let warning: string | undefined;
  if (isSpvSeniorContact && role === "FINANCE_TEAM" && effectiveCompany) {
    const otherSeniorContact = await db.user.findFirst({
      where: {
        role: "FINANCE_TEAM",
        isSpvSeniorContact: true,
        company: effectiveCompany,
        NOT: { id: userId },
      },
      select: { name: true },
    });
    if (otherSeniorContact) {
      warning = `Another Finance Team member in this company (${otherSeniorContact.name}) is already set to receive SPV notifications. Enabling this will also notify them, unless you turn theirs off.`;
    }
  }

  // Send in-app notification when account is re-activated from INACTIVE
  if (isBeingActivated) {
    try {
      await createNotification(
        updatedUser.id,
        "Account Activated",
        "Your account has been activated. You can now sign in and use the system.",
        undefined
      );
    } catch (notifError) {
      console.error("[ADMIN] Activation notification failed:", notifError);
    }
  }

  return { ok: true, warning };
}

// ── Create new user ────────────────────────────────────────────────────────────

const createUserSchema = z.object({
  name:   z.string().min(1, "Full name is required"),
  prefix: z.string().min(1, "Email prefix is required")
    .refine((v) => !v.includes("@"), "Email prefix must not contain @")
    .refine((v) => !/\s/.test(v), "Email prefix must not contain spaces"),
  domain: z.string().min(1, "Domain is required"),
});

export type CreateUserResult = { ok: true } | { ok: false; error: string };

export async function createUser(formData: FormData): Promise<CreateUserResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user || session.user.role !== "ADMIN") {
    return { ok: false, error: "Unauthorized." };
  }

  const parsed = createUserSchema.safeParse({
    name:   formData.get("name"),
    prefix: formData.get("prefix"),
    domain: formData.get("domain"),
  });

  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input." };
  }

  const { name, prefix, domain } = parsed.data;
  const email = `${prefix}${domain}`.toLowerCase();

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    return { ok: false, error: "A user with this email already exists." };
  }

  await db.user.create({
    data: {
      name,
      email,
      status: "ACTIVE",
      role:   "EMPLOYEE",
    },
  });

  revalidatePath("/admin/users");
  return { ok: true };
}
