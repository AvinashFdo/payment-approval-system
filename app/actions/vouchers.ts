"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { Prisma, ApprovalStage, Company } from "@prisma/client";
import { z } from "zod";
import { uploadAttachment, uploadSignature, parseUploadedFileRefs, assertOwnedUploadKeys, assertTotalUploadSize, type UploadedFileRef } from "@/lib/upload";
import { getEntityForDepartment, getSpvExecApprover, SPV_CEO_ELIGIBLE_DEPARTMENTS, FACULTY_PAYMENT_DEPARTMENTS, NC_LM_APPROVAL_DEPARTMENTS } from "@/lib/constants/departments";
import { humanRole, formatCurrency } from "@/lib/format";
import { generateVoucherNumber } from "@/lib/voucher";
import { renderAndStoreVoucherPdf } from "@/lib/voucher-pdf";
import { createNotification, createNotificationForMany } from "@/lib/notifications";
import { sendEmail } from "@/lib/email";
import { getS3ObjectBytes } from "@/lib/s3-upload";
import { getRequirePaymentReceipt } from "@/lib/settings";
import {
  spvCreatedToFinanceTeam,
  spvVerifiedToExec,
  spvVerifiedSkippedToFD,
  spvApprovedToFD,
  spvFDSignedToRequester,
  spvFDSignedToFinanceTeam,
  spvCompletedToRequester,
  spvFacultyPaymentCompletedToPayee,
  spvRejectedToRequester,
  spvChangesRequestedToRequester,
  spvResubmittedToFinanceTeam,
} from "@/lib/email-templates";

// Fixed CC recipient for the Faculty Payment lecturer completion email only (Dinushi Peiris,
// Finance) - a running record of every lecturer notification sent. Deliberately a hardcoded
// literal, not a role/flag lookup (e.g. isSpvSeniorContact) - this is specific to one person
// for this one email, not a general "notify Finance" mechanism. Used nowhere else in the file.
const FACULTY_PAYMENT_COMPLETION_CC = "finance5@nexteducationgroup.com";

// ── SPV notification targeting ────────────────────────────────────────────────
// Targets only the FINANCE_TEAM member(s) marked as the senior SPV contact for
// the entity. Falls back to all FINANCE_TEAM members of that entity if none is
// configured, so a voucher is never left unnotified.
async function getSpvNotificationTargets(
  company: Company | null,
): Promise<{ id: string; email: string | null }[]> {
  const companyFilter = company ? { company } : {};
  const seniorContacts = await db.user.findMany({
    where: { role: "FINANCE_TEAM", status: "ACTIVE", isSpvSeniorContact: true, ...companyFilter },
    select: { id: true, email: true },
  });
  if (seniorContacts.length > 0) return seniorContacts;

  console.warn(
    `[SPV Notification] No isSpvSeniorContact configured for company=${company ?? "unknown"} - falling back to notifying all Finance Team members.`,
  );
  return db.user.findMany({
    where: { role: "FINANCE_TEAM", status: "ACTIVE", ...companyFilter },
    select: { id: true, email: true },
  });
}

// ── Signature image upload ────────────────────────────────────────────────────
// Called from the SignatureCapture client component (UPLOAD mode). Returns the
// servable url which is stored as the signatureValue.

export type SignatureUploadResult =
  | { ok: true; url: string }
  | { ok: false; error: string };

export async function uploadSignatureImage(formData: FormData): Promise<SignatureUploadResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const file = formData.get("signature");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "No file provided." };
  }
  if (file.size > 2 * 1024 * 1024) {
    return { ok: false, error: "Signature image must be 2MB or smaller." };
  }
  if (!["image/png", "image/jpeg", "image/jpg"].includes(file.type)) {
    return { ok: false, error: "Signature must be a PNG or JPG image." };
  }

  const { url } = await uploadSignature(file, session.user.id);
  return { ok: true, url };
}

// ── Supplier Payment Voucher submission ───────────────────────────────────────

const PAYMENT_METHODS = ["Cash", "Bank Transfer", "Cheque", "Petty Cash"] as const;

const spvSchema = z.object({
  voucherDate: z.string().min(1, "Date is required"),
  paymentTypeMethod: z.enum(PAYMENT_METHODS, { message: "Select a payment type" }),
  // Payee
  payeeName: z.string().trim().min(1, "Payee name is required"),
  vendorCode: z.string().trim().optional(),
  payeeAddress: z.string().trim().min(1, "Address is required"),
  // Mandatory for every Supplier Payment Voucher, regardless of spvExecRoute/department -
  // widened from Faculty-Payments-only. A pre-widening request may still have payeeEmail
  // null in the DB (never backfilled) - that's fine, it just means the requester must supply
  // it on their next edit/resubmit, same as any other now-required field.
  payeeEmail: z.string().trim().min(1, "Payee email is required").email("Enter a valid payee email address"),
  // Payment
  invoiceNo: z.string().trim().min(1, "Invoice number is required"),
  invoiceDate: z.string().min(1, "Invoice date is required"),
  description: z.string().trim().min(1, "Description is required"),
  currency: z.string().min(1, "Currency is required"),
  amount: z.string().min(1, "Amount is required").refine(
    (v) => !isNaN(Number(v)) && Number(v) > 0,
    "Must be a positive number"
  ),
  amountInWords: z.string().trim().min(1, "Amount in words is required"),
  // Accounting
  glAccount: z.string().trim().optional(),
  costCentre: z.string().trim().optional(),
  accountingDept: z.string().trim().optional(),
  projectCode: z.string().trim().optional(),
  // Bank details (optional)
  payeeBankName: z.string().trim().optional(),
  bankAccountName: z.string().trim().optional(),
  bankAccountNumber: z.string().trim().optional(),
  bankReferenceNumber: z.string().trim().optional(),
  // Signature (Prepared By)
  signatureType: z.enum(["TYPED", "UPLOADED"], { message: "Signature is required" }),
  signatureValue: z.string().trim().min(1, "Signature is required"),
  signedDate: z.string().min(1, "Signature date is required"),
});

export type CreateVoucherResult =
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export async function createSupplierPaymentRequest(formData: FormData): Promise<CreateVoucherResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const parsed = spvSchema.safeParse({
    voucherDate: formData.get("voucherDate"),
    paymentTypeMethod: formData.get("paymentTypeMethod"),
    payeeName: formData.get("payeeName"),
    vendorCode: formData.get("vendorCode") || undefined,
    payeeAddress: formData.get("payeeAddress"),
    payeeEmail: formData.get("payeeEmail") || undefined,
    invoiceNo: formData.get("invoiceNo"),
    invoiceDate: formData.get("invoiceDate"),
    description: formData.get("description"),
    currency: formData.get("currency"),
    amount: formData.get("amount"),
    amountInWords: formData.get("amountInWords"),
    glAccount: formData.get("glAccount") || undefined,
    costCentre: formData.get("costCentre") || undefined,
    accountingDept: formData.get("accountingDept") || undefined,
    projectCode: formData.get("projectCode") || undefined,
    payeeBankName: formData.get("payeeBankName") || undefined,
    bankAccountName: formData.get("bankAccountName") || undefined,
    bankAccountNumber: formData.get("bankAccountNumber") || undefined,
    bankReferenceNumber: formData.get("bankReferenceNumber") || undefined,
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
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
  if (!dbUser.department) {
    return { ok: false, error: "Your profile has no department assigned. Please contact Admin." };
  }

  // Entity + executive approver are derived from the requester's department
  const entity = getEntityForDepartment(dbUser.department);
  if (!entity) {
    return { ok: false, error: "Your department is not mapped to an entity for supplier payments. Please contact Admin." };
  }

  const execRole = getSpvExecApprover(dbUser.department);
  if (!execRole) {
    return { ok: false, error: "No executive approver is mapped for your department. Please contact Admin." };
  }

  const exec = await db.user.findFirst({
    where: { role: execRole, status: "ACTIVE" },
    select: { id: true, email: true, name: true },
    orderBy: { createdAt: "asc" },
  });
  if (!exec) {
    return { ok: false, error: `No active ${humanRole(execRole)} found - contact Admin.` };
  }

  // spvExecRoute: separate from NO_EXEC_REVIEW_DEPARTMENTS (PAYMENT/REIMBURSEMENT-only, untouched here).
  // This mechanism is NEG-only - entity must be checked first, not just department membership in
  // SPV_CEO_ELIGIBLE_DEPARTMENTS. Getting this wrong previously caused every NC voucher to be
  // auto-stamped "FD" (since NC departments are never in that NEG-only list either), which then
  // made the backend/UI skip the COO's Executive Approval stage entirely for NC - a live bug that
  // silently broke an unrelated, working approval flow. NC (and any unmapped entity) must always
  // leave spvExecRoute null - "not applicable", never "FD" - so every downstream check that reads
  // it (=== "FD" to skip, historical null/anything-but-"FD" to show) behaves correctly for NC too.
  // "FACULTY" is a third valid choice, exclusive to FACULTY_PAYMENT_DEPARTMENTS (currently DXB
  // Operations only) - it replaces "CEO" as that department's option, never adds a third button.
  let spvExecRoute: "CEO" | "FD" | "FACULTY" | null = null;
  const isFacultyDept = FACULTY_PAYMENT_DEPARTMENTS.has(dbUser.department);
  if (entity === "NEG") {
    // Override, checked before the department-based choice below: the Head of Academics
    // himself must never be offered "Faculty Payments" for his own SPVs - he's the one who
    // approves that stage, so a Head-of-Academics-created Faculty Payment would need to be
    // self-approved, a scenario we deliberately don't support. Forcing "FD" here (rather than
    // building self-approval handling) makes that combination impossible, regardless of which
    // department he happens to be in. Other users in his same department are unaffected - this
    // only overrides the creator's own resolution, not the department's eligibility itself.
    if (dbUser.role === "HEAD_OF_ACADEMICS") {
      spvExecRoute = "FD";
    } else if (SPV_CEO_ELIGIBLE_DEPARTMENTS.has(dbUser.department)) {
      const routeInput = formData.get("spvExecRoute");
      const validChoices = isFacultyDept ? ["FACULTY", "FD"] : ["CEO", "FD"];
      if (typeof routeInput !== "string" || !validChoices.includes(routeInput)) {
        return { ok: false, error: "Please select whether this voucher routes to the CEO or directly to the Finance Director." };
      }
      spvExecRoute = routeInput as "CEO" | "FD" | "FACULTY";
    } else {
      spvExecRoute = "FD";
    }
  }

  // Faculty Payments (DXB Operations): route straight to the Line Manager approval stage,
  // unless the creator IS themselves the DXB Operations Line Manager - same skip principle as
  // userRole === "LINE_MANAGER" skipping LM_REVIEW for standard PAYMENT/REIMBURSEMENT requests.
  // Entirely NEG/spvExecRoute-driven - deliberately does NOT read NC_LM_APPROVAL_DEPARTMENTS.
  const isFacultyLmApproval = spvExecRoute === "FACULTY" && dbUser.role !== "LINE_MANAGER";

  // NC Line Manager approval (Stage 2): a separate, independent mechanism from the Faculty
  // Payments block above - deliberately does NOT read or set spvExecRoute (which must stay
  // null for every NC department, per the entity === "NEG" guard above) and deliberately does
  // NOT read FACULTY_PAYMENT_DEPARTMENTS. Applies the same two skip conditions the standard
  // PAYMENT/REIMBURSEMENT chain already uses for LM_REVIEW (userRole === "LINE_MANAGER" or
  // skipsLineManagerReview === true) rather than only the Faculty Payments precedent's single
  // "already a Line Manager" skip - NEXT Finance is never in NC_LM_APPROVAL_DEPARTMENTS, so it
  // can never reach this branch regardless of role/flag.
  const isNcLmApproval =
    NC_LM_APPROVAL_DEPARTMENTS.has(dbUser.department) &&
    dbUser.role !== "LINE_MANAGER" &&
    dbUser.skipsLineManagerReview !== true;

  const initialStatus: "SPV_AWAITING_VERIFICATION" | "SPV_AWAITING_LM_APPROVAL" =
    isFacultyLmApproval || isNcLmApproval
      ? "SPV_AWAITING_LM_APPROVAL"
      : "SPV_AWAITING_VERIFICATION";

  // A voucher awaiting LM approval (Faculty Payments or NC) needs a real Line Manager to route
  // to - fail fast here (before creating the request) rather than leaving a voucher stuck with
  // nobody able to act on it. Variable name kept from the Faculty Payments original since the
  // same lookup now serves both cases identically.
  let facultyLm: { id: string; email: string | null; name: string | null } | null = null;
  if (initialStatus === "SPV_AWAITING_LM_APPROVAL") {
    if (!dbUser.lineManagerId) {
      return { ok: false, error: "Your profile has no Line Manager assigned. Please contact Admin." };
    }
    facultyLm = await db.user.findUnique({
      where: { id: dbUser.lineManagerId },
      select: { id: true, email: true, name: true },
    });
    if (!facultyLm) {
      return { ok: false, error: "Your assigned Line Manager could not be found. Please contact Admin." };
    }
  }

  // Invoice attachments: 1 to 10 required (the other 4 categories stay single-file,
  // untouched). Two supported paths, exactly one used per submission (the client decides
  // based on isS3Configured()): the old server-action-proxied upload (raw File objects in
  // "invoice"/"supporting"), or Stage 3's direct-to-S3 path, where the client already
  // uploaded every file itself and sends back JSON-encoded key+docType references in
  // "attachmentRefs" instead.
  let invoiceFiles: File[] = [];
  let uploadedRefs: UploadedFileRef[] = [];
  const attachmentRefsRaw = formData.get("attachmentRefs");
  if (typeof attachmentRefsRaw === "string") {
    const parsedRefs = parseUploadedFileRefs(attachmentRefsRaw);
    if (!parsedRefs) return { ok: false, error: "Invalid attachment reference." };
    const ownershipError = assertOwnedUploadKeys(parsedRefs, user.id);
    if (ownershipError) return { ok: false, error: ownershipError };
    uploadedRefs = parsedRefs;
    const invoiceRefCount = uploadedRefs.filter((r) => r.docType === "Invoice").length;
    if (invoiceRefCount === 0) {
      return { ok: false, error: "The invoice document is required." };
    }
    if (invoiceRefCount > 10) {
      return { ok: false, error: "Maximum 10 invoice attachments allowed." };
    }
  } else {
    invoiceFiles = formData.getAll("invoice").filter(
      (f): f is File => f instanceof File && f.size > 0
    );
    if (invoiceFiles.length === 0) {
      return { ok: false, error: "The invoice document is required." };
    }
    if (invoiceFiles.length > 10) {
      return { ok: false, error: "Maximum 10 invoice attachments allowed." };
    }
  }

  // Total-per-submission cap (Stage 4) - across ALL categories combined (Invoice + PO + GRN
  // + Receipt + Other). Creation has no existing attachments to account for. Old-path
  // supporting-document files are read again here (formData reads are idempotent) purely to
  // size them for this check, ahead of where they're otherwise read again below.
  const supportingFilesForSizeCheck = formData.getAll("supporting").filter(
    (f): f is File => f instanceof File && f.size > 0
  );
  const totalSizeError = assertTotalUploadSize([
    ...invoiceFiles.map((f) => f.size),
    ...supportingFilesForSizeCheck.map((f) => f.size),
    ...uploadedRefs.map((r) => r.fileSize),
  ]);
  if (totalSizeError) return { ok: false, error: totalSizeError };

  const voucherNumber = await generateVoucherNumber(entity);

  const request = await db.paymentRequest.create({
    data: {
      requestNumber: voucherNumber,
      requesterId: user.id,
      company: dbUser.company,
      department: dbUser.department,
      requestType: "SUPPLIER_PAYMENT",
      status: initialStatus,
      description: data.description,
      vendor: null,
      amount: new Prisma.Decimal(data.amount),
      currency: data.currency,
      billingCycle: "One-time",
      // Voucher date doubles as the request's needed-by date (schema field is required)
      neededByDate: new Date(data.voucherDate),
      businessJustification: data.description,
      assignedExecId: exec.id,
      spvExecRoute,
      // SPV-specific fields
      paymentTypeMethod: data.paymentTypeMethod,
      payeeName: data.payeeName,
      vendorCode: data.vendorCode || null,
      payeeAddress: data.payeeAddress,
      payeeEmail: data.payeeEmail || null,
      invoiceNo: data.invoiceNo,
      invoiceDate: new Date(data.invoiceDate),
      amountInWords: data.amountInWords,
      glAccount: data.glAccount || null,
      costCentre: data.costCentre || null,
      accountingDept: data.accountingDept || null,
      projectCode: data.projectCode || null,
      payeeBankName: data.payeeBankName || null,
      bankAccountName: data.bankAccountName || null,
      bankAccountNumber: data.bankAccountNumber || null,
      bankReferenceNumber: data.bankReferenceNumber || null,
    },
  });

  await db.auditLog.create({
    data: {
      requestId: request.id,
      actorId: user.id,
      action: "REQUEST_CREATED",
      metadata: { initialStatus, entity, voucherNumber },
    },
  });

  // Invoice (required) + optional supporting documents → Attachment records (tagged by
  // type). uploadedRefs (Stage 3, already uploaded directly to S3, docType included) and
  // the file-based attachments list (old path, uploaded here) are mutually exclusive.
  for (const ref of uploadedRefs) {
    await db.attachment.create({
      data: { requestId: request.id, fileUrl: `/api/uploads/${ref.key}`, fileName: ref.fileName, fileSize: ref.fileSize, docType: ref.docType ?? "Other" },
    });
  }
  const supportingUploads = formData.getAll("supporting");
  const supportingTypes = formData.getAll("supportingType");
  const attachments: { file: File; docType: string }[] = [
    ...invoiceFiles.map((file) => ({ file, docType: "Invoice" })),
    ...supportingUploads
      .map((f, i) => ({ file: f, docType: (supportingTypes[i] as string) || "Other" }))
      .filter((a): a is { file: File; docType: string } => a.file instanceof File && a.file.size > 0),
  ];
  for (const { file, docType } of attachments) {
    const { url, fileName, fileSize } = await uploadAttachment(file, request.id);
    await db.attachment.create({
      data: { requestId: request.id, fileUrl: url, fileName, fileSize, docType },
    });
  }

  // Prepared By signature
  await db.voucherSignature.create({
    data: {
      paymentRequestId: request.id,
      role: "PREPARED_BY",
      signedById: user.id,
      signatureType: data.signatureType,
      signatureValue: data.signatureValue,
      signedAt: new Date(data.signedDate),
    },
  });

  // Persist the signature on the user's profile for reuse
  await db.user.update({
    where: { id: user.id },
    data: data.signatureType === "TYPED"
      ? { lastTypedSignature: data.signatureValue }
      : { lastUploadedSignature: data.signatureValue },
  });

  // Notify whoever must act next: the assigned Line Manager for a Faculty Payment awaiting
  // LM approval, otherwise Finance Team as before (a Faculty Payment created by the LM
  // themselves skips straight to SPV_AWAITING_VERIFICATION and falls into this same FT branch).
  try {
    if (initialStatus === "SPV_AWAITING_LM_APPROVAL" && facultyLm) {
      await createNotification(
        facultyLm.id,
        "New Faculty Payment awaiting your approval",
        `Voucher ${request.requestNumber} was submitted by ${user.name ?? user.email ?? ""} and needs your approval.`,
        request.id,
        `/requests/${request.id}`,
      );
      // No email template exists yet for this stage - in-app notification only. Stage 3/4 can
      // add one if the Faculty Payments flow ends up needing email parity with the other stages.
    } else {
      const ft = await getSpvNotificationTargets(dbUser.company ?? null);
      await createNotificationForMany(
        ft.map((f) => f.id),
        "New voucher awaiting verification",
        `Voucher ${request.requestNumber} was submitted by ${user.name ?? user.email ?? ""} and needs your verification.`,
        request.id,
        `/requests/${request.id}`,
      );
      const ftEmails = ft.map((f) => f.email).filter(Boolean) as string[];
      if (ftEmails.length > 0) {
        const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/vouchers/${request.id}/process`;
        const html = spvCreatedToFinanceTeam(
          user.name ?? user.email ?? "",
          request.requestNumber ?? request.id,
          data.payeeName,
          formatCurrency(Number(data.amount), data.currency),
          viewUrl,
        );
        await sendEmail(ftEmails, `New Supplier Payment Voucher - ${request.requestNumber}`, html);
      }
    }
  } catch (err) {
    console.error("SPV create notification failed:", err);
  }

  revalidatePath("/requests");
  revalidatePath("/requests/my");

  return { ok: true, id: request.id };
}

// ── SPV signing stages (Finance verify → Exec approve → FD sign) ──────────────

export type VoucherSignResult = { ok: true } | { ok: false; error: string };

const signatureFields = {
  signatureType: z.enum(["TYPED", "UPLOADED"], { message: "Signature is required" }),
  signatureValue: z.string().trim().min(1, "Signature is required"),
  signedDate: z.string().min(1, "Signature date is required"),
};
const signatureSchema = z.object(signatureFields);

type SignaturePayload = z.infer<typeof signatureSchema>;

// Creates the VoucherSignature row and persists the signer's reusable signature.
// The @@unique([paymentRequestId, role]) constraint guards against double-signing.
async function recordVoucherSignature(
  requestId: string,
  role: "LM_APPROVED_BY" | "VERIFIED_BY" | "APPROVED_BY" | "HEAD_OF_ACADEMICS_APPROVED_BY" | "RECEIVED_BY",
  signerId: string,
  sig: SignaturePayload,
): Promise<VoucherSignResult> {
  try {
    await db.voucherSignature.create({
      data: {
        paymentRequestId: requestId,
        role,
        signedById: signerId,
        signatureType: sig.signatureType,
        signatureValue: sig.signatureValue,
        signedAt: new Date(sig.signedDate),
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "This stage has already been signed." };
    }
    throw err;
  }

  await db.user.update({
    where: { id: signerId },
    data: sig.signatureType === "TYPED"
      ? { lastTypedSignature: sig.signatureValue }
      : { lastUploadedSignature: sig.signatureValue },
  });

  return { ok: true };
}

function revalidateVoucherViews(requestId: string) {
  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/requests");
  revalidatePath("/requests/my");
  revalidatePath("/approvals");
}

// STEP 1.5 (Faculty Payments and NC Line Manager approval) — Line Manager approval + signing
// (SPV_AWAITING_LM_APPROVAL → SPV_AWAITING_VERIFICATION). Entity-agnostic - scoped purely by
// status + requester.lineManagerId, so it applies identically to both cases without change.
export async function lmApproveAndSignVoucher(requestId: string, formData: FormData): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (user.role !== "LINE_MANAGER") return { ok: false, error: "Not authorised for this stage." };

  const parsed = signatureSchema.safeParse({
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Signature is required." };
  }

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { lineManagerId: true, name: true, email: true } } },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "SPV_AWAITING_LM_APPROVAL") return { ok: false, error: "This voucher is not awaiting Line Manager approval." };
  if (request.requester.lineManagerId !== user.id) return { ok: false, error: "You are not the assigned Line Manager for this voucher." };

  const sigResult = await recordVoucherSignature(requestId, "LM_APPROVED_BY", user.id, parsed.data);
  if (!sigResult.ok) return sigResult;

  // Optional comment on approve/sign - same storage as reject/changes-requested (an Approval
  // row), so every SPV comment ends up in one place. Unlike those two, empty is fine here.
  const comment = (formData.get("comment") as string | null)?.trim() || null;
  await db.approval.create({
    data: { requestId, approverId: user.id, stage: spvActingStage(user.role), decision: "APPROVED", comment },
  });

  await db.paymentRequest.update({
    where: { id: requestId },
    data: { status: "SPV_AWAITING_VERIFICATION" },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: "SPV_LM_APPROVED",
      metadata: { newStatus: "SPV_AWAITING_VERIFICATION", comment },
    },
  });

  // Notify Finance Team now that the voucher has cleared the Line Manager stage
  try {
    const ft = await getSpvNotificationTargets(request.company ?? null);
    await createNotificationForMany(
      ft.map((f) => f.id),
      "New voucher awaiting verification",
      `Voucher ${request.requestNumber} was approved by its Line Manager and needs your verification.`,
      requestId,
      `/requests/${requestId}`,
    );
  } catch (err) {
    console.error("SPV LM-approve notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// STEP 2 — Finance Team verification + signing (SPV_AWAITING_VERIFICATION → SPV_AWAITING_APPROVAL)
const verifySchema = z.object({
  // Optional - Finance may not have a reference yet at verification time (e.g. a bank
  // transfer reference only issued once the payment is actually made later). If left blank
  // here, the payment-processing page offers it again before completion - see
  // completeVoucherPayment and VoucherProcessPanel.
  paymentReference: z.string().trim().optional(),
  postingDate: z.string().min(1, "Posting date is required"),
  processedByName: z.string().trim().min(1, "Processed by is required"),
  ...signatureFields,
});

export async function verifyAndSignVoucher(requestId: string, formData: FormData): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (user.role !== "FINANCE_TEAM") return { ok: false, error: "Not authorised for this stage." };

  const parsed = verifySchema.safeParse({
    paymentReference: formData.get("paymentReference"),
    postingDate: formData.get("postingDate"),
    processedByName: formData.get("processedByName"),
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Please complete all required fields." };
  }
  const data = parsed.data;

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { role: true, company: true, name: true, email: true } } },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "SPV_AWAITING_VERIFICATION") return { ok: false, error: "This voucher is not awaiting verification." };

  // Entity guard: FT can only verify their own entity's vouchers (FD-submitted vouchers have no company)
  const requesterIsFD = request.requester.role === "FINANCE_DIRECTOR";
  if (!requesterIsFD && user.company && request.requester.company !== user.company) {
    return { ok: false, error: "This voucher belongs to another entity." };
  }

  const sigResult = await recordVoucherSignature(requestId, "VERIFIED_BY", user.id, data);
  if (!sigResult.ok) return sigResult;

  // Optional comment on approve/sign - same storage as reject/changes-requested (an Approval
  // row), so every SPV comment ends up in one place. Unlike those two, empty is fine here.
  const comment = (formData.get("comment") as string | null)?.trim() || null;
  await db.approval.create({
    data: { requestId, approverId: user.id, stage: spvActingStage(user.role), decision: "APPROVED", comment },
  });

  // spvExecRoute === "FD" skips SPV_AWAITING_APPROVAL as a status entirely (never entered),
  // mirroring the NO_EXEC_REVIEW_DEPARTMENTS skip-exec pattern for PAYMENT/REIMBURSEMENT.
  // spvExecRoute === "FACULTY" routes to the Head of Academics stage instead of the
  // department's real executive (Stage 2's temporary gap, fixed here in Stage 3 - previously
  // this fell into the same branch as "CEO" and incorrectly waited on the CEO to approve).
  // Any other value (including null on historical/pre-feature rows) keeps today's behavior.
  const skipsExecApproval = request.spvExecRoute === "FD";
  const isFacultyPayment = request.spvExecRoute === "FACULTY";
  const nextStatus = skipsExecApproval
    ? "SPV_AWAITING_FD"
    : isFacultyPayment
    ? "SPV_AWAITING_HOA_APPROVAL"
    : "SPV_AWAITING_APPROVAL";

  // A lone "-" is a common habit for "nothing to put here" in an optional field - treat it
  // exactly like empty, not as a real reference value.
  const normalizedPaymentReference = data.paymentReference === "-" ? null : data.paymentReference || null;

  await db.paymentRequest.update({
    where: { id: requestId },
    data: {
      paymentReference: normalizedPaymentReference,
      postingDate: new Date(data.postingDate),
      processedByName: data.processedByName,
      status: nextStatus,
    },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: "SPV_VERIFIED",
      metadata: { newStatus: nextStatus, comment },
    },
  });

  try {
    if (skipsExecApproval) {
      // Department routes straight to FD - notify Finance Directors directly, same as approveAndSignVoucher does.
      const fds = await db.user.findMany({ where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" }, select: { id: true, email: true } });
      await createNotificationForMany(
        fds.map((f) => f.id),
        "Voucher awaiting Finance Director signature",
        `Voucher ${request.requestNumber} has been verified and needs your signature.`,
        requestId,
        `/requests/${requestId}`,
      );
      const fdEmails = fds.map((f) => f.email).filter(Boolean) as string[];
      if (fdEmails.length > 0) {
        const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
        const html = spvVerifiedSkippedToFD(
          request.requester.name ?? request.requester.email ?? "",
          request.requestNumber ?? requestId,
          request.department,
          request.payeeName ?? "-",
          formatCurrency(Number(request.amount), request.currency),
          viewUrl,
        );
        await sendEmail(fdEmails, `Supplier Payment Voucher - Finance Director Signature Required - ${request.requestNumber}`, html);
      }
    } else if (isFacultyPayment) {
      // Faculty Payment: notify the Head of Academics, not the department's real executive
      // (assignedExecId holds the CEO's id, resolved at creation for the CEO-notify step later -
      // it is not who acts next here).
      const hoa = await db.user.findFirst({
        where: { role: "HEAD_OF_ACADEMICS", status: "ACTIVE" },
        select: { id: true, email: true, name: true },
        orderBy: { createdAt: "asc" },
      });
      if (hoa) {
        await createNotification(
          hoa.id,
          "Voucher awaiting your approval",
          `Voucher ${request.requestNumber} has been verified and needs your signature.`,
          requestId,
          `/requests/${requestId}`,
        );
        if (hoa.email) {
          const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
          const html = spvVerifiedToExec(
            hoa.name ?? hoa.email,
            request.requester.name ?? request.requester.email ?? "",
            request.requestNumber ?? requestId,
            request.payeeName ?? "-",
            formatCurrency(Number(request.amount), request.currency),
            viewUrl,
          );
          await sendEmail(hoa.email, `Supplier Payment Voucher - Awaiting Your Approval - ${request.requestNumber}`, html);
        }
      } else {
        console.warn("[SPV Notification] No active HEAD_OF_ACADEMICS found - Faculty Payment left unnotified at SPV_AWAITING_HOA_APPROVAL.");
      }
    } else if (request.assignedExecId) {
      // Notify the assigned executive that the voucher awaits their approval
      await createNotification(
        request.assignedExecId,
        "Voucher awaiting your approval",
        `Voucher ${request.requestNumber} has been verified and needs your signature.`,
        requestId,
        `/requests/${requestId}`,
      );
      const exec = await db.user.findUnique({
        where: { id: request.assignedExecId },
        select: { email: true, name: true },
      });
      if (exec?.email) {
        const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
        const html = spvVerifiedToExec(
          exec.name ?? exec.email,
          request.requester.name ?? request.requester.email ?? "",
          request.requestNumber ?? requestId,
          request.payeeName ?? "-",
          formatCurrency(Number(request.amount), request.currency),
          viewUrl,
        );
        await sendEmail(exec.email, `Supplier Payment Voucher - Awaiting Your Approval - ${request.requestNumber}`, html);
      }
    }
  } catch (err) {
    console.error("SPV verify notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// STEP 3 — Executive approval + signing (SPV_AWAITING_APPROVAL → SPV_AWAITING_FD)
const EXEC_SIGN_ROLES = ["CEO", "COO", "CHAIRMAN"];

export async function approveAndSignVoucher(requestId: string, formData: FormData): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (!EXEC_SIGN_ROLES.includes(user.role)) return { ok: false, error: "Not authorised for this stage." };

  const parsed = signatureSchema.safeParse({
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Signature is required." };
  }

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { name: true, email: true } } },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "SPV_AWAITING_APPROVAL") return { ok: false, error: "This voucher is not awaiting approval." };
  if (request.assignedExecId !== user.id) return { ok: false, error: "You are not the assigned approver for this voucher." };

  const sigResult = await recordVoucherSignature(requestId, "APPROVED_BY", user.id, parsed.data);
  if (!sigResult.ok) return sigResult;

  // Optional comment on approve/sign - same storage as reject/changes-requested (an Approval
  // row), so every SPV comment ends up in one place. Unlike those two, empty is fine here.
  const comment = (formData.get("comment") as string | null)?.trim() || null;
  await db.approval.create({
    data: { requestId, approverId: user.id, stage: spvActingStage(user.role), decision: "APPROVED", comment },
  });

  await db.paymentRequest.update({
    where: { id: requestId },
    data: { status: "SPV_AWAITING_FD" },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: "SPV_APPROVED",
      metadata: { newStatus: "SPV_AWAITING_FD", comment },
    },
  });

  // Notify Finance Directors that the voucher awaits their signature
  try {
    const fds = await db.user.findMany({ where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" }, select: { id: true, email: true } });
    await createNotificationForMany(
      fds.map((f) => f.id),
      "Voucher awaiting Finance Director signature",
      `Voucher ${request.requestNumber} has been approved and needs your signature.`,
      requestId,
      `/requests/${requestId}`,
    );
    const fdEmails = fds.map((f) => f.email).filter(Boolean) as string[];
    if (fdEmails.length > 0) {
      const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
      const html = spvApprovedToFD(
        request.requester.name ?? request.requester.email ?? "",
        user.name ?? user.email ?? "",
        request.requestNumber ?? requestId,
        request.payeeName ?? "-",
        formatCurrency(Number(request.amount), request.currency),
        viewUrl,
      );
      await sendEmail(fdEmails, `Supplier Payment Voucher - Finance Director Signature Required - ${request.requestNumber}`, html);
    }
  } catch (err) {
    console.error("SPV approve notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// STEP 3.5 (Faculty Payments only) — Head of Academics approval + signing
// (SPV_AWAITING_HOA_APPROVAL → SPV_AWAITING_FD)
export async function hoaApproveAndSignVoucher(requestId: string, formData: FormData): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (user.role !== "HEAD_OF_ACADEMICS") return { ok: false, error: "Not authorised for this stage." };

  const parsed = signatureSchema.safeParse({
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Signature is required." };
  }

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { name: true, email: true } } },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "SPV_AWAITING_HOA_APPROVAL") return { ok: false, error: "This voucher is not awaiting Head of Academics approval." };

  const sigResult = await recordVoucherSignature(requestId, "HEAD_OF_ACADEMICS_APPROVED_BY", user.id, parsed.data);
  if (!sigResult.ok) return sigResult;

  // Optional comment on approve/sign - same storage as reject/changes-requested (an Approval
  // row), so every SPV comment ends up in one place. Unlike those two, empty is fine here.
  const comment = (formData.get("comment") as string | null)?.trim() || null;
  await db.approval.create({
    data: { requestId, approverId: user.id, stage: spvActingStage(user.role), decision: "APPROVED", comment },
  });

  await db.paymentRequest.update({
    where: { id: requestId },
    data: { status: "SPV_AWAITING_FD" },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: "SPV_HOA_APPROVED",
      metadata: { newStatus: "SPV_AWAITING_FD", comment },
    },
  });

  // Two independent notifications fire from this same transition:
  // 1. Finance Directors - a real action-required step, same pattern as approveAndSignVoucher.
  // 2. The CEO - informational only. The CEO is never a gate in the Faculty Payments chain;
  //    they are simply kept aware that the voucher cleared the Head of Academics and is moving
  //    on to the Finance Director. request.assignedExecId already holds the specific CEO
  //    resolved for this voucher at creation time (via SPV_EXEC_CONFIG), so that same person is
  //    notified here rather than "whichever CEO happens to be first by createdAt" - the CEO who
  //    was set as this voucher's exec at the time it was submitted.
  try {
    const fds = await db.user.findMany({ where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" }, select: { id: true, email: true } });
    await createNotificationForMany(
      fds.map((f) => f.id),
      "Voucher awaiting Finance Director signature",
      `Voucher ${request.requestNumber} has been approved and needs your signature.`,
      requestId,
      `/requests/${requestId}`,
    );
    const fdEmails = fds.map((f) => f.email).filter(Boolean) as string[];
    if (fdEmails.length > 0) {
      const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
      const html = spvApprovedToFD(
        request.requester.name ?? request.requester.email ?? "",
        user.name ?? user.email ?? "",
        request.requestNumber ?? requestId,
        request.payeeName ?? "-",
        formatCurrency(Number(request.amount), request.currency),
        viewUrl,
      );
      await sendEmail(fdEmails, `Supplier Payment Voucher - Finance Director Signature Required - ${request.requestNumber}`, html);
    }
  } catch (err) {
    console.error("SPV HOA-approve FD notification failed:", err);
  }

  try {
    if (request.assignedExecId) {
      const ceo = await db.user.findUnique({
        where: { id: request.assignedExecId },
        select: { id: true, email: true, name: true },
      });
      if (ceo) {
        await createNotification(
          ceo.id,
          "Faculty Payment approved by Head of Academics",
          `Voucher ${request.requestNumber} was approved by the Head of Academics and is proceeding to the Finance Director. No action is needed from you.`,
          requestId,
          `/requests/${requestId}`,
        );
        // Email intentionally removed: this is a purely informational, no-action-needed
        // notice, and a batch Faculty Payment submission can approve dozens of vouchers in
        // quick succession - the in-app notification above is sufficient for this case. The
        // spvFacultyHoaApprovedToCeo template (lib/email-templates.ts) is left in place,
        // unused, rather than deleted.
      }
    }
  } catch (err) {
    console.error("SPV HOA-approve CEO notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// STEP 4 — Finance Director signing (SPV_AWAITING_FD → PENDING_PAYMENT)
export async function fdSignVoucher(requestId: string, formData: FormData): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (user.role !== "FINANCE_DIRECTOR") return { ok: false, error: "Not authorised for this stage." };

  const parsed = signatureSchema.safeParse({
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Signature is required." };
  }

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { email: true, name: true } } },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "SPV_AWAITING_FD") return { ok: false, error: "This voucher is not awaiting Finance Director signature." };

  const sigResult = await recordVoucherSignature(requestId, "RECEIVED_BY", user.id, parsed.data);
  if (!sigResult.ok) return sigResult;

  // Optional comment on approve/sign - same storage as reject/changes-requested (an Approval
  // row), so every SPV comment ends up in one place. Unlike those two, empty is fine here.
  const comment = (formData.get("comment") as string | null)?.trim() || null;
  await db.approval.create({
    data: { requestId, approverId: user.id, stage: spvActingStage(user.role), decision: "APPROVED", comment },
  });

  await db.paymentRequest.update({
    where: { id: requestId },
    data: { status: "PENDING_PAYMENT" },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: "SPV_FD_SIGNED",
      metadata: { newStatus: "PENDING_PAYMENT", comment },
    },
  });

  // Generate the final signed voucher PDF (all four signatures now present).
  // Non-blocking: a failure here must not undo the status transition - it can be retried
  // from the processing page (regenerateVoucherPdf).
  try {
    await renderAndStoreVoucherPdf(requestId);
  } catch (err) {
    console.error("Voucher PDF generation failed at FD signing:", err);
  }

  // Notify requester that the voucher is fully authorised and moving to payment
  try {
    await createNotification(
      request.requesterId,
      "Voucher fully authorised",
      `Voucher ${request.requestNumber} has all signatures and is now pending payment.`,
      requestId,
      `/requests/${requestId}`,
    );
    const ft = await getSpvNotificationTargets(request.company ?? null);
    if (ft.length > 0) {
      await createNotificationForMany(
        ft.map((f) => f.id),
        "Voucher ready for payment",
        `Voucher ${request.requestNumber} is fully signed and ready for payment processing.`,
        requestId,
        `/vouchers/${requestId}/process`,
      );
    }

    const voucherNumber = request.requestNumber ?? requestId;
    const payeeName = request.payeeName ?? "-";
    const amountStr = formatCurrency(Number(request.amount), request.currency);
    const requesterViewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
    const ftViewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/vouchers/${requestId}/process`;

    // Email to requester
    if (request.requester.email) {
      const html = spvFDSignedToRequester(
        request.requester.name ?? request.requester.email,
        voucherNumber,
        payeeName,
        amountStr,
        requesterViewUrl,
      );
      await sendEmail(request.requester.email, `Supplier Payment Voucher Fully Authorised - ${voucherNumber}`, html);
    }

    // Email to Finance Team — attach the signed PDF if available
    const ftEmails = ft.map((f) => f.email).filter(Boolean) as string[];
    if (ftEmails.length > 0) {
      // Fetch the freshly generated PDF
      const updated = await db.paymentRequest.findUnique({
        where: { id: requestId },
        select: { voucherPdfUrl: true },
      });
      let pdfAttachment: { filename: string; content: Buffer; contentType: string } | undefined;
      if (updated?.voucherPdfUrl && process.env.S3_ACCESS_KEY_ID) {
        try {
          const key = updated.voucherPdfUrl.replace(/^\/api\/uploads\//, "");
          const bytes = await getS3ObjectBytes(key);
          pdfAttachment = { filename: `${voucherNumber}.pdf`, content: bytes, contentType: "application/pdf" };
        } catch (pdfErr) {
          console.error("SPV FD-sign: failed to fetch PDF for attachment:", pdfErr);
        }
      }
      const html = spvFDSignedToFinanceTeam(
        request.requester.name ?? request.requester.email ?? "",
        voucherNumber,
        payeeName,
        amountStr,
        ftViewUrl,
      );
      await sendEmail(
        ftEmails,
        `Supplier Payment Voucher Ready for Payment - ${voucherNumber}`,
        html,
        pdfAttachment ? [pdfAttachment] : undefined,
      );
    }
  } catch (err) {
    console.error("SPV FD-sign notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// STEP 3/4 — Finance Team completes payment (PENDING_PAYMENT → COMPLETED)
// Supplier payments never touch the card ledger: no CardBalanceEntry is created.
export async function completeVoucherPayment(requestId: string, formData: FormData): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (user.role !== "FINANCE_TEAM") return { ok: false, error: "Not authorised for this stage." };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { id: true, role: true, company: true, email: true, name: true } } },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "PENDING_PAYMENT") return { ok: false, error: "This voucher is not pending payment." };

  const requesterIsFD = request.requester.role === "FINANCE_DIRECTOR";
  if (!requesterIsFD && user.company && request.requester.company !== user.company) {
    return { ok: false, error: "This voucher belongs to another entity." };
  }

  // Proof of payment is required unless an Admin has switched the requirement off
  // (/admin/settings). Read at action time so a stale form can't bypass it. A file that is
  // supplied is always uploaded and stored, whichever way the switch is set.
  const proofField = formData.get("proof");
  const file = proofField instanceof File && proofField.size > 0 ? proofField : null;
  if (!file && (await getRequirePaymentReceipt())) {
    return { ok: false, error: "Proof of payment is required." };
  }
  if (file && file.size > 10 * 1024 * 1024) {
    return { ok: false, error: "File must be 10 MB or smaller." };
  }

  let uploaded: { url: string; fileName: string; fileSize: number } | null = null;
  if (file) {
    uploaded = await uploadAttachment(file, requestId);
    await db.attachment.create({
      data: {
        requestId,
        fileUrl: uploaded.url,
        fileName: uploaded.fileName,
        fileSize: uploaded.fileSize,
        docType: "Proof of Payment",
      },
    });
  }

  // Only offered on this page when the voucher didn't already have one from Finance
  // Verification (see VoucherProcessPanel's currentPaymentReference gate) - never overwrites
  // an existing value, since the field isn't even rendered when one already exists. A lone
  // "-" is a common habit for "nothing to put here" in an optional field - treat it exactly
  // like empty, not as a real reference value.
  const paymentReferenceRaw = (formData.get("paymentReference") as string | null)?.trim();
  const paymentReferenceInput = paymentReferenceRaw && paymentReferenceRaw !== "-" ? paymentReferenceRaw : undefined;

  await db.paymentRequest.update({
    where: { id: requestId },
    data: {
      status: "COMPLETED",
      ...(paymentReferenceInput ? { paymentReference: paymentReferenceInput } : {}),
    },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: "SPV_PAYMENT_COMPLETED",
      metadata: { newStatus: "COMPLETED" },
    },
  });

  try {
    await createNotification(
      request.requesterId,
      "Voucher payment completed",
      `Voucher ${request.requestNumber} has been paid and completed.`,
      requestId,
      `/requests/${requestId}`,
    );
    const voucherNumber = request.requestNumber ?? requestId;
    const payeeName = request.payeeName ?? "-";
    const amountStr = formatCurrency(Number(request.amount), request.currency);
    const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;

    // FD no longer receives a completion notification here (email or in-app) - he already
    // approves every voucher in the chain, so a follow-up was redundant; confirmed directly
    // with the FD.
    if (request.requester.email) {
      const html = spvCompletedToRequester(voucherNumber, payeeName, amountStr, viewUrl);
      await sendEmail(request.requester.email, `Supplier Payment Voucher Payment Completed - ${voucherNumber}`, html);
    }

    // Every SPV type now notifies the payee directly with the proof of payment attached
    // (widened from Faculty-Payments-only). Guarded purely on payeeEmail being present -
    // payeeEmail is mandatory for every NEW/edited SPV as of Stage A, but a pre-existing
    // record created before that change may still have payeeEmail = null (never backfilled).
    // For those, this block is silently skipped entirely: no send attempt, no error, no log
    // noise - there is nothing to send to, so completeVoucherPayment behaves exactly as it
    // did before this stage for such a voucher (only the requester/FD emails above fire).
    // Isolated in its own try/catch so a failure here (fetching the receipt bytes, or the
    // send itself) can never affect the requester/FD emails above, which have already been
    // sent by this point - completeVoucherPayment always still returns { ok: true }.
    if (request.payeeEmail) {
      try {
        let receiptAttachment: { filename: string; content: Buffer; contentType: string } | undefined;
        if (file && uploaded && process.env.S3_ACCESS_KEY_ID) {
          const key = uploaded.url.replace(/^\/api\/uploads\//, "");
          const bytes = await getS3ObjectBytes(key);
          receiptAttachment = { filename: uploaded.fileName, content: bytes, contentType: file.type || "application/octet-stream" };
        }
        // Faculty Payments keeps the fixed Finance CC (Dinushi Peiris) - every other SPV
        // type instead CCs whoever (which FINANCE_TEAM user) actually completed it, so
        // there's a running record attributable to the specific person who processed it.
        const payeeCc = request.spvExecRoute === "FACULTY" ? FACULTY_PAYMENT_COMPLETION_CC : (user.email ?? undefined);
        // The wording follows what is actually attached: no file uploaded, or S3 not configured
        // so nothing could be attached, both read without the "receipt attached" sentence.
        const html = spvFacultyPaymentCompletedToPayee(payeeName, request.description, amountStr, !!receiptAttachment);
        await sendEmail(
          request.payeeEmail,
          `Payment Completed - ${voucherNumber}`,
          html,
          receiptAttachment ? [receiptAttachment] : undefined,
          payeeCc,
        );
      } catch (payeeErr) {
        console.error("SPV completion: failed to send payee completion email:", payeeErr);
      }
    }
  } catch (err) {
    console.error("SPV completion notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// STEP 5 — On-demand PDF (re)generation, for when generation failed at FD signing.
export async function regenerateVoucherPdf(requestId: string): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (user.role !== "FINANCE_TEAM") return { ok: false, error: "Not authorised." };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    select: { requestType: true, status: true },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.status !== "PENDING_PAYMENT" && request.status !== "COMPLETED") {
    return { ok: false, error: "Voucher is not ready for PDF generation." };
  }

  const url = await renderAndStoreVoucherPdf(requestId);
  if (!url) return { ok: false, error: "PDF generation failed. Please try again." };

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// ── Reject / Request Changes (signing stages) ─────────────────────────────────
// Reason is stored the same way the other request types store it: an Approval row
// with a decision + comment (the acting role maps onto the closest ApprovalStage
// for storage only; SPV never renders the standard ApprovalTimeline).

// Maps the acting user's role to an ApprovalStage value for the Approval row.
function spvActingStage(role: string): ApprovalStage {
  if (role === "FINANCE_DIRECTOR") return ApprovalStage.FINANCE_DIRECTOR;
  // HEAD_OF_ACADEMICS maps to EXEC - it's the executive-tier approval step in the Faculty
  // Payments chain (replacing what would otherwise be a CEO/COO EXEC approval), even though it
  // isn't one of the three EXEC_SIGN_ROLES itself.
  if (role === "CEO" || role === "COO" || role === "CHAIRMAN" || role === "HEAD_OF_ACADEMICS") return ApprovalStage.EXEC;
  // Covers both FINANCE_TEAM verification (stand-in; not shown for SPV) and, for Faculty
  // Payments, an actual LINE_MANAGER acting at SPV_AWAITING_LM_APPROVAL - the latter is the
  // literal, correct meaning of this enum value, not a stand-in.
  return ApprovalStage.LINE_MANAGER;
}

// Confirms the current user is the acting signer for the voucher's current stage.
// Returns the loaded request + resolved role flags, or an error.
async function loadActingVoucher(requestId: string, userId: string, userRole: string, userCompany: string | null) {
  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { role: true, company: true, email: true, name: true, lineManagerId: true } } },
  });
  if (!request) return { ok: false as const, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false as const, error: "Not a supplier payment voucher." };

  const isLmStage =
    userRole === "LINE_MANAGER" && request.status === "SPV_AWAITING_LM_APPROVAL" &&
    request.requester.lineManagerId === userId;
  const isFTStage =
    userRole === "FINANCE_TEAM" && request.status === "SPV_AWAITING_VERIFICATION" &&
    (request.requester.role === "FINANCE_DIRECTOR" || !userCompany || request.requester.company === userCompany);
  const isExecStage =
    (userRole === "CEO" || userRole === "COO" || userRole === "CHAIRMAN") &&
    request.status === "SPV_AWAITING_APPROVAL" && request.assignedExecId === userId;
  // No per-request "assigned HOA" field exists (there is currently exactly one Head of
  // Academics, unlike CEO/COO which are scoped via assignedExecId) - role + status is the
  // correct current analog to isFDStage below, which is scoped the same minimal way for the
  // same reason (FINANCE_DIRECTOR is also a single-person-per-request-agnostic role here).
  // If a second Head of Academics is ever added for a different department/context, this will
  // need a real per-request assignment (or a department check) to disambiguate - flagged here
  // deliberately so it isn't missed.
  const isHoaStage = userRole === "HEAD_OF_ACADEMICS" && request.status === "SPV_AWAITING_HOA_APPROVAL";
  const isFDStage = userRole === "FINANCE_DIRECTOR" && request.status === "SPV_AWAITING_FD";

  return { ok: true as const, request, isLmStage, isFTStage, isExecStage, isHoaStage, isFDStage };
}

export async function rejectVoucher(requestId: string, reason: string): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (!reason.trim()) return { ok: false, error: "Please provide a reason for rejection." };

  const loaded = await loadActingVoucher(requestId, user.id, user.role, user.company ?? null);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { request, isLmStage, isExecStage, isHoaStage, isFDStage } = loaded;

  // Reject is available to the Line Manager (Faculty Payments only), the Exec (at approval),
  // the Head of Academics (Faculty Payments only), or the FD (at FD signing). FT verification
  // cannot reject.
  if (!isLmStage && !isExecStage && !isHoaStage && !isFDStage) return { ok: false, error: "Not authorised to reject at this stage." };

  await db.approval.create({
    data: {
      requestId,
      approverId: user.id,
      stage: spvActingStage(user.role),
      decision: "REJECTED",
      comment: reason.trim(),
    },
  });

  await db.paymentRequest.update({ where: { id: requestId }, data: { status: "REJECTED" } });

  await db.auditLog.create({
    data: { requestId, actorId: user.id, action: "SPV_REJECTED", metadata: { newStatus: "REJECTED", reason: reason.trim() } },
  });

  try {
    await createNotification(
      request.requesterId,
      "Voucher rejected",
      `Voucher ${request.requestNumber} was rejected. Reason: ${reason.trim()}`,
      requestId,
      `/requests/${requestId}`,
    );
    if (request.requester.email) {
      const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
      const html = spvRejectedToRequester(
        request.requestNumber ?? requestId,
        request.payeeName ?? "-",
        user.name ?? user.email ?? "",
        reason.trim(),
        viewUrl,
      );
      await sendEmail(request.requester.email, `Supplier Payment Voucher Rejected - ${request.requestNumber}`, html);
    }
  } catch (err) {
    console.error("SPV reject notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

export async function requestVoucherChanges(requestId: string, reason: string): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  if (!reason.trim()) return { ok: false, error: "Please provide a reason for the requested changes." };

  const loaded = await loadActingVoucher(requestId, user.id, user.role, user.company ?? null);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  const { request, isLmStage, isFTStage, isExecStage, isHoaStage, isFDStage } = loaded;

  // Request Changes is available to the Line Manager (Faculty Payments only), FT
  // (verification), Exec (approval), the Head of Academics (Faculty Payments only) and FD
  // (signing)
  if (!isLmStage && !isFTStage && !isExecStage && !isHoaStage && !isFDStage) return { ok: false, error: "Not authorised to request changes at this stage." };

  await db.approval.create({
    data: {
      requestId,
      approverId: user.id,
      stage: spvActingStage(user.role),
      decision: "CHANGES_REQUESTED",
      comment: reason.trim(),
    },
  });

  // Clear ALL signatures and the Finance Use Only fields — the voucher restarts from the top
  // when the requester resubmits. changesRequestedByStage records only the Faculty-Payments
  // LM stage ("LINE_MANAGER") so resubmit can route back there specifically; every other stage -
  // including the Head of Academics, which deliberately falls through to null here rather than
  // getting its own routing value - restarts at the SPV default (SPV_AWAITING_VERIFICATION).
  // This means an HOA-requested change wipes Pradeep's LM_APPROVED_BY signature too, along with
  // VERIFIED_BY - the full-restart bucket, not a return to any single earlier stage.
  await db.voucherSignature.deleteMany({ where: { paymentRequestId: requestId } });
  await db.paymentRequest.update({
    where: { id: requestId },
    data: {
      status: "CHANGES_REQUESTED",
      changesRequestedByStage: isLmStage ? "LINE_MANAGER" : null,
      paymentReference: null,
      postingDate: null,
      processedByName: null,
    },
  });

  await db.auditLog.create({
    data: { requestId, actorId: user.id, action: "SPV_CHANGES_REQUESTED", metadata: { newStatus: "CHANGES_REQUESTED", reason: reason.trim() } },
  });

  try {
    await createNotification(
      request.requesterId,
      "Changes requested on your voucher",
      `Voucher ${request.requestNumber} needs changes. Reason: ${reason.trim()}`,
      requestId,
      `/requests/${requestId}`,
    );
    if (request.requester.email) {
      const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/requests/${requestId}`;
      const html = spvChangesRequestedToRequester(
        request.requestNumber ?? requestId,
        request.payeeName ?? "-",
        user.name ?? user.email ?? "",
        user.role,
        reason.trim(),
        viewUrl,
      );
      await sendEmail(request.requester.email, `Changes Requested on Supplier Payment Voucher - ${request.requestNumber}`, html);
    }
  } catch (err) {
    console.error("SPV request-changes notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true };
}

// ── Resubmit after changes (requester edits + re-signs) ───────────────────────
// Restarts the whole chain from SPV_AWAITING_VERIFICATION. Keeps the same voucher number.
export async function resubmitSupplierPaymentRequest(requestId: string, formData: FormData): Promise<CreateVoucherResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  const { user } = session;

  const existing = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { attachments: { select: { id: true, docType: true, fileSize: true } } },
  });
  if (!existing) return { ok: false, error: "Voucher not found." };
  if (existing.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (existing.requesterId !== user.id) return { ok: false, error: "You are not the requester." };
  // Two windows share this action: a voluntary edit while still SPV_AWAITING_VERIFICATION
  // (status does not change - see the update below), or the changes-requested resubmit flow
  // (status restarts the chain at SPV_AWAITING_VERIFICATION). Mirrors updateRequest()'s
  // LM_REVIEW/CHANGES_REQUESTED split for PAYMENT/REIMBURSEMENT in app/actions/requests.ts.
  const isVoluntaryEdit = existing.status === "SPV_AWAITING_VERIFICATION";
  if (!isVoluntaryEdit && existing.status !== "CHANGES_REQUESTED") {
    return { ok: false, error: "This voucher is not open for editing." };
  }

  // Faculty Payments: if the Line Manager was the one who requested changes, resubmitting must
  // route back to SPV_AWAITING_LM_APPROVAL specifically, not the SPV default of
  // SPV_AWAITING_VERIFICATION - mirrors updateRequest()'s changesRequestedByStage routing for
  // PAYMENT/REIMBURSEMENT in app/actions/requests.ts, reusing the same field/enum value.
  const restartStatus: "SPV_AWAITING_VERIFICATION" | "SPV_AWAITING_LM_APPROVAL" =
    !isVoluntaryEdit && existing.changesRequestedByStage === "LINE_MANAGER"
      ? "SPV_AWAITING_LM_APPROVAL"
      : "SPV_AWAITING_VERIFICATION";

  const parsed = spvSchema.safeParse({
    voucherDate: formData.get("voucherDate"),
    paymentTypeMethod: formData.get("paymentTypeMethod"),
    payeeName: formData.get("payeeName"),
    vendorCode: formData.get("vendorCode") || undefined,
    payeeAddress: formData.get("payeeAddress"),
    payeeEmail: formData.get("payeeEmail") || undefined,
    invoiceNo: formData.get("invoiceNo"),
    invoiceDate: formData.get("invoiceDate"),
    description: formData.get("description"),
    currency: formData.get("currency"),
    amount: formData.get("amount"),
    amountInWords: formData.get("amountInWords"),
    glAccount: formData.get("glAccount") || undefined,
    costCentre: formData.get("costCentre") || undefined,
    accountingDept: formData.get("accountingDept") || undefined,
    projectCode: formData.get("projectCode") || undefined,
    payeeBankName: formData.get("payeeBankName") || undefined,
    bankAccountName: formData.get("bankAccountName") || undefined,
    bankAccountNumber: formData.get("bankAccountNumber") || undefined,
    bankReferenceNumber: formData.get("bankReferenceNumber") || undefined,
    signatureType: formData.get("signatureType"),
    signatureValue: formData.get("signatureValue"),
    signedDate: formData.get("signedDate"),
  });
  if (!parsed.success) {
    return { ok: false, error: "Please fix the errors below.", fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]> };
  }
  const data = parsed.data;

  // Attachment reconciliation: removals + additions, resulting invoice count must be 1-10.
  // Shared by both the voluntary-edit and changes-requested paths above - no separate logic
  // needed per path, since both just reconcile the same existing/new invoice sets.
  // removeAttachmentId is unrelated to how NEW files arrive - it always deletes
  // already-persisted Attachment rows by id, regardless of upload path.
  const removeIds = formData.getAll("removeAttachmentId").map(String).filter(Boolean);

  // Two supported paths for NEW files, exactly one used per submission (the client decides
  // based on isS3Configured()): the old server-action-proxied upload (raw File objects in
  // "invoice"/"supporting"), or Stage 3's direct-to-S3 path, where the client already
  // uploaded every file itself and sends back JSON-encoded key+docType references in
  // "attachmentRefs" instead. Ownership check uses `user.id` - safe here specifically
  // because this action already requires existing.requesterId === user.id above, before any
  // of this file logic runs, so `user.id` is always the same identity that requested the
  // presigned URLs client-side; there is no "someone else resubmitting on the requester's
  // behalf" scenario for this action.
  let newInvoices: File[] = [];
  let newUploadedRefs: UploadedFileRef[] = [];
  const attachmentRefsRaw = formData.get("attachmentRefs");
  if (typeof attachmentRefsRaw === "string") {
    const parsedRefs = parseUploadedFileRefs(attachmentRefsRaw);
    if (!parsedRefs) return { ok: false, error: "Invalid attachment reference." };
    const ownershipError = assertOwnedUploadKeys(parsedRefs, user.id);
    if (ownershipError) return { ok: false, error: ownershipError };
    newUploadedRefs = parsedRefs;
  } else {
    newInvoices = formData.getAll("invoice").filter(
      (f): f is File => f instanceof File && f.size > 0
    );
  }
  const newInvoiceCount = newInvoices.length + newUploadedRefs.filter((r) => r.docType === "Invoice").length;

  const keptInvoiceCount = existing.attachments.filter(
    (a) => a.docType === "Invoice" && !removeIds.includes(a.id),
  ).length;
  const resultingInvoiceCount = keptInvoiceCount + newInvoiceCount;
  if (resultingInvoiceCount === 0) {
    return { ok: false, error: "The invoice document is required." };
  }
  if (resultingInvoiceCount > 10) {
    return { ok: false, error: "Maximum 10 invoice attachments allowed - please remove some before adding more." };
  }

  // Total-per-submission cap (Stage 4) - KEPT existing attachments (excluding anything just
  // removed above) + every new file/ref across ALL categories combined. Old-path
  // supporting-document files are read again here (formData reads are idempotent) purely to
  // size them for this check, ahead of where they're otherwise read again below.
  const keptAttachmentSizes = existing.attachments
    .filter((a) => !removeIds.includes(a.id))
    .map((a) => a.fileSize);
  const supportingFilesForSizeCheck = formData.getAll("supporting").filter(
    (f): f is File => f instanceof File && f.size > 0
  );
  const totalSizeError = assertTotalUploadSize([
    ...keptAttachmentSizes,
    ...newInvoices.map((f) => f.size),
    ...supportingFilesForSizeCheck.map((f) => f.size),
    ...newUploadedRefs.map((r) => r.fileSize),
  ]);
  if (totalSizeError) return { ok: false, error: totalSizeError };

  // Apply removals (only attachments belonging to this request)
  if (removeIds.length > 0) {
    await db.attachment.deleteMany({ where: { id: { in: removeIds }, requestId } });
  }

  // Add new invoices + supporting documents. newUploadedRefs (Stage 3) and the file-based
  // lists below (old path) are mutually exclusive.
  for (const ref of newUploadedRefs) {
    await db.attachment.create({
      data: { requestId, fileUrl: `/api/uploads/${ref.key}`, fileName: ref.fileName, fileSize: ref.fileSize, docType: ref.docType ?? "Other" },
    });
  }
  for (const file of newInvoices) {
    const { url, fileName, fileSize } = await uploadAttachment(file, requestId);
    await db.attachment.create({ data: { requestId, fileUrl: url, fileName, fileSize, docType: "Invoice" } });
  }
  const supportingUploads = formData.getAll("supporting");
  const supportingTypes = formData.getAll("supportingType");
  for (let i = 0; i < supportingUploads.length; i++) {
    const f = supportingUploads[i];
    if (f instanceof File && f.size > 0) {
      const { url, fileName, fileSize } = await uploadAttachment(f, requestId);
      await db.attachment.create({ data: { requestId, fileUrl: url, fileName, fileSize, docType: (supportingTypes[i] as string) || "Other" } });
    }
  }

  // Update all voucher fields, restart the chain
  await db.paymentRequest.update({
    where: { id: requestId },
    data: {
      status: restartStatus,
      changesRequestedByStage: null,
      description: data.description,
      amount: new Prisma.Decimal(data.amount),
      currency: data.currency,
      businessJustification: data.description,
      neededByDate: new Date(data.voucherDate),
      paymentTypeMethod: data.paymentTypeMethod,
      payeeName: data.payeeName,
      vendorCode: data.vendorCode || null,
      payeeAddress: data.payeeAddress,
      payeeEmail: data.payeeEmail || null,
      invoiceNo: data.invoiceNo,
      invoiceDate: new Date(data.invoiceDate),
      amountInWords: data.amountInWords,
      glAccount: data.glAccount || null,
      costCentre: data.costCentre || null,
      accountingDept: data.accountingDept || null,
      projectCode: data.projectCode || null,
      payeeBankName: data.payeeBankName || null,
      bankAccountName: data.bankAccountName || null,
      bankAccountNumber: data.bankAccountNumber || null,
      bankReferenceNumber: data.bankReferenceNumber || null,
      // Finance Use Only stays cleared until Finance re-verifies
      paymentReference: null,
      postingDate: null,
      processedByName: null,
    },
  });

  // Prepared By signature: on the changes-requested path the old one was already wiped by
  // requestVoucherChanges, so this is a fresh create. On the voluntary-edit path the original
  // PREPARED_BY row from creation is still there (nothing wipes it), and the @@unique
  // ([paymentRequestId, role]) constraint means a plain create would throw - upsert handles
  // both cases identically: re-sign in place for a voluntary edit, fresh row after a wipe.
  await db.voucherSignature.upsert({
    where: { paymentRequestId_role: { paymentRequestId: requestId, role: "PREPARED_BY" } },
    create: {
      paymentRequestId: requestId,
      role: "PREPARED_BY",
      signedById: user.id,
      signatureType: data.signatureType,
      signatureValue: data.signatureValue,
      signedAt: new Date(data.signedDate),
    },
    update: {
      signedById: user.id,
      signatureType: data.signatureType,
      signatureValue: data.signatureValue,
      signedAt: new Date(data.signedDate),
    },
  });
  await db.user.update({
    where: { id: user.id },
    data: data.signatureType === "TYPED"
      ? { lastTypedSignature: data.signatureValue }
      : { lastUploadedSignature: data.signatureValue },
  });

  // Voluntary edit reads exactly like PAYMENT/REIMBURSEMENT's voluntary edit ("Request edited",
  // via the type-agnostic REQUEST_UPDATED action already in ACTION_LABEL) - SPV_RESUBMITTED stays
  // exactly as it was for the changes-requested path ("Voucher edited and resubmitted"), unchanged.
  await db.auditLog.create({
    data: isVoluntaryEdit
      ? { requestId, actorId: user.id, action: "REQUEST_UPDATED", metadata: {} }
      : { requestId, actorId: user.id, action: "SPV_RESUBMITTED", metadata: { newStatus: restartStatus } },
  });

  // Notify whoever must act next: the Line Manager if this Faculty Payment restarts at their
  // stage, otherwise the entity's Finance Team as before.
  try {
    if (restartStatus === "SPV_AWAITING_LM_APPROVAL") {
      const requesterUser = await db.user.findUnique({ where: { id: user.id }, select: { lineManagerId: true } });
      if (requesterUser?.lineManagerId) {
        await createNotification(
          requesterUser.lineManagerId,
          "Faculty Payment resubmitted for your approval",
          `Voucher ${existing.requestNumber} was updated and resubmitted.`,
          requestId,
          `/requests/${requestId}`,
        );
      }
    } else {
      const ft = await getSpvNotificationTargets(existing.company ?? null);
      await createNotificationForMany(
        ft.map((f) => f.id),
        "Voucher resubmitted for verification",
        `Voucher ${existing.requestNumber} was updated and resubmitted.`,
        requestId,
        `/requests/${requestId}`,
      );
      const ftEmails = ft.map((f) => f.email).filter(Boolean) as string[];
      if (ftEmails.length > 0) {
        const viewUrl = `${process.env.NEXT_PUBLIC_APP_URL}/vouchers/${requestId}/process`;
        const html = spvResubmittedToFinanceTeam(
          user.name ?? user.email ?? "",
          existing.requestNumber ?? requestId,
          existing.payeeName ?? "-",
          formatCurrency(Number(existing.amount), existing.currency),
          viewUrl,
        );
        await sendEmail(ftEmails, `Supplier Payment Voucher Resubmitted - ${existing.requestNumber}`, html);
      }
    }
  } catch (err) {
    console.error("SPV resubmit notification failed:", err);
  }

  revalidateVoucherViews(requestId);
  return { ok: true, id: requestId };
}

// ── Withdraw (requester only, SPV_AWAITING_VERIFICATION only) ────────────────
// Mirrors withdrawRequest() in app/actions/requests.ts - same audit-log-only
// pattern (no notification/email is sent for withdrawal there either).
export async function withdrawVoucher(requestId: string): Promise<VoucherSignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    select: { requesterId: true, requestType: true, status: true },
  });
  if (!request) return { ok: false, error: "Voucher not found." };
  if (request.requestType !== "SUPPLIER_PAYMENT") return { ok: false, error: "Not a supplier payment voucher." };
  if (request.requesterId !== session.user.id) return { ok: false, error: "You can only withdraw your own vouchers." };
  if (request.status !== "SPV_AWAITING_VERIFICATION") {
    return { ok: false, error: "This voucher cannot be withdrawn at its current stage." };
  }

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

  revalidateVoucherViews(requestId);
  return { ok: true };
}
