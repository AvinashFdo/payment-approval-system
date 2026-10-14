"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { Prisma, RequestStatus } from "@prisma/client";
import type { Role } from "@prisma/client";
import { z } from "zod";
import { uploadAttachment, parseUploadedFileRefs, assertOwnedUploadKeys, assertTotalUploadSize, type UploadedFileRef } from "@/lib/upload";
import { sendEmail } from "@/lib/email";
import {
  requestSubmittedToLM,
  requestSubmittedToFD,
  execApprovalRequired,
  requestResubmittedToApprover,
  fdApprovedToFinanceTeam,
  recurringPaymentCancelledToFinanceTeam,
} from "@/lib/email-templates";
import { getExchangeRate, EXCHANGE_RATE_UNAVAILABLE_MESSAGE } from "@/lib/exchange-rate";
import { createNotification, createNotificationForMany } from "@/lib/notifications";
import { generateApprovalPdf } from "@/lib/generate-approval-pdf";
import { getMinNeededByDateString } from "@/lib/format";
import { generateEntityRequestNumber, resolveEntityFromCompany } from "@/lib/voucher";
import { getExecApproverForDepartment, skipsExecReviewForDepartment } from "@/lib/constants/departments";

const EXEC_ROLES: Role[] = ["CEO", "COO", "CHAIRMAN"];

const schema = z.object({
  requestType: z.enum(["PAYMENT", "REIMBURSEMENT"]).default("PAYMENT"),
  department: z.string().min(1, "Department is required"),
  description: z.string().min(1, "Description is required"),
  vendor: z.string().optional(),
  amount: z.string().min(1, "Amount is required").refine(
    (v) => !isNaN(Number(v)) && Number(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Currency is required"),
  billingCycle: z.string().optional(),
  businessJustification: z.string().optional(),
  neededByDate: z.string().optional(),
  expenseDate: z.string().optional(),
  lineManagerId: z.string().optional(),
  financeTeamMemberId: z.string().optional(),
  execId: z.string().optional(),
  duration: z.string().optional(),
  creditCardId: z.string().optional(),
  budgetSourceId: z.string().optional(),
  budgetJustification: z.string().optional(),
  reimbursementMethod: z.enum(["BANK_TRANSFER", "CREDIT_CARD"]).optional(),
}).superRefine((data, ctx) => {
  if (data.requestType === "PAYMENT") {
    if (!data.vendor?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Vendor is required", path: ["vendor"] });
    }
    if (!data.billingCycle?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Billing cycle is required", path: ["billingCycle"] });
    }
    if (!data.businessJustification || data.businessJustification.trim().length < 10) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Minimum 10 characters", path: ["businessJustification"] });
    }
    if (!data.neededByDate?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Date is required", path: ["neededByDate"] });
    } else if (data.neededByDate < getMinNeededByDateString()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Needed by date must be at least 3 calendar days from today", path: ["neededByDate"] });
    }
    if (!data.budgetSourceId?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please select a budget source", path: ["budgetSourceId"] });
    }
    if (data.budgetSourceId === "NOT_BUDGETED" && !data.budgetJustification?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please provide a justification for unbudgeted requests", path: ["budgetJustification"] });
    }
  } else {
    // REIMBURSEMENT
    if (!data.expenseDate?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Expense date is required", path: ["expenseDate"] });
    }
  }
});

async function getInitialStatus(
  userRole: Role,
  skipsLineManagerReview: boolean,
  department: string,
  requestType: "PAYMENT" | "REIMBURSEMENT",
  lineManagerId?: string
): Promise<RequestStatus> {
  if (userRole === "FINANCE_DIRECTOR") return RequestStatus.PENDING_PAYMENT;
  if (EXEC_ROLES.includes(userRole)) return RequestStatus.FD_REVIEW;
  // LINE_MANAGER role requesters, and any requester explicitly flagged as reporting
  // directly to an Executive (e.g. an exec's PA), skip straight to EXEC_REVIEW - unless
  // this department's PAYMENT/REIMBURSEMENT chain skips Executive Review entirely, in
  // which case they skip straight to FD_REVIEW instead.
  if (userRole === "LINE_MANAGER" || skipsLineManagerReview) {
    return skipsExecReviewForDepartment(department, requestType)
      ? RequestStatus.FD_REVIEW
      : RequestStatus.EXEC_REVIEW;
  }
  // EMPLOYEE, FINANCE_TEAM, ADMIN - check if assigned LM is actually FD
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

// UploadedFileRef / parseUploadedFileRefs / assertOwnedUploadKeys now live in lib/upload.ts,
// shared with app/actions/vouchers.ts rather than duplicated per action file (Stage 3).

export async function createRequest(formData: FormData): Promise<CreateRequestResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const parsed = schema.safeParse({
    requestType: (formData.get("requestType") as string) || "PAYMENT",
    department: formData.get("department"),
    description: formData.get("description"),
    vendor: formData.get("vendor") || undefined,
    amount: formData.get("amount"),
    currency: formData.get("currency"),
    billingCycle: formData.get("billingCycle") || undefined,
    businessJustification: formData.get("businessJustification") || undefined,
    neededByDate: formData.get("neededByDate") || undefined,
    expenseDate: formData.get("expenseDate") || undefined,
    lineManagerId: formData.get("lineManagerId") || undefined,
    financeTeamMemberId: formData.get("financeTeamMemberId") || undefined,
    execId: formData.get("execId") || undefined,
    duration: formData.get("duration") || undefined,
    creditCardId: formData.get("creditCardId") || undefined,
    budgetSourceId: (formData.get("budgetSourceId") as string) || undefined,
    budgetJustification: formData.get("budgetJustification") || undefined,
    reimbursementMethod: (formData.get("reimbursementMethod") as string) || undefined,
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
  const isReimbursement = data.requestType === "REIMBURSEMENT";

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
  const skipsLM = dbUser.skipsLineManagerReview === true;
  const deptSkipsExec = skipsExecReviewForDepartment(data.department, data.requestType);

  if (isFD && !data.financeTeamMemberId) {
    return { ok: false, error: "Please assign a Finance Team member to process this request." };
  }

  if (!isReimbursement && isFD && !data.creditCardId) {
    return { ok: false, error: "Please select a payment card for this request." };
  }

  if (isReimbursement && isFD && data.reimbursementMethod === "CREDIT_CARD" && !data.creditCardId) {
    return { ok: false, error: "Please select a credit card for this reimbursement." };
  }

  // An FD self-request charges the chosen card immediately. If the card's currency differs from
  // the request's, a live exchange rate is needed - looked up BEFORE anything is written, so an
  // unavailable rate blocks the submission outright (no request, no attachments, no ledger entry)
  // instead of recording a made-up rate.
  const fdChargesCard =
    isFD && !!data.creditCardId && (!isReimbursement || data.reimbursementMethod === "CREDIT_CARD");
  let fdCrossCurrencyRate: number | null = null; // stays null when no conversion is needed
  if (fdChargesCard) {
    const fdCard = await db.creditCard.findUnique({
      where: { id: data.creditCardId },
      select: { currency: true },
    });
    const fdCardCurrency = fdCard?.currency ?? "USD";
    if (data.currency !== fdCardCurrency) {
      fdCrossCurrencyRate = await getExchangeRate(data.currency, fdCardCurrency);
      if (fdCrossCurrencyRate === null) return { ok: false, error: EXCHANGE_RATE_UNAVAILABLE_MESSAGE };
    }
  }

  // LINE_MANAGER must select an executive - not required when this department's
  // PAYMENT/REIMBURSEMENT chain skips Executive Review entirely
  if (isLM && !data.execId && !deptSkipsExec) {
    return { ok: false, error: "Please select an executive approver." };
  }

  // Validate exec selection for LM requesters
  if (isLM && data.execId && !deptSkipsExec) {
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

  // Pre-validate file counts before creating request.
  // Two supported paths, exactly one used per submission (the client decides based on
  // isS3Configured() - see app/requests/new/page.tsx / request-form.tsx): the old
  // server-action-proxied upload (raw File objects in "attachment"/"expenseReceipt"), or
  // Stage 2's direct-to-S3 path, where the client already uploaded the files itself and
  // sends back JSON-encoded key references in "attachmentKeys"/"receiptKeys" instead.
  let attachmentFiles: File[] = [];
  let receiptFiles: File[] = [];
  let attachmentRefs: UploadedFileRef[] = [];
  let receiptRefs: UploadedFileRef[] = [];

  const attachmentKeysRaw = formData.get("attachmentKeys");
  const receiptKeysRaw = formData.get("receiptKeys");

  if (!isReimbursement) {
    if (typeof attachmentKeysRaw === "string") {
      const parsedRefs = parseUploadedFileRefs(attachmentKeysRaw);
      if (!parsedRefs) return { ok: false, error: "Invalid attachment reference." };
      if (parsedRefs.length === 0) {
        return { ok: false, error: "Please upload at least one quotation or invoice." };
      }
      if (parsedRefs.length > 10) {
        return { ok: false, error: "Maximum 10 attachments allowed." };
      }
      const ownershipError = assertOwnedUploadKeys(parsedRefs, user.id);
      if (ownershipError) return { ok: false, error: ownershipError };
      attachmentRefs = parsedRefs;
    } else {
      attachmentFiles = formData.getAll("attachment").filter(
        (f): f is File => f instanceof File && f.size > 0
      );
      if (attachmentFiles.length === 0) {
        return { ok: false, error: "Please upload at least one quotation or invoice." };
      }
      if (attachmentFiles.length > 10) {
        return { ok: false, error: "Maximum 10 attachments allowed." };
      }
    }
  } else {
    if (typeof receiptKeysRaw === "string") {
      const parsedRefs = parseUploadedFileRefs(receiptKeysRaw);
      if (!parsedRefs) return { ok: false, error: "Invalid receipt reference." };
      if (parsedRefs.length === 0) {
        return { ok: false, error: "Please upload at least one expense receipt." };
      }
      if (parsedRefs.length > 10) {
        return { ok: false, error: "Maximum 10 receipts allowed." };
      }
      const ownershipError = assertOwnedUploadKeys(parsedRefs, user.id);
      if (ownershipError) return { ok: false, error: ownershipError };
      receiptRefs = parsedRefs;
    } else {
      receiptFiles = formData.getAll("expenseReceipt").filter(
        (f): f is File => f instanceof File && f.size > 0
      );
      if (receiptFiles.length === 0) {
        return { ok: false, error: "Please upload at least one expense receipt." };
      }
      if (receiptFiles.length > 10) {
        return { ok: false, error: "Maximum 10 receipts allowed." };
      }
    }
  }

  // Total-per-submission cap (Stage 4) - creation has no existing attachments to account
  // for, so this is just the new batch's sizes, whichever path produced it.
  const totalSizeError = assertTotalUploadSize([
    ...attachmentFiles.map((f) => f.size),
    ...receiptFiles.map((f) => f.size),
    ...attachmentRefs.map((r) => r.fileSize),
    ...receiptRefs.map((r) => r.fileSize),
  ]);
  if (totalSizeError) return { ok: false, error: totalSizeError };

  const status = await getInitialStatus(user.role, skipsLM, data.department, data.requestType, data.lineManagerId);

  // For requesters who skip Line Manager review via the explicit flag (not the LINE_MANAGER
  // role itself, which selects its own exec on the form), resolve the executive automatically
  // from the requester's department - the same mapping used for LM-selected execs.
  let autoAssignedExecId: string | undefined;
  if (status === RequestStatus.EXEC_REVIEW && skipsLM && !isLM) {
    const execRole = getExecApproverForDepartment(data.department);
    const execUser = execRole
      ? await db.user.findFirst({ where: { role: execRole, status: "ACTIVE" }, select: { id: true } })
      : null;
    if (!execUser) {
      return { ok: false, error: "Executive approver could not be determined for your department. Please contact Admin." };
    }
    autoAssignedExecId = execUser.id;
  }

  // Generate entity-prefixed, type-coded, monthly-reset request number for this
  // NEW request (e.g. NEG-PMT-2607-0001, NC-RMB-2607-0001). Existing requests
  // created before this scheme (e.g. REQ-2026-0003, REQ-2026-0004) keep their
  // original REQ-YYYY-NNNN numbers forever - this only affects generation for
  // requests created from now on. The legacy REQ-YYYY-NNNN generation logic
  // itself is not used by any code path anymore, but nothing about existing
  // rows or their stored requestNumber values is touched.
  const entity = resolveEntityFromCompany(dbUser.company);
  const requestNumber = await generateEntityRequestNumber(entity, isReimbursement ? "RMB" : "PMT");

  // Derive reimbursement defaults
  const resolvedVendor = isReimbursement ? null : (data.vendor ?? null);
  const resolvedBillingCycle = isReimbursement ? "One-time" : data.billingCycle!;
  const resolvedBusinessJustification = isReimbursement ? "Expense reimbursement" : data.businessJustification!;
  const resolvedNeededByDate = isReimbursement ? new Date(data.expenseDate!) : new Date(data.neededByDate!);

  const request = await db.paymentRequest.create({
    data: {
      requestNumber,
      requesterId: user.id,
      company: dbUser.company,
      department: data.department,
      requestType: data.requestType,
      description: data.description,
      vendor: resolvedVendor,
      amount: new Prisma.Decimal(data.amount),
      currency: data.currency,
      billingCycle: resolvedBillingCycle,
      businessJustification: resolvedBusinessJustification,
      neededByDate: resolvedNeededByDate,
      status,
      ...(isReimbursement && data.expenseDate
        ? { expenseDate: new Date(data.expenseDate) }
        : {}),
      ...(isFD && data.financeTeamMemberId
        ? { assignedFinanceMemberId: data.financeTeamMemberId }
        : {}),
      ...(isFD && data.creditCardId && (!isReimbursement || data.reimbursementMethod === "CREDIT_CARD")
        ? { creditCardId: data.creditCardId }
        : {}),
      ...(isFD && isReimbursement && data.reimbursementMethod
        ? { reimbursementMethod: data.reimbursementMethod }
        : {}),
      ...(isLM && data.execId && !deptSkipsExec ? { assignedExecId: data.execId } : {}),
      ...(autoAssignedExecId ? { assignedExecId: autoAssignedExecId } : {}),
      // Recurring: save duration + totalCycles when frequency is not one-time
      ...(!isReimbursement && resolvedBillingCycle !== "One-time" && data.duration && parseInt(data.duration, 10) >= 2
        ? {
            duration: parseInt(data.duration, 10),
            totalCycles: parseInt(data.duration, 10),
            currentCycle: 1,
          }
        : {}),
      // Budget source: "NOT_BUDGETED" sentinel means no linked record, store justification text instead
      ...(!isReimbursement && data.budgetSourceId && data.budgetSourceId !== "NOT_BUDGETED"
        ? { budgetSourceId: data.budgetSourceId }
        : {}),
      ...(!isReimbursement && data.budgetSourceId === "NOT_BUDGETED" && data.budgetJustification
        ? { budgetJustification: data.budgetJustification.trim() }
        : {}),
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

  // Expense receipt uploads (reimbursements — pre-validated above). receiptRefs (Stage 2,
  // already uploaded directly to S3) and receiptFiles (old path, uploaded here) are
  // mutually exclusive - exactly one is populated depending on which path the client used.
  if (isReimbursement) {
    let firstReceiptUrl: string | null = null;
    for (const ref of receiptRefs) {
      const url = `/api/uploads/${ref.key}`;
      await db.attachment.create({
        data: { requestId: request.id, fileUrl: url, fileName: ref.fileName, fileSize: ref.fileSize },
      });
      if (!firstReceiptUrl) firstReceiptUrl = url;
    }
    for (const file of receiptFiles) {
      const { url, fileName, fileSize } = await uploadAttachment(file, request.id);
      await db.attachment.create({
        data: { requestId: request.id, fileUrl: url, fileName, fileSize },
      });
      if (!firstReceiptUrl) firstReceiptUrl = url;
    }
    if (firstReceiptUrl) {
      await db.paymentRequest.update({
        where: { id: request.id },
        data: { reimbursementReceipt: firstReceiptUrl },
      });
    }
  }

  // Attachment uploads (payment requests — pre-validated above). Same mutual-exclusivity
  // as above between attachmentRefs (Stage 2) and attachmentFiles (old path).
  for (const ref of attachmentRefs) {
    await db.attachment.create({
      data: { requestId: request.id, fileUrl: `/api/uploads/${ref.key}`, fileName: ref.fileName, fileSize: ref.fileSize },
    });
  }
  for (const file of attachmentFiles) {
    const { url, fileName, fileSize } = await uploadAttachment(file, request.id);
    await db.attachment.create({
      data: { requestId: request.id, fileUrl: url, fileName, fileSize },
    });
  }

  revalidatePath("/requests");

  // FD self-request path: create card balance entry + notify Finance Team - non-blocking
  if (isFD && status === RequestStatus.PENDING_PAYMENT) {
    // 1. Card balance deduction (payments, and credit-card reimbursements)
    if (fdChargesCard && data.creditCardId) {
      try {
        const requestCurrency = data.currency;
        const requestAmount = Number(data.amount);

        let entryAmount: number;
        let originalAmount: number | null = null;
        let originalCurrency: string | null = null;
        let exchangeRate: number | null = null;

        if (fdCrossCurrencyRate === null) {
          entryAmount = requestAmount;
        } else {
          entryAmount = requestAmount * fdCrossCurrencyRate;
          originalAmount = requestAmount;
          originalCurrency = requestCurrency;
          exchangeRate = fdCrossCurrencyRate;
        }

        const now = new Date();
        await db.cardBalanceEntry.create({
          data: {
            cardId: data.creditCardId,
            type: "PAYMENT",
            amount: new Prisma.Decimal(entryAmount),
            ...(originalAmount !== null && {
              originalAmount: new Prisma.Decimal(originalAmount),
              originalCurrency,
              exchangeRate: new Prisma.Decimal(exchangeRate!),
            }),
            month: now.getMonth() + 1,
            year: now.getFullYear(),
            note: request.id,
            createdBy: user.id,
          },
        });

        revalidatePath(`/finance/cards/${data.creditCardId}`);
        revalidatePath("/finance/cards");
      } catch (balanceErr) {
        console.error("Failed to create card balance entry for FD self-request:", balanceErr);
      }
    }

    // 2. Finance Team assignment email + in-app notification
    if (data.financeTeamMemberId) {
      try {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
        const requestUrl = `${appUrl}/requests/${request.id}`;
        const amountStr = `${data.currency} ${Number(data.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

        const assignee = await db.user.findUnique({
          where: { id: data.financeTeamMemberId },
          select: { email: true, name: true },
        });
        if (assignee?.email) {
          let pdfAttachment: import("@/lib/email").EmailAttachment | undefined;
          try {
            const pdfBuffer = await generateApprovalPdf(request.id);
            pdfAttachment = {
              filename: `${request.requestNumber ?? request.id}-assignment.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf",
            };
          } catch (pdfErr) {
            console.error("PDF generation failed for FD self-request - sending email without attachment:", pdfErr);
          }
          await sendEmail(
            assignee.email,
            `${isReimbursement ? 'Expense reimbursement' : 'Payment request'} assigned to you for processing`,
            fdApprovedToFinanceTeam(
              dbUser.name,
              data.description,
              amountStr,
              assignee.name ?? assignee.email,
              request.requestNumber,
              requestUrl,
              isReimbursement
            ),
            pdfAttachment ? [pdfAttachment] : undefined
          );
        }
        await createNotification(
          data.financeTeamMemberId,
          isReimbursement ? "Reimbursement Request Assigned" : "Credit Card Payment Request Assigned",
          `You have been assigned to process ${isReimbursement ? 'reimbursement' : 'payment'} for ${data.description} - ${amountStr}`,
          request.id,
          `/payments/${request.id}`
        );
      } catch (notifError) {
        console.error("Finance Team notification failed for FD self-request:", notifError);
      }
    }
  }

  // Email + notification - non-blocking
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${request.id}`;
    const amountStr = `${data.currency} ${Number(data.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

    const requestTypeLabel = isReimbursement ? "expense reimbursement" : "payment request";
    if (status === RequestStatus.LM_REVIEW && data.lineManagerId) {
      const lm = await db.user.findUnique({
        where: { id: data.lineManagerId },
        select: { email: true },
      });
      if (lm?.email) {
        await sendEmail(
          lm.email,
          `New ${requestTypeLabel} awaiting your review`,
          requestSubmittedToLM(dbUser.name, data.description, amountStr, request.requestNumber, requestUrl, isReimbursement)
        );
      }
      await createNotification(
        data.lineManagerId,
        "New Request Awaiting Approval",
        `${dbUser.name} submitted a ${requestTypeLabel} for ${data.description} - ${amountStr}`,
        request.id,
        `/approvals/${request.id}`
      );
    } else if (status === RequestStatus.EXEC_REVIEW && (data.execId ?? autoAssignedExecId)) {
      const execId = (data.execId ?? autoAssignedExecId)!;
      const exec = await db.user.findUnique({
        where: { id: execId },
        select: { email: true },
      });
      if (exec?.email) {
        await sendEmail(
          exec.email,
          `New ${requestTypeLabel} requires your executive approval`,
          execApprovalRequired(dbUser.name, data.description, amountStr, request.requestNumber, requestUrl, isReimbursement)
        );
      }
      await createNotification(
        execId,
        "Executive Approval Required",
        `${dbUser.name} submitted a ${requestTypeLabel} for ${data.description} - ${amountStr}`,
        request.id,
        `/approvals/${request.id}`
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
          `New ${requestTypeLabel} awaiting your review`,
          requestSubmittedToFD(dbUser.name, data.description, amountStr, request.requestNumber, requestUrl, isReimbursement)
        );
      }
      await createNotificationForMany(
        fds.map((u) => u.id),
        isReimbursement ? "Expense Reimbursement - Approval Required" : "Finance Director Approval Required",
        `${dbUser.name} submitted a ${requestTypeLabel} for ${data.description} - ${amountStr}`,
        request.id,
        `/approvals/${request.id}`
      );
    }
  } catch (emailError) {
    console.error("Email notification failed:", emailError);
  }

  return { ok: true, id: request.id };
}

// ── Update / resubmit a request ───────────────────────────────────────────────

const updateSchema = z.object({
  description: z.string().min(1, "Payment description is required"),
  vendor: z.string().min(1, "Vendor is required"),
  amount: z.string().min(1, "Amount is required").refine(
    (v) => !isNaN(Number(v)) && Number(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Currency is required"),
  billingCycle: z.string().min(1, "Billing cycle is required"),
  duration: z.string().optional(),
  businessJustification: z.string().min(10, "Minimum 10 characters"),
  neededByDate: z.string().min(1, "Date is required"),
  budgetSourceId: z.string().min(1, "Please select a budget source"),
  budgetJustification: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.budgetSourceId === "NOT_BUDGETED" && !data.budgetJustification?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Please provide a justification for unbudgeted requests",
      path: ["budgetJustification"],
    });
  }
  if (data.neededByDate < getMinNeededByDateString()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Needed by date must be at least 3 calendar days from today",
      path: ["neededByDate"],
    });
  }
});

const reimbursementUpdateSchema = z.object({
  description: z.string().min(1, "Description is required"),
  amount: z.string().min(1, "Amount is required").refine(
    (v) => !isNaN(Number(v)) && Number(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Currency is required"),
  expenseDate: z.string().min(1, "Expense date is required"),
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
    select: {
      requesterId: true,
      requestType: true,
      status: true,
      changesRequestedByStage: true,
      requester: { select: { name: true } },
    },
  });
  if (!request) return { ok: false, error: "Request not found." };
  if (request.requesterId !== session.user.id)
    return { ok: false, error: "You can only edit your own requests." };
  if (request.status !== "LM_REVIEW" && request.status !== "CHANGES_REQUESTED")
    return { ok: false, error: "This request cannot be edited at its current stage." };

  const isReimbursement = request.requestType === "REIMBURSEMENT";
  const isResubmit = request.status === "CHANGES_REQUESTED";

  // Determine new status for resubmit
  let newStatus: RequestStatus = RequestStatus.LM_REVIEW;
  if (isResubmit) {
    switch (request.changesRequestedByStage) {
      case "EXEC":             newStatus = RequestStatus.EXEC_REVIEW; break;
      case "FINANCE_DIRECTOR": newStatus = RequestStatus.FD_REVIEW;   break;
      default:                 newStatus = RequestStatus.LM_REVIEW;
    }
  }

  // Pre-read file change lists (used below for both types).
  // Two supported paths for NEW files, exactly one used per submission (the client decides
  // based on isS3Configured()): the old server-action-proxied upload (raw File objects in
  // "file"), or Stage 3's direct-to-S3 path, where the client already uploaded the files
  // itself and sends back JSON-encoded key references in "fileKeys" instead.
  // removedAttachmentId is unrelated to either path - it always deletes already-persisted
  // Attachment rows by id, regardless of how new files arrived.
  const removedAttachmentIds = formData.getAll("removedAttachmentId")
    .filter((v): v is string => typeof v === "string" && v.length > 0);

  let newAttachmentFiles: File[] = [];
  let newAttachmentRefs: UploadedFileRef[] = [];
  const fileKeysRaw = formData.get("fileKeys");
  if (typeof fileKeysRaw === "string") {
    const parsedRefs = parseUploadedFileRefs(fileKeysRaw);
    if (!parsedRefs) return { ok: false, error: "Invalid attachment reference." };
    const ownershipError = assertOwnedUploadKeys(parsedRefs, session.user.id);
    if (ownershipError) return { ok: false, error: ownershipError };
    newAttachmentRefs = parsedRefs;
  } else {
    newAttachmentFiles = formData.getAll("file").filter(
      (f): f is File => f instanceof File && f.size > 0
    );
  }
  const newFileCount = newAttachmentFiles.length + newAttachmentRefs.length;
  // REIMBURSEMENT-specific legacy receipt state (populated inside the isReimbursement block)
  let hasLegacyReceipt = false;
  let legacyReceiptUrl: string | null = null;
  const removeLegacyReceipt = formData.get("removeLegacyReceipt") === "1";

  if (isReimbursement) {
    // ── Reimbursement edit path ───────────────────────────────────────────────
    // fileSize fetched alongside id (not just a count) so the total-per-submission cap
    // below can account for KEPT existing attachments, not just the new batch.
    const currentAttachments = await db.attachment.findMany({ where: { requestId }, select: { id: true, fileSize: true } });
    const currentReceiptCount = currentAttachments.length;
    if (currentReceiptCount === 0) {
      const reqData = await db.paymentRequest.findUnique({ where: { id: requestId }, select: { reimbursementReceipt: true } });
      legacyReceiptUrl = reqData?.reimbursementReceipt ?? null;
      hasLegacyReceipt = !!legacyReceiptUrl;
    }
    const projectedReceiptCount = currentReceiptCount - removedAttachmentIds.length
      + (hasLegacyReceipt && !removeLegacyReceipt ? 1 : 0)
      + newFileCount;
    if (projectedReceiptCount === 0) {
      return { ok: false, error: "At least one expense receipt is required." };
    }
    if (projectedReceiptCount > 10) {
      return { ok: false, error: "Maximum 10 receipts allowed." };
    }
    // Legacy receipts (pre-multi-attachment rows) have no tracked fileSize (stored as a bare
    // URL on PaymentRequest.reimbursementReceipt, migrated to an Attachment row with
    // fileSize: 0 if ever touched again) - counted as 0 bytes here since no real size was
    // ever recorded for them, same as everywhere else that field is read.
    const keptAttachmentSizes = currentAttachments
      .filter((a) => !removedAttachmentIds.includes(a.id))
      .map((a) => a.fileSize);
    const totalSizeError = assertTotalUploadSize([
      ...keptAttachmentSizes,
      ...newAttachmentFiles.map((f) => f.size),
      ...newAttachmentRefs.map((r) => r.fileSize),
    ]);
    if (totalSizeError) return { ok: false, error: totalSizeError };

    const parsed = reimbursementUpdateSchema.safeParse({
      description: formData.get("description"),
      amount: formData.get("amount"),
      currency: formData.get("currency"),
      expenseDate: formData.get("expenseDate"),
    });

    if (!parsed.success) {
      return {
        ok: false,
        error: "Please fix the errors below.",
        fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
      };
    }

    const data = parsed.data;
    const expenseDateObj = new Date(data.expenseDate);

    await db.$transaction([
      db.paymentRequest.update({
        where: { id: requestId },
        data: {
          description: data.description,
          amount: new Prisma.Decimal(data.amount),
          currency: data.currency,
          expenseDate: expenseDateObj,
          neededByDate: expenseDateObj, // keep in sync
          ...(isResubmit ? {
            status: newStatus,
            changesRequestedByStage: null,
          } : {}),
        },
      }),
      db.auditLog.create({
        data: {
          requestId,
          actorId: session.user.id,
          action: isResubmit ? "REQUEST_RESUBMITTED" : "REQUEST_UPDATED",
          metadata: isResubmit ? { returnedToStage: newStatus } : {},
        },
      }),
    ]);
  } else {
    // ── Payment edit path ─────────────────────────────────────────────────────
    // fileSize fetched alongside id (not just a count) so the total-per-submission cap
    // below can account for KEPT existing attachments, not just the new batch.
    const currentAttachments = await db.attachment.findMany({ where: { requestId }, select: { id: true, fileSize: true } });
    const currentAttachCount = currentAttachments.length;
    const projectedCount = currentAttachCount - removedAttachmentIds.length + newFileCount;
    if (projectedCount === 0) {
      return { ok: false, error: "At least one quotation or invoice is required." };
    }
    if (projectedCount > 10) {
      return { ok: false, error: "Maximum 10 attachments allowed." };
    }
    const keptAttachmentSizes = currentAttachments
      .filter((a) => !removedAttachmentIds.includes(a.id))
      .map((a) => a.fileSize);
    const totalSizeError = assertTotalUploadSize([
      ...keptAttachmentSizes,
      ...newAttachmentFiles.map((f) => f.size),
      ...newAttachmentRefs.map((r) => r.fileSize),
    ]);
    if (totalSizeError) return { ok: false, error: totalSizeError };

    const parsed = updateSchema.safeParse({
      description: formData.get("description"),
      vendor: formData.get("vendor"),
      amount: formData.get("amount"),
      currency: formData.get("currency"),
      billingCycle: formData.get("billingCycle"),
      duration: formData.get("duration") || undefined,
      businessJustification: formData.get("businessJustification"),
      neededByDate: formData.get("neededByDate"),
      budgetSourceId: (formData.get("budgetSourceId") as string) ?? "",
      budgetJustification: formData.get("budgetJustification") || undefined,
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
          ...(data.billingCycle !== "One-time" && data.duration && parseInt(data.duration, 10) >= 2
            ? { duration: parseInt(data.duration, 10), totalCycles: parseInt(data.duration, 10) }
            : { duration: null, totalCycles: 1 }),
          businessJustification: data.businessJustification,
          neededByDate: new Date(data.neededByDate),
          budgetSourceId: data.budgetSourceId !== "NOT_BUDGETED" ? data.budgetSourceId : null,
          budgetJustification: data.budgetSourceId === "NOT_BUDGETED"
            ? (data.budgetJustification?.trim() ?? null)
            : null,
          ...(isResubmit ? {
            status: newStatus,
            changesRequestedByStage: null,
          } : {}),
        },
      }),
      db.auditLog.create({
        data: {
          requestId,
          actorId: session.user.id,
          action: isResubmit ? "REQUEST_RESUBMITTED" : "REQUEST_UPDATED",
          metadata: isResubmit ? { returnedToStage: newStatus } : {},
        },
      }),
    ]);
  }

  // Handle file updates (separate from transaction — S3 upload)
  try {
    if (isReimbursement) {
      // Migrate legacy receipt (stored only in reimbursementReceipt) to an Attachment row if kept
      if (hasLegacyReceipt && legacyReceiptUrl && !removeLegacyReceipt) {
        const legacyName = legacyReceiptUrl.split("/").pop()?.split("?")[0] ?? "receipt";
        await db.attachment.create({ data: { requestId, fileUrl: legacyReceiptUrl, fileName: legacyName, fileSize: 0 } });
      }
      // Delete removed Attachment rows
      if (removedAttachmentIds.length > 0) {
        await db.attachment.deleteMany({ where: { requestId, id: { in: removedAttachmentIds } } });
      }
      // Upload new receipt files. newAttachmentRefs (Stage 3, already uploaded directly to
      // S3) and newAttachmentFiles (old path, uploaded here) are mutually exclusive.
      for (const ref of newAttachmentRefs) {
        await db.attachment.create({
          data: { requestId, fileUrl: `/api/uploads/${ref.key}`, fileName: ref.fileName, fileSize: ref.fileSize },
        });
      }
      for (const file of newAttachmentFiles) {
        const { url, fileName, fileSize } = await uploadAttachment(file, requestId);
        await db.attachment.create({ data: { requestId, fileUrl: url, fileName, fileSize } });
      }
      // Always keep reimbursementReceipt pointing to the first remaining attachment
      const firstAttachment = await db.attachment.findFirst({ where: { requestId }, orderBy: { uploadedAt: "asc" } });
      await db.paymentRequest.update({ where: { id: requestId }, data: { reimbursementReceipt: firstAttachment?.fileUrl ?? null } });
    } else {
      if (removedAttachmentIds.length > 0) {
        await db.attachment.deleteMany({ where: { requestId, id: { in: removedAttachmentIds } } });
      }
      for (const ref of newAttachmentRefs) {
        await db.attachment.create({
          data: { requestId, fileUrl: `/api/uploads/${ref.key}`, fileName: ref.fileName, fileSize: ref.fileSize },
        });
      }
      for (const file of newAttachmentFiles) {
        const { url, fileName, fileSize } = await uploadAttachment(file, requestId);
        await db.attachment.create({ data: { requestId, fileUrl: url, fileName, fileSize } });
      }
    }
  } catch (uploadErr) {
    console.error("File upload failed during request update:", uploadErr);
  }

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  revalidatePath("/requests/my");

  // On resubmit: notify the relevant approver - non-blocking
  if (isResubmit) {
    try {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      const requestUrl = `${appUrl}/requests/${requestId}`;
      const dbRequest = await db.paymentRequest.findUnique({
        where: { id: requestId },
        select: {
          requestNumber: true,
          currency: true,
          amount: true,
          description: true,
          assignedExecId: true,
          requester: { select: { name: true, lineManagerId: true } },
        },
      });
      if (dbRequest) {
        const amountStr = `${dbRequest.currency} ${Number(dbRequest.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

        const resubmitSubject = `${isReimbursement ? 'Expense reimbursement' : 'Payment request'} resubmitted - your review required`;
        if (newStatus === RequestStatus.LM_REVIEW && dbRequest.requester.lineManagerId) {
          const lm = await db.user.findUnique({
            where: { id: dbRequest.requester.lineManagerId },
            select: { id: true, email: true },
          });
          if (lm?.email) {
            await sendEmail(lm.email, resubmitSubject,
              requestResubmittedToApprover(dbRequest.requester.name, dbRequest.description, amountStr, dbRequest.requestNumber, requestUrl, isReimbursement));
          }
          if (lm?.id) {
            await createNotification(lm.id, "Request Resubmitted",
              `${dbRequest.requester.name} resubmitted their request for ${dbRequest.description} with your requested changes.`, requestId, `/approvals/${requestId}`);
          }
        } else if (newStatus === RequestStatus.EXEC_REVIEW && dbRequest.assignedExecId) {
          const exec = await db.user.findUnique({
            where: { id: dbRequest.assignedExecId },
            select: { id: true, email: true },
          });
          if (exec?.email) {
            await sendEmail(exec.email, resubmitSubject,
              requestResubmittedToApprover(dbRequest.requester.name, dbRequest.description, amountStr, dbRequest.requestNumber, requestUrl, isReimbursement));
          }
          if (exec?.id) {
            await createNotification(exec.id, "Request Resubmitted",
              `${dbRequest.requester.name} resubmitted their request for ${dbRequest.description} with your requested changes.`, requestId, `/approvals/${requestId}`);
          }
        } else if (newStatus === RequestStatus.FD_REVIEW) {
          const fds = await db.user.findMany({
            where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
            select: { id: true, email: true },
          });
          if (fds.length > 0) {
            await sendEmail(fds.map((u) => u.email), resubmitSubject,
              requestResubmittedToApprover(dbRequest.requester.name, dbRequest.description, amountStr, dbRequest.requestNumber, requestUrl, isReimbursement));
          }
          await createNotificationForMany(fds.map((u) => u.id), "Request Resubmitted",
            `${dbRequest.requester.name} resubmitted their request for ${dbRequest.description} with your requested changes.`, requestId, `/approvals/${requestId}`);
        }
      }
    } catch (err) {
      console.error("[RESUBMIT] Notification failed:", err);
    }
  }

  return { ok: true };
}

// ── Cancel recurring payment ──────────────────────────────────────────────────

export type CancelRecurringResult = { ok: true } | { ok: false; error: string };

export async function cancelRecurringPayment(
  requestId: string,
  reason: string
): Promise<CancelRecurringResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;
  if (user.role !== "FINANCE_DIRECTOR" && user.role !== "FINANCE_TEAM") {
    return { ok: false, error: "Only the Finance Director or Finance Team can cancel recurring payments." };
  }

  if (!reason.trim()) return { ok: false, error: "Please provide a reason for cancellation." };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      requestNumber: true,
      description: true,
      currency: true,
      amount: true,
      totalCycles: true,
      currentCycle: true,
      status: true,
      assignedFinanceMemberId: true,
      assignedFinanceMember: { select: { email: true, name: true } },
      requester: { select: { role: true, company: true } },
    },
  });

  if (!request) return { ok: false, error: "Request not found." };

  // FT is scoped to their own company (or FD-submitted requests), same as their other queues.
  if (
    user.role === "FINANCE_TEAM" &&
    request.requester.role !== "FINANCE_DIRECTOR" &&
    user.company &&
    request.requester.company !== user.company
  ) {
    return { ok: false, error: "Not authorised to cancel this request." };
  }

  if ((request.totalCycles ?? 0) <= 1) return { ok: false, error: "This is not a recurring payment." };
  if (request.status !== "COMPLETED") return { ok: false, error: "Only completed recurring requests can be cancelled." };

  const completedCycles = request.currentCycle ?? 1;

  // Auto-scheduled entries use note: "Auto-deducted - Cycle X of N - REQ-2026-NNNN"
  // Match by requestNumber (or fallback to requestId) to cover both formats
  const noteIdentifier = request.requestNumber ?? requestId;

  await db.$transaction(async (tx) => {
    // Delete future auto-scheduled balance entries for this request
    await tx.cardBalanceEntry.deleteMany({
      where: {
        type: "PAYMENT",
        note: { contains: noteIdentifier },
        createdAt: { gt: new Date() },
      },
    });

    await tx.paymentRequest.update({
      where: { id: requestId },
      data: { status: "CANCELLED" },
    });

    await tx.auditLog.create({
      data: {
        requestId,
        actorId: session.user.id,
        action: "REQUEST_CANCELLED",
        metadata: { reason: reason.trim(), completedCycles, totalCycles: request.totalCycles },
      },
    });
  });

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  revalidatePath("/approvals");

  // Notify Finance Team member - non-blocking
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${requestId}`;

    if (request.assignedFinanceMember?.email) {
      await sendEmail(
        request.assignedFinanceMember.email,
        `Recurring Payment Cancelled - ${request.requestNumber ?? requestId}`,
        recurringPaymentCancelledToFinanceTeam(
          request.description,
          completedCycles,
          request.totalCycles!,
          reason.trim(),
          request.requestNumber ?? requestId,
          requestUrl
        )
      );
    }

    if (request.assignedFinanceMemberId) {
      await createNotification(
        request.assignedFinanceMemberId,
        "Recurring Payment Cancelled",
        `The recurring payment for ${request.description} has been cancelled after ${completedCycles} cycle${completedCycles !== 1 ? "s" : ""}. No further payments required.`,
        requestId,
        `/requests/${requestId}`
      );
    }

  } catch (err) {
    console.error("[Cancel Recurring] Notification failed:", err);
  }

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
  if (!["LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW", "CHANGES_REQUESTED"].includes(request.status))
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
