import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { overdueReminderToApprover, overdueReminderToFinanceTeam } from "@/lib/email-templates";
import { Company, RequestStatus } from "@prisma/client";

// Daily overdue-approval reminder. Intended to be triggered once a day at 8:00 AM Sri Lanka
// time (02:30 UTC) by an external AWS EventBridge Scheduler rule hitting this route with the
// shared secret below - no infrastructure for that scheduling lives in this repo, this route is
// only the receiving end. Sends ONE consolidated email per person per day to every approver
// with at least one overdue item in their own queue: Line Managers, the Finance Director,
// Finance Team members, executives (CEO / COO / CHAIRMAN) and the Head of Academics.

// An item is overdue once it has been in the person's queue for this many hours or more. With
// the job running once at 8:00 AM, an item that arrived at 3 PM the previous day is only 17 hours
// old and is NOT flagged today - it is flagged on tomorrow's run.
const OVERDUE_HOURS = 24;
const OVERDUE_MS = OVERDUE_HOURS * 60 * 60 * 1000;

const EXEC_ROLES: string[] = ["CEO", "COO", "CHAIRMAN"];

// Every status-entering AuditLog action this project writes stores the destination status
// under one of these three field names (see investigation: REQUEST_CREATED uses
// "initialStatus", REQUEST_RESUBMITTED/SPV_RESUBMITTED use "returnedToStage"/"newStatus"
// respectively, every APPROVAL_*/SPV_* transition uses "newStatus"). Checking all three
// covers every code path that can set a given status without needing to know here which
// specific action produced it.
function metadataMatchesStatus(metadata: unknown, status: string): boolean {
  if (!metadata || typeof metadata !== "object") return false;
  const m = metadata as Record<string, unknown>;
  return m.newStatus === status || m.initialStatus === status || m.returnedToStage === status;
}

// The precise moment a request entered its CURRENT status, per the investigation's confirmed
// finding that PaymentRequest.updatedAt is unreliable (it also bumps on unrelated later writes,
// e.g. voucherPdfUrl generation after an SPV reaches PENDING_PAYMENT). Falls back to "now" (never
// overdue) if no matching AuditLog row is found, so a data gap can only under-notify, never
// wrongly nag someone based on a guess.
async function getStatusEnteredAt(requestId: string, status: string): Promise<Date> {
  const logs = await db.auditLog.findMany({
    where: { requestId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, metadata: true },
  });
  for (const log of logs) {
    if (metadataMatchesStatus(log.metadata, status)) return log.createdAt;
  }
  return new Date();
}

async function isOverdue(requestId: string, status: string, cutoff: Date): Promise<boolean> {
  const enteredAt = await getStatusEnteredAt(requestId, status);
  return enteredAt <= cutoff;
}

// Idempotency: a dedicated ReminderLog row per (userId, dateKey) - deliberately NOT an AuditLog
// row. This event is about one person on one day, not about any specific PaymentRequest, and
// AuditLog.requestId is NOT NULL - forcing an arbitrary anchor request there previously caused a
// confusing, misattributed entry to appear in that request's History timeline (see the review
// that flagged this). requestIds is kept purely for auditability, not as a relation.
async function alreadySentToday(userId: string, dateKey: string): Promise<boolean> {
  const existing = await db.reminderLog.findUnique({
    where: { userId_dateKey: { userId, dateKey } },
    select: { id: true },
  });
  return !!existing;
}

async function recordReminderSent(userId: string, dateKey: string, requestIds: string[]): Promise<void> {
  await db.reminderLog.create({
    data: { userId, dateKey, requestIds },
  });
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error("[cron/reminders] CRON_SECRET is not configured - refusing to run.");
    return NextResponse.json({ error: "Not configured" }, { status: 500 });
  }

  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  const approvalsUrl = `${appUrl}/approvals`;
  const paymentsUrl = `${appUrl}/payments`;
  const cutoff = new Date(Date.now() - OVERDUE_MS);
  const dateKey = new Date().toISOString().slice(0, 10);

  let remindersSent = 0;
  const skippedAlreadySent: string[] = [];

  // ── Line Manager ────────────────────────────────────────────────────────────
  // Same shape as getPendingApprovals's LINE_MANAGER branch (lib/data/requests.ts) - LM_REVIEW
  // (standard Payment/Reimbursement) plus SPV_AWAITING_LM_APPROVAL (Faculty Payments and the NC
  // Line Manager stage are both this one status - see lib/constants/departments.ts), scoped by
  // requester.lineManagerId.
  const lmCandidates = await db.paymentRequest.findMany({
    where: {
      OR: [
        { status: RequestStatus.LM_REVIEW },
        { status: RequestStatus.SPV_AWAITING_LM_APPROVAL, requestType: "SUPPLIER_PAYMENT" },
      ],
      requester: { lineManagerId: { not: null } },
    },
    select: { id: true, status: true, requester: { select: { lineManagerId: true } } },
  });

  const overdueByLm = new Map<string, string[]>();
  for (const req of lmCandidates) {
    const lmId = req.requester.lineManagerId;
    if (!lmId) continue;
    if (await isOverdue(req.id, req.status, cutoff)) {
      overdueByLm.set(lmId, [...(overdueByLm.get(lmId) ?? []), req.id]);
    }
  }

  for (const [lmId, requestIds] of Array.from(overdueByLm.entries())) {
    if (await alreadySentToday(lmId, dateKey)) {
      skippedAlreadySent.push(lmId);
      continue;
    }
    const lm = await db.user.findUnique({ where: { id: lmId }, select: { email: true, status: true, role: true } });
    if (!lm || lm.status !== "ACTIVE" || lm.role !== "LINE_MANAGER" || !lm.email) continue;
    await sendEmail(lm.email, "Pending Approvals Awaiting Your Action", overdueReminderToApprover(requestIds.length, approvalsUrl));
    await recordReminderSent(lmId, dateKey, requestIds);
    remindersSent++;
  }

  // ── Finance Director ─────────────────────────────────────────────────────────
  // Same shape as getPendingApprovals's FINANCE_DIRECTOR branch - FD_REVIEW plus
  // SPV_AWAITING_FD, global (no company scoping - FD covers both entities).
  const fdCandidates = await db.paymentRequest.findMany({
    where: {
      OR: [
        { status: RequestStatus.FD_REVIEW },
        { status: RequestStatus.SPV_AWAITING_FD, requestType: "SUPPLIER_PAYMENT" },
      ],
    },
    select: { id: true, status: true },
  });

  const overdueFdRequestIds: string[] = [];
  for (const req of fdCandidates) {
    if (await isOverdue(req.id, req.status, cutoff)) overdueFdRequestIds.push(req.id);
  }

  if (overdueFdRequestIds.length > 0) {
    const activeFds = await db.user.findMany({
      where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
      select: { id: true, email: true },
    });
    for (const fd of activeFds) {
      if (await alreadySentToday(fd.id, dateKey)) {
        skippedAlreadySent.push(fd.id);
        continue;
      }
      if (!fd.email) continue;
      await sendEmail(fd.email, "Pending Approvals Awaiting Your Action", overdueReminderToApprover(overdueFdRequestIds.length, approvalsUrl));
      await recordReminderSent(fd.id, dateKey, overdueFdRequestIds);
      remindersSent++;
    }
  }

  // ── Finance Team ─────────────────────────────────────────────────────────────
  // Two independent overdue buckets, matching getPendingApprovals's FINANCE_TEAM branch
  // (SPV_AWAITING_VERIFICATION) and getAssignedPayments (PENDING_PAYMENT) - both company-scoped,
  // and both visible to every Finance Team member of that company regardless of
  // assignedFinanceMemberId (an unassigned item is still "in their queue"), plus FD-submitted
  // requests (requester.company is null) which are visible to every entity's Finance Team.
  const verificationCandidates = await db.paymentRequest.findMany({
    where: { status: RequestStatus.SPV_AWAITING_VERIFICATION, requestType: "SUPPLIER_PAYMENT" },
    select: { id: true, status: true, requester: { select: { company: true, role: true } } },
  });
  const paymentCandidates = await db.paymentRequest.findMany({
    where: { status: RequestStatus.PENDING_PAYMENT },
    select: { id: true, status: true, requester: { select: { company: true, role: true } } },
  });

  const overdueVerificationByCompany = new Map<Company | "ANY", string[]>();
  for (const req of verificationCandidates) {
    if (!(await isOverdue(req.id, req.status, cutoff))) continue;
    const key: Company | "ANY" = req.requester.role === "FINANCE_DIRECTOR" || !req.requester.company ? "ANY" : req.requester.company;
    overdueVerificationByCompany.set(key, [...(overdueVerificationByCompany.get(key) ?? []), req.id]);
  }
  const overduePaymentByCompany = new Map<Company | "ANY", string[]>();
  for (const req of paymentCandidates) {
    if (!(await isOverdue(req.id, req.status, cutoff))) continue;
    const key: Company | "ANY" = req.requester.role === "FINANCE_DIRECTOR" || !req.requester.company ? "ANY" : req.requester.company;
    overduePaymentByCompany.set(key, [...(overduePaymentByCompany.get(key) ?? []), req.id]);
  }

  const financeTeamMembers = await db.user.findMany({
    where: { role: "FINANCE_TEAM", status: "ACTIVE" },
    select: { id: true, email: true, company: true },
  });

  for (const ft of financeTeamMembers) {
    // A Finance Team member with no company set is unrestricted (sees every company's items),
    // matching buildCompanyFilter/getPendingApprovals's own null-company fallback exactly.
    const verificationIds = ft.company
      ? [...(overdueVerificationByCompany.get("ANY") ?? []), ...(overdueVerificationByCompany.get(ft.company) ?? [])]
      : Array.from(overdueVerificationByCompany.values()).flat();
    const paymentIds = ft.company
      ? [...(overduePaymentByCompany.get("ANY") ?? []), ...(overduePaymentByCompany.get(ft.company) ?? [])]
      : Array.from(overduePaymentByCompany.values()).flat();
    const allIds = [...verificationIds, ...paymentIds];
    if (allIds.length === 0) continue;

    if (await alreadySentToday(ft.id, dateKey)) {
      skippedAlreadySent.push(ft.id);
      continue;
    }
    if (!ft.email) continue;

    await sendEmail(
      ft.email,
      "Pending Items Awaiting Your Action",
      overdueReminderToFinanceTeam(verificationIds.length, paymentIds.length, approvalsUrl, paymentsUrl),
    );
    await recordReminderSent(ft.id, dateKey, allIds);
    remindersSent++;
  }

  // ── Executives (CEO / COO / CHAIRMAN) ────────────────────────────────────────
  // Same shape as getPendingApprovals's exec branch - EXEC_REVIEW (Payment/Reimbursement) plus
  // SPV_AWAITING_APPROVAL (classic SPV), scoped to each exec's own queue via assignedExecId.
  // A Faculty Payment (SPV_AWAITING_HOA_APPROVAL) never matches here: the CEO is only informed
  // in that chain, never a gate, so it is not in her approval queue.
  const execCandidates = await db.paymentRequest.findMany({
    where: {
      assignedExecId: { not: null },
      OR: [
        { status: RequestStatus.EXEC_REVIEW },
        { status: RequestStatus.SPV_AWAITING_APPROVAL, requestType: "SUPPLIER_PAYMENT" },
      ],
    },
    select: { id: true, status: true, assignedExecId: true },
  });

  const overdueByExec = new Map<string, string[]>();
  for (const req of execCandidates) {
    const execId = req.assignedExecId;
    if (!execId) continue;
    if (await isOverdue(req.id, req.status, cutoff)) {
      overdueByExec.set(execId, [...(overdueByExec.get(execId) ?? []), req.id]);
    }
  }

  for (const [execId, requestIds] of Array.from(overdueByExec.entries())) {
    if (await alreadySentToday(execId, dateKey)) {
      skippedAlreadySent.push(execId);
      continue;
    }
    const exec = await db.user.findUnique({ where: { id: execId }, select: { email: true, status: true, role: true } });
    if (!exec || exec.status !== "ACTIVE" || !EXEC_ROLES.includes(exec.role) || !exec.email) continue;
    await sendEmail(exec.email, "Pending Approvals Awaiting Your Action", overdueReminderToApprover(requestIds.length, approvalsUrl));
    await recordReminderSent(execId, dateKey, requestIds);
    remindersSent++;
  }

  // ── Head of Academics ────────────────────────────────────────────────────────
  // Same shape as getPendingApprovals's HEAD_OF_ACADEMICS branch - SPV_AWAITING_HOA_APPROVAL,
  // status-driven with no per-request assignment (every active Head of Academics shares it).
  const hoaCandidates = await db.paymentRequest.findMany({
    where: { status: RequestStatus.SPV_AWAITING_HOA_APPROVAL, requestType: "SUPPLIER_PAYMENT" },
    select: { id: true, status: true },
  });

  const overdueHoaRequestIds: string[] = [];
  for (const req of hoaCandidates) {
    if (await isOverdue(req.id, req.status, cutoff)) overdueHoaRequestIds.push(req.id);
  }

  if (overdueHoaRequestIds.length > 0) {
    const activeHoas = await db.user.findMany({
      where: { role: "HEAD_OF_ACADEMICS", status: "ACTIVE" },
      select: { id: true, email: true },
    });
    for (const hoa of activeHoas) {
      if (await alreadySentToday(hoa.id, dateKey)) {
        skippedAlreadySent.push(hoa.id);
        continue;
      }
      if (!hoa.email) continue;
      await sendEmail(hoa.email, "Pending Approvals Awaiting Your Action", overdueReminderToApprover(overdueHoaRequestIds.length, approvalsUrl));
      await recordReminderSent(hoa.id, dateKey, overdueHoaRequestIds);
      remindersSent++;
    }
  }

  return NextResponse.json({
    ok: true,
    remindersSent,
    skippedAlreadySent: skippedAlreadySent.length,
  });
}
