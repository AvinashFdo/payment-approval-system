"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { Prisma, RequestStatus } from "@prisma/client";
import type { Role } from "@prisma/client";
import { z } from "zod";
import { uploadAttachment } from "@/lib/upload";
import { sendEmail } from "@/lib/email";
import {
  requestSubmittedToLM,
  requestSubmittedToFD,
  execApprovalRequired,
} from "@/lib/email-templates";
import { createNotification, createNotificationForMany } from "@/lib/notifications";

const EXEC_ROLES: Role[] = ["CEO", "COO", "CHAIRMAN"];

const schema = z.object({
  department: z.string().min(1, "Department is required"),
  description: z.string().min(1, "Payment description is required"),
  vendor: z.string().min(1, "Vendor is required"),
  amount: z.string().min(1, "Amount is required").refine(
    (v) => !isNaN(Number(v)) && Number(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Currency is required"),
  billingCycle: z.string().min(1, "Billing cycle is required"),
  businessJustification: z.string().min(10, "Minimum 10 characters"),
  neededByDate: z.string().min(1, "Date is required"),
  lineManagerId: z.string().optional(),
  financeTeamMemberId: z.string().optional(),
  execId: z.string().optional(),
});

async function getInitialStatus(userRole: Role, lineManagerId?: string): Promise<RequestStatus> {
  if (userRole === "FINANCE_DIRECTOR") return RequestStatus.PENDING_PAYMENT;
  if (EXEC_ROLES.includes(userRole)) return RequestStatus.FD_REVIEW;
  if (userRole === "LINE_MANAGER") return RequestStatus.EXEC_REVIEW;
  // EMPLOYEE, FINANCE_TEAM, ADMIN — check if assigned LM is actually FD
  if (lineManagerId) {
    const lm = await db.user.findUnique({
      where: { id: lineManagerId },
      select: { role: true },
    });
    if (lm?.role === "FINANCE_DIRECTOR") return RequestStatus.FD_REVIEW;
  }
  return RequestStatus.LM_REVIEW;
}

export type CreateRequestResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export async function createRequest(formData: FormData): Promise<CreateRequestResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const parsed = schema.safeParse({
    department: formData.get("department"),
    description: formData.get("description"),
    vendor: formData.get("vendor"),
    amount: formData.get("amount"),
    currency: formData.get("currency"),
    billingCycle: formData.get("billingCycle"),
    businessJustification: formData.get("businessJustification"),
    neededByDate: formData.get("neededByDate"),
    lineManagerId: formData.get("lineManagerId") || undefined,
    financeTeamMemberId: formData.get("financeTeamMemberId") || undefined,
    execId: formData.get("execId") || undefined,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the errors below.",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    };
  }

  const { user } = session;
  const data = parsed.data;

  const dbUser = await db.user.findUnique({ where: { id: user.id } });
  if (!dbUser) return { ok: false, error: "User record not found." };

  // Persist the chosen line manager on the user's profile
  if (data.lineManagerId && data.lineManagerId !== dbUser.lineManagerId) {
    await db.user.update({
      where: { id: user.id },
      data: { lineManagerId: data.lineManagerId },
    });
  }

  const isFD = user.role === "FINANCE_DIRECTOR";
  const isLM = user.role === "LINE_MANAGER";

  if (isFD && !data.financeTeamMemberId) {
    return { ok: false, error: "Please assign a Finance Team member to process this payment." };
  }

  // LINE_MANAGER must select an executive
  if (isLM && !data.execId) {
    return { ok: false, error: "Please select an executive approver." };
  }

  // Validate exec selection for LM requesters
  if (isLM && data.execId) {
    const exec = await db.user.findUnique({
      where: { id: data.execId },
      select: { role: true, status: true },
    });
    if (!exec || exec.status !== "ACTIVE") {
      return { ok: false, error: "Selected executive is not valid." };
    }
    // null company → all exec roles valid; otherwise company-specific
    const validRoles: string[] =
      dbUser.company === "NEXT_EDUCATION_GROUP" ? ["CEO", "CHAIRMAN"] :
      dbUser.company === "NEXT_CAMPUS" ? ["COO", "CHAIRMAN"] :
      ["CEO", "COO", "CHAIRMAN"]; // null (unassigned)
    if (!validRoles.includes(exec.role)) {
      return { ok: false, error: "Selected executive is not valid for your company." };
    }
  }

  const status = await getInitialStatus(user.role, data.lineManagerId);

  // Generate REQ-YYYY-NNNN sequential number
  const currentYear = new Date().getFullYear();
  const yearStart = new Date(`${currentYear}-01-01T00:00:00.000Z`);
  const countThisYear = await db.paymentRequest.count({
    where: { createdAt: { gte: yearStart } },
  });
  const requestNumber = `REQ-${currentYear}-${String(countThisYear + 1).padStart(4, "0")}`;

  const request = await db.paymentRequest.create({
    data: {
      requestNumber,
      requesterId: user.id,
      company: dbUser.company,
      department: data.department,
      description: data.description,
      vendor: data.vendor,
      amount: new Prisma.Decimal(data.amount),
      currency: data.currency,
      billingCycle: data.billingCycle,
      businessJustification: data.businessJustification,
      neededByDate: new Date(data.neededByDate),
      status,
      ...(isFD && data.financeTeamMemberId
        ? { assignedFinanceMemberId: data.financeTeamMemberId }
        : {}),
      ...(isLM && data.execId ? { assignedExecId: data.execId } : {}),
    },
  });

  await db.auditLog.create({
    data: {
      requestId: request.id,
      actorId: user.id,
      action: "REQUEST_CREATED",
      metadata: { initialStatus: status },
    },
  });

  // Optional quotation / invoice attachment
  const attachmentFile = formData.get("attachment");
  if (attachmentFile instanceof File && attachmentFile.size > 0) {
    const { url, fileName, fileSize } = await uploadAttachment(attachmentFile, request.id);
    await db.attachment.create({
      data: { requestId: request.id, fileUrl: url, fileName, fileSize },
    });
  }

  revalidatePath("/requests");

  // Email + notification — non-blocking
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${request.id}`;
    const amountStr = `${data.currency} ${Number(data.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

    if (status === RequestStatus.LM_REVIEW && data.lineManagerId) {
      const lm = await db.user.findUnique({
        where: { id: data.lineManagerId },
        select: { email: true },
      });
      if (lm?.email) {
        await sendEmail(
          lm.email,
          "New payment request awaiting your review",
          requestSubmittedToLM(dbUser.name, data.description, amountStr, request.id, requestUrl)
        );
      }
      await createNotification(
        data.lineManagerId,
        "New Request Awaiting Approval",
        `${dbUser.name} submitted a payment request for ${data.description} — ${amountStr}`,
        request.id
      );
    } else if (status === RequestStatus.EXEC_REVIEW && data.execId) {
      const exec = await db.user.findUnique({
        where: { id: data.execId },
        select: { email: true },
      });
      if (exec?.email) {
        await sendEmail(
          exec.email,
          "New payment request requires your executive approval",
          execApprovalRequired(dbUser.name, data.description, amountStr, request.id, requestUrl)
        );
      }
      await createNotification(
        data.execId,
        "Executive Approval Required",
        `${dbUser.name} submitted a payment request for ${data.description} — ${amountStr}`,
        request.id
      );
    } else if (status === RequestStatus.FD_REVIEW) {
      const fds = await db.user.findMany({
        where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
        select: { id: true, email: true },
      });
      const fdEmails = fds.map((u) => u.email);
      if (fdEmails.length > 0) {
        await sendEmail(
          fdEmails,
          "New payment request awaiting your review",
          requestSubmittedToFD(dbUser.name, data.description, amountStr, request.id, requestUrl)
        );
      }
      await createNotificationForMany(
        fds.map((u) => u.id),
        "Finance Director Approval Required",
        `${dbUser.name} submitted a payment request for ${data.description} — ${amountStr}`,
        request.id
      );
    }
  } catch (emailError) {
    console.error("Email notification failed:", emailError);
  }

  return { ok: true, id: request.id };
}

// ── Update (edit) a request ───────────────────────────────────────────────────

const updateSchema = z.object({
  description: z.string().min(1, "Payment description is required"),
  vendor: z.string().min(1, "Vendor is required"),
  amount: z.string().min(1, "Amount is required").refine(
    (v) => !isNaN(Number(v)) && Number(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Currency is required"),
  billingCycle: z.string().min(1, "Billing cycle is required"),
  businessJustification: z.string().min(10, "Minimum 10 characters"),
  neededByDate: z.string().min(1, "Date is required"),
});

export type UpdateRequestResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export async function updateRequest(
  requestId: string,
  formData: FormData
): Promise<UpdateRequestResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    select: { requesterId: true, status: true },
  });
  if (!request) return { ok: false, error: "Request not found." };
  if (request.requesterId !== session.user.id)
    return { ok: false, error: "You can only edit your own requests." };
  if (request.status !== "LM_REVIEW")
    return { ok: false, error: "Only requests at LM Review stage can be edited." };

  const parsed = updateSchema.safeParse({
    description: formData.get("description"),
    vendor: formData.get("vendor"),
    amount: formData.get("amount"),
    currency: formData.get("currency"),
    billingCycle: formData.get("billingCycle"),
    businessJustification: formData.get("businessJustification"),
    neededByDate: formData.get("neededByDate"),
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: "Please fix the errors below.",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    };
  }

  const data = parsed.data;

  await db.$transaction([
    db.paymentRequest.update({
      where: { id: requestId },
      data: {
        description: data.description,
        vendor: data.vendor,
        amount: new Prisma.Decimal(data.amount),
        currency: data.currency,
        billingCycle: data.billingCycle,
        businessJustification: data.businessJustification,
        neededByDate: new Date(data.neededByDate),
      },
    }),
    db.auditLog.create({
      data: {
        requestId,
        actorId: session.user.id,
        action: "REQUEST_UPDATED",
        metadata: {},
      },
    }),
  ]);

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  return { ok: true };
}

// ── Withdraw a request ────────────────────────────────────────────────────────

export type WithdrawRequestResult = { ok: true } | { ok: false; error: string };

export async function withdrawRequest(requestId: string): Promise<WithdrawRequestResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    select: { requesterId: true, status: true },
  });
  if (!request) return { ok: false, error: "Request not found." };
  if (request.requesterId !== session.user.id)
    return { ok: false, error: "You can only withdraw your own requests." };
  if (!["LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW"].includes(request.status))
    return { ok: false, error: "This request cannot be withdrawn at its current stage." };

  await db.$transaction([
    db.paymentRequest.update({
      where: { id: requestId },
      data: { status: "WITHDRAWN" },
    }),
    db.auditLog.create({
      data: {
        requestId,
        actorId: session.user.id,
        action: "REQUEST_WITHDRAWN",
        metadata: {},
      },
    }),
  ]);

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  return { ok: true };
}
