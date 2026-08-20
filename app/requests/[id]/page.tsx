import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { ApprovalTimeline } from "@/components/approval-timeline";
import { SpvProgress } from "@/components/spv-detail";
import { SpvVoucherView } from "@/components/spv-voucher-view";
import { SpvDecisionActions } from "@/components/spv-decision-actions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LocalTimestamp } from "@/components/local-timestamp";
import { getRequestById } from "@/lib/data/requests";
import { WithdrawButton } from "./withdraw-button";
import { SpvWithdrawButton } from "./spv-withdraw-button";
import { CancelRecurringButton } from "./cancel-recurring-button";
import { db } from "@/lib/db";
import {
  formatCurrency, formatDate,
  shortId, humanCompany, humanDepartment, getCycleDueDate, downloadUrl,
} from "@/lib/format";

interface Props { params: Promise<{ id: string }> }

const ACTION_LABEL: Record<string, string> = {
  REQUEST_CREATED:            "Request submitted",
  REQUEST_UPDATED:            "Request edited",
  REQUEST_RESUBMITTED:        "Request edited and resubmitted",
  REQUEST_WITHDRAWN:          "Request withdrawn by requester",
  REQUEST_CANCELLED:          "Recurring payment cancelled",
  APPROVAL_APPROVED:          "Approved",
  APPROVAL_REJECTED:          "Rejected",
  PAYMENT_COMPLETED:          "Payment completed",
  CYCLE_COMPLETED:            "Payment cycle completed",
  APPROVAL_CHANGES_REQUESTED: "Changes requested",
  SPV_LM_APPROVED:            "Approved by Line Manager",
  SPV_VERIFIED:               "Verified by Finance Team",
  SPV_APPROVED:               "Approved by Executive",
  SPV_HOA_APPROVED:           "Approved by Head of Academics",
  SPV_FD_SIGNED:              "Signed by Finance Director",
  SPV_PAYMENT_COMPLETED:      "Payment completed",
  SPV_REJECTED:               "Voucher rejected",
  SPV_CHANGES_REQUESTED:      "Changes requested",
  SPV_RESUBMITTED:            "Voucher edited and resubmitted",
};

export default async function RequestDetailPage({ params }: Props) {
  const session = await requireActiveUser();
  const { user } = session;
  const { id } = await params;

  const request = await getRequestById(id, user.id, user.role);
  if (!request) notFound();

  // Fetch actor names for audit log (actorId is just a string, no relation)
  const actorIds = Array.from(new Set(request.auditLogs?.map((l: { actorId: string }) => l.actorId) ?? []));
  const actors = actorIds.length
    ? await db.user.findMany({
        where: { id: { in: actorIds } },
        select: { id: true, name: true },
      })
    : [];
  const actorMap = Object.fromEntries(actors.map((a) => [a.id, a.name]));

  const isReimbursement = request.requestType === "REIMBURSEMENT";
  const isSpv = request.requestType === "SUPPLIER_PAYMENT";

  // Fetch future auto-scheduled balance entries so FD/FT can see remaining cycle count.
  // FT is scoped to their own company (or FD-submitted requests), same as their other queues.
  const canCancelRecurring =
    user.role === "FINANCE_DIRECTOR" ||
    (user.role === "FINANCE_TEAM" &&
      (request.requester.role === "FINANCE_DIRECTOR" || !user.company || request.requester.company === user.company));
  const showCancelButton =
    canCancelRecurring &&
    !isReimbursement &&
    !isSpv &&
    (request.totalCycles ?? 0) > 1 &&
    request.status === "COMPLETED";

  // Auto-scheduled entries use note: "Auto-deducted - Cycle X of N - REQ-2026-NNNN"
  // Match by requestNumber (or fallback to id) using contains, not exact match
  const noteIdentifier = request.requestNumber ?? request.id;
  const futureBalanceEntries = showCancelButton
    ? await db.cardBalanceEntry.findMany({
        where: {
          type: "PAYMENT",
          note: { contains: noteIdentifier },
          createdAt: { gt: new Date() },
        },
        select: { amount: true },
      })
    : [];


  const EXEC_ROLES = ["CHAIRMAN", "CEO", "COO"];
  const canApprove =
    (user.role === "LINE_MANAGER" && request.status === "LM_REVIEW") ||
    (EXEC_ROLES.includes(user.role) && request.status === "EXEC_REVIEW" && request.assignedExecId === user.id) ||
    (user.role === "FINANCE_DIRECTOR" && request.status === "FD_REVIEW");

  const isRequester = request.requesterId === user.id;
  // SPV's voluntary-edit window is SPV_AWAITING_VERIFICATION (before Finance Team verifies);
  // PAYMENT/REIMBURSEMENT's is LM_REVIEW (before the Line Manager acts). Written explicitly per
  // type rather than relying on "PAYMENT/REIMBURSEMENT can never hold an SPV_* status anyway".
  const canEdit = isRequester && (
    request.status === "CHANGES_REQUESTED" ||
    (isSpv ? request.status === "SPV_AWAITING_VERIFICATION" : request.status === "LM_REVIEW")
  );
  const canWithdraw = isRequester && ["LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW", "CHANGES_REQUESTED"].includes(request.status);
  const canWithdrawSpv = isRequester && isSpv && request.status === "SPV_AWAITING_VERIFICATION";

  // ── SPV signing: determine if the current user must act at this stage ──────────
  const requesterIsFD = request.requester.role === "FINANCE_DIRECTOR";
  const ftEntityMatch = requesterIsFD || !user.company || request.requester.company === user.company;
  let spvSignStage: "LM_APPROVE" | "VERIFY" | "APPROVE" | "HOA_APPROVE" | "FD" | null = null;
  if (isSpv) {
    if (user.role === "LINE_MANAGER" && request.status === "SPV_AWAITING_LM_APPROVAL" && request.requester.lineManagerId === user.id) {
      spvSignStage = "LM_APPROVE";
    } else if (user.role === "FINANCE_TEAM" && request.status === "SPV_AWAITING_VERIFICATION" && ftEntityMatch) {
      spvSignStage = "VERIFY";
    } else if (EXEC_ROLES.includes(user.role) && request.status === "SPV_AWAITING_APPROVAL" && request.assignedExecId === user.id) {
      spvSignStage = "APPROVE";
    } else if (user.role === "HEAD_OF_ACADEMICS" && request.status === "SPV_AWAITING_HOA_APPROVAL") {
      spvSignStage = "HOA_APPROVE";
    } else if (user.role === "FINANCE_DIRECTOR" && request.status === "SPV_AWAITING_FD") {
      spvSignStage = "FD";
    }
  }
  const mySignatures = spvSignStage
    ? await db.user.findUnique({
        where: { id: user.id },
        select: { lastTypedSignature: true, lastUploadedSignature: true },
      })
    : null;

  // Serializable voucher payload for the SPV client view
  const spvVoucher = isSpv
    ? {
        id: request.id,
        requestNumber: request.requestNumber || `#${shortId(request.id)}`,
        company: humanCompany(request.company),
        paymentTypeMethod: request.paymentTypeMethod,
        voucherDateISO: request.neededByDate.toISOString(),
        payeeName: request.payeeName,
        vendorCode: request.vendorCode,
        payeeAddress: request.payeeAddress,
        payeeEmail: request.payeeEmail,
        invoiceNo: request.invoiceNo,
        invoiceDateISO: request.invoiceDate ? request.invoiceDate.toISOString() : null,
        description: request.description,
        currency: request.currency,
        amount: Number(request.amount),
        amountInWords: request.amountInWords,
        glAccount: request.glAccount,
        costCentre: request.costCentre,
        accountingDept: request.accountingDept,
        projectCode: request.projectCode,
        payeeBankName: request.payeeBankName,
        bankAccountName: request.bankAccountName,
        bankAccountNumber: request.bankAccountNumber,
        bankReferenceNumber: request.bankReferenceNumber,
        paymentReference: request.paymentReference,
        postingDateISO: request.postingDate ? request.postingDate.toISOString() : null,
        processedByName: request.processedByName,
        voucherPdfUrl: request.voucherPdfUrl,
        spvExecRoute: request.spvExecRoute,
        status: request.status,
      }
    : null;
  const spvSignatures = request.voucherSignatures.map((s) => ({
    role: s.role,
    signatureType: s.signatureType,
    signatureValue: s.signatureValue,
    signedAt: s.signedAt,
    signedBy: s.signedBy ? { id: s.signedBy.id, name: s.signedBy.name } : null,
  }));

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        {/* Changes Requested banner */}
        {request.status === "CHANGES_REQUESTED" && (() => {
          const changesApproval = [...request.approvals]
            .reverse()
            .find((a: (typeof request.approvals)[number]) => a.decision === "CHANGES_REQUESTED");
          return (
            <div className="mb-6 rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-4">
              <div className="flex items-start gap-3">
                <span className="text-yellow-500 text-lg leading-5 shrink-0">⚠</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-yellow-800">Changes Requested</p>
                  {changesApproval && (
                    <>
                      <p className="text-sm text-yellow-700 mt-0.5">
                        <span className="font-medium">{changesApproval.approver.name}</span> requested changes
                        on {formatDate(changesApproval.createdAt)}.
                      </p>
                      {changesApproval.comment && (
                        <p className="mt-1.5 text-sm text-yellow-800 bg-yellow-100 rounded px-2.5 py-1.5 italic">
                          &ldquo;{changesApproval.comment}&rdquo;
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Rejected banner (SPV) */}
        {isSpv && request.status === "REJECTED" && (() => {
          const rejection = [...request.approvals]
            .reverse()
            .find((a: (typeof request.approvals)[number]) => a.decision === "REJECTED");
          return (
            <div className="mb-6 rounded-lg border border-red-300 bg-red-50 px-4 py-4">
              <div className="flex items-start gap-3">
                <span className="text-red-500 text-lg leading-5 shrink-0">⚠</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-red-800">Voucher Rejected</p>
                  {rejection && (
                    <>
                      <p className="text-sm text-red-700 mt-0.5">
                        <span className="font-medium">{rejection.approver.name}</span> rejected this voucher
                        on {formatDate(rejection.createdAt)}.
                      </p>
                      {rejection.comment && (
                        <p className="mt-1.5 text-sm text-red-800 bg-red-100 rounded px-2.5 py-1.5 italic">
                          &ldquo;{rejection.comment}&rdquo;
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Header */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-bold text-gray-900">
                  Request {request.requestNumber || `#${shortId(request.id)}`}
                </h1>
                <StatusBadge status={request.status} />
                <RequestTypeBadge requestType={request.requestType} variant="header" />
              </div>
              <p className="text-sm text-gray-500 mt-0.5">
                Submitted by <span className="font-medium">{request.requester.name}</span> · {formatDate(request.createdAt)}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {request.status === "WITHDRAWN" ? (
                <div className="rounded-lg border border-gray-200 bg-gray-100 px-4 py-2 text-sm text-gray-600">
                  This request was withdrawn by the requester
                </div>
              ) : (
                <>
                  {canEdit && (
                    <Link href={`/requests/${request.id}/edit`}>
                      <button className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                        request.status === "CHANGES_REQUESTED"
                          ? "border-yellow-300 bg-yellow-50 text-yellow-800 hover:bg-yellow-100"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                      }`}>
                        {request.status === "CHANGES_REQUESTED" ? "Edit & Resubmit" : "Edit"}
                      </button>
                    </Link>
                  )}
                  {canWithdraw && (
                    <WithdrawButton requestId={request.id} />
                  )}
                  {canWithdrawSpv && (
                    <SpvWithdrawButton requestId={request.id} />
                  )}
                  {canApprove && (
                    <Link href={`/approvals/${request.id}`}>
                      <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 transition-colors">
                        Review &amp; Approve →
                      </button>
                    </Link>
                  )}
                </>
              )}
            </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ── Left: details ─────────────────────────────────────────────── */}
          <div className="col-span-1 lg:col-span-2 space-y-6">
            {isSpv && spvVoucher ? (
              /* SPV: voucher sections + in-place signing (Approval & Authorization) */
              <SpvVoucherView
                voucher={spvVoucher}
                signatures={spvSignatures}
                signStage={spvSignStage}
                userName={user.name ?? user.email ?? ""}
                previousTyped={mySignatures?.lastTypedSignature ?? null}
                previousUploaded={mySignatures?.lastUploadedSignature ?? null}
              />
            ) : (
            <Card>
              <CardHeader>
                <CardTitle>
                  {isReimbursement ? "Reimbursement Information" : "Request Information"}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                  {isReimbursement ? (
                    <>
                      {[
                        { label: "Expense Description", value: request.description },
                        { label: "Amount",              value: formatCurrency(Number(request.amount), request.currency) },
                        { label: "Currency",            value: request.currency },
                        { label: "Department",          value: humanDepartment(request.department) },
                        { label: "Company",             value: humanCompany(request.company) },
                      ].map(({ label, value }) => (
                        <div key={label}>
                          <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">{label}</dt>
                          <dd className="text-gray-900 font-medium">{value}</dd>
                        </div>
                      ))}
                      {request.expenseDate && (
                        <div>
                          <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Expense Date</dt>
                          <dd className="text-gray-900 font-medium">{formatDate(request.expenseDate)}</dd>
                        </div>
                      )}
                      {request.reimbursementMethod && (
                        <div>
                          <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Payment Method</dt>
                          <dd>
                            {request.reimbursementMethod === "CREDIT_CARD" ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                                💳 Credit Card
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-700">
                                🏦 Bank Transfer
                              </span>
                            )}
                          </dd>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {[
                        { label: "Payment Description", value: request.description },
                        { label: "Payee / Vendor",      value: request.vendor },
                        { label: "Amount",              value: formatCurrency(Number(request.amount), request.currency) },
                        { label: "Payment Frequency",   value: request.billingCycle },
                        { label: "Currency",            value: request.currency },
                        { label: "Department",          value: humanDepartment(request.department) },
                        { label: "Company",             value: humanCompany(request.company) },
                        { label: "Needed By",           value: formatDate(request.neededByDate) },
                      ].map(({ label, value }) => (
                        <div key={label}>
                          <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">{label}</dt>
                          <dd className="text-gray-900 font-medium">{value}</dd>
                        </div>
                      ))}
                    </>
                  )}
                </dl>
                {!isReimbursement && (
                  <div className="mt-5 pt-5 border-t border-gray-200">
                    <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                      Business Justification
                    </dt>
                    <dd className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap">
                      {request.businessJustification}
                    </dd>
                  </div>
                )}
              </CardContent>
            </Card>
            )}

            {/* Expense Receipt (reimbursements - uploaded by requester at submission)
                LEGACY PATH - untouched: only renders when no Attachment rows exist for this
                request (pre-multi-attachment requests, e.g. REQ-2026-0003/0004). Do not modify
                the markup below; only the surrounding condition may change. */}
            {isReimbursement && request.reimbursementReceipt && (request.attachments?.length ?? 0) === 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Expense Receipt
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <a
                    href={request.reimbursementReceipt}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 hover:bg-amber-100 transition-colors"
                  >
                    <svg className="h-5 w-5 shrink-0 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                    </svg>
                    <span className="font-medium">View Expense Receipt →</span>
                    <svg className="ml-auto h-4 w-4 shrink-0 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                </CardContent>
              </Card>
            )}

            {/* Expense Receipts (reimbursements with multi-file Attachment rows) */}
            {isReimbursement && (request.attachments?.length ?? 0) > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Expense Receipts (submitted by requester)
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {request.attachments.map((att) => (
                      <li key={att.id}>
                        <a
                          href={downloadUrl(att.fileUrl, att.fileName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 text-sm text-amber-700 hover:text-amber-900"
                        >
                          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                              d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                          </svg>
                          {att.fileName}
                        </a>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {/* Budget Source (set by requester at submission - hidden for reimbursements) */}
            {!isReimbursement && !isSpv && (request.budgetSource || request.budgetJustification) && (
              <Card>
                <CardHeader><CardTitle>Budget Source</CardTitle></CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                    <div>
                      <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Budget Source</dt>
                      <dd>
                        {request.budgetSource ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                            {request.budgetSource.name}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                            Other
                          </span>
                        )}
                      </dd>
                    </div>
                    {!request.budgetSource && request.budgetJustification && (
                      <div className="col-span-2">
                        <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Justification</dt>
                        <dd className="text-gray-700 leading-relaxed whitespace-pre-wrap">{request.budgetJustification}</dd>
                      </div>
                    )}
                  </dl>
                </CardContent>
              </Card>
            )}

            {/* Payment Cycles (recurring requests only) */}
            {!isReimbursement && !isSpv && (request.totalCycles ?? 1) > 1 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    Payment Cycles
                    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                      {request.billingCycle}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="pb-2 text-left text-xs font-semibold text-gray-400 uppercase tracking-wide">Cycle</th>
                        <th className="pb-2 text-left text-xs font-semibold text-gray-400 uppercase tracking-wide">Status</th>
                        <th className="pb-2 text-left text-xs font-semibold text-gray-400 uppercase tracking-wide">Date</th>
                        <th className="pb-2 text-left text-xs font-semibold text-gray-400 uppercase tracking-wide">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {Array.from({ length: request.totalCycles ?? 1 }, (_, i) => {
                        const cycleNum = i + 1;
                        const cycle1Record = request.recurringCycles?.find((c: { cycleNumber: number }) => c.cycleNumber === 1);
                        const baseDate = cycle1Record?.completedAt ?? request.neededByDate;
                        const cycleDate = getCycleDueDate(baseDate, request.billingCycle ?? "monthly", cycleNum);
                        const isCompleted = cycleNum === 1 && cycle1Record?.status === "COMPLETED";
                        const isCancelled = request.status === "CANCELLED" && cycleNum > 1;
                        const isAutoScheduled = cycleNum > 1 && !isCancelled;
                        return (
                          <tr key={cycleNum} className="py-2">
                            <td className="py-2 font-medium text-gray-900">#{cycleNum}</td>
                            <td className="py-2">
                              <span className={[
                                "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
                                isCompleted ? "bg-green-100 text-green-700" :
                                isCancelled ? "bg-red-100 text-red-700" :
                                isAutoScheduled ? "bg-gray-100 text-gray-400" :
                                "bg-indigo-100 text-indigo-700",
                              ].join(" ")}>
                                {isCompleted ? "✓ Completed" : isCancelled ? "✗ Cancelled" : isAutoScheduled ? "Auto-scheduled" : "Pending"}
                              </span>
                            </td>
                            <td className="py-2 text-gray-500 text-xs">
                              {isCancelled ? "-" : isCompleted && cycle1Record?.completedAt
                                ? formatDate(cycle1Record.completedAt)
                                : formatDate(cycleDate)}
                            </td>
                            <td className="py-2">
                              {!isCancelled && cycle1Record?.fileUrl && cycle1Record?.fileName ? (
                                <a
                                  href={downloadUrl(cycle1Record.fileUrl, cycle1Record.fileName)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-indigo-600 hover:text-indigo-800 text-xs font-medium"
                                >
                                  View →
                                </a>
                              ) : "-"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Cancel future cycles (FD only, COMPLETED recurring, has future entries) */}
                  {showCancelButton && futureBalanceEntries.length > 0 && (
                    <div className="mt-4 pt-4 border-t border-gray-200">
                      <p className="text-xs text-gray-500 mb-2">
                        {futureBalanceEntries.length} future auto-scheduled cycle{futureBalanceEntries.length !== 1 ? "s" : ""} remaining on the card statement.
                      </p>
                      <CancelRecurringButton
                        requestId={request.id}
                        remainingCycles={futureBalanceEntries.length}
                        currency={request.currency}
                        amountPerCycle={Number(request.amount)}
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* History / Audit log */}
            <Card>
              <CardHeader><CardTitle>History</CardTitle></CardHeader>
              <CardContent>
                {(request.auditLogs?.length ?? 0) === 0 ? (
                  <p className="text-sm text-gray-400">No history yet.</p>
                ) : (
                  <ol className="space-y-4">
                    {(request.auditLogs ?? []).map((log: {
                      id: string; action: string; actorId: string;
                      metadata: unknown; createdAt: Date;
                    }) => {
                      const isResubmit = log.action === "REQUEST_RESUBMITTED";
                      const isChangesReq = log.action === "APPROVAL_CHANGES_REQUESTED" || log.action === "SPV_CHANGES_REQUESTED";
                      // Captured on the audit log entry itself at the time of the action (regular
                      // flow writes it as metadata.comment, SPV as metadata.comment or metadata.reason
                      // depending on action) - stays visible in History permanently, independent of
                      // the request's current status. Not just changes-requested: SPV approve/sign
                      // actions now carry an optional comment the same way, and reject's mandatory
                      // reason is surfaced here too - any action with a non-empty comment shows it.
                      const commentRaw = log.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata)
                        ? (log.metadata as Record<string, unknown>).comment ?? (log.metadata as Record<string, unknown>).reason
                        : null;
                      const commentText = typeof commentRaw === "string" && commentRaw.trim() ? commentRaw : null;
                      return (
                        <li key={log.id} className="flex gap-3 text-sm">
                          <div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                            isResubmit
                              ? "bg-amber-50 text-amber-600"
                              : isChangesReq
                              ? "bg-yellow-50 text-yellow-600"
                              : "bg-indigo-50 text-indigo-600"
                          }`}>
                            {isResubmit ? (
                              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5}
                                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                              </svg>
                            ) : (
                              <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
                                <circle cx="12" cy="12" r="4" />
                              </svg>
                            )}
                          </div>
                          <div>
                            <p className={`font-medium ${isResubmit ? "text-amber-800" : "text-gray-900"}`}>
                              {ACTION_LABEL[log.action] ?? log.action}
                            </p>
                            <p className="text-xs text-gray-500 mt-0.5">
                              {actorMap[log.actorId] ?? log.actorId} · <LocalTimestamp date={log.createdAt} />
                            </p>
                            {commentText && (
                              <p className={`mt-1.5 text-sm rounded border px-2.5 py-1.5 italic ${
                                isChangesReq
                                  ? "text-yellow-800 bg-yellow-50 border-yellow-200"
                                  : "text-gray-700 bg-gray-50 border-gray-200"
                              }`}>
                                &ldquo;{commentText}&rdquo;
                              </p>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ── Right: timeline ───────────────────────────────────────────── */}
          <div className="space-y-4">
            <Card>
              <CardHeader><CardTitle>Approval Progress</CardTitle></CardHeader>
              <CardContent>
                {isSpv ? (
                  <SpvProgress
                    status={request.status}
                    requesterName={request.requester.name}
                    assignedExecName={request.assignedExec?.name}
                    signatures={request.voucherSignatures}
                    spvExecRoute={request.spvExecRoute}
                  />
                ) : (
                  <ApprovalTimeline
                    status={request.status}
                    requesterRole={request.requester.role}
                    approvals={request.approvals.map((a: (typeof request.approvals)[number]) => ({
                      stage: a.stage,
                      decision: a.decision,
                      comment: a.comment,
                      createdAt: a.createdAt,
                      approver: { name: a.approver.name },
                    }))}
                    requesterName={request.requester.name}
                    createdAt={request.createdAt}
                    assignedFinanceMember={request.assignedFinanceMember}
                    assignedExec={request.assignedExec}
                    changesRequestedByStage={request.changesRequestedByStage}
                    department={request.department}
                    requestType={request.requestType}
                  />
                )}
              </CardContent>
            </Card>

            {/* SPV reject / request-changes — acting role only, below the route/progress panel */}
            {spvSignStage && (
              <SpvDecisionActions requestId={request.id} stage={spvSignStage} />
            )}

            {/* Receipt (COMPLETED requests) */}
            {request.receipt && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Payment Receipt
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <a
                    href={downloadUrl(request.receipt.fileUrl, request.receipt.fileName)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 hover:bg-green-100 transition-colors"
                  >
                    <svg className="h-5 w-5 shrink-0 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <div className="min-w-0">
                      <p className="font-medium truncate">{request.receipt.fileName}</p>
                      <p className="text-xs text-green-600 mt-0.5">
                        {(request.receipt.fileSize / 1024).toFixed(1)} KB · uploaded {formatDate(request.receipt.uploadedAt)}
                      </p>
                    </div>
                    <svg className="ml-auto h-4 w-4 shrink-0 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                </CardContent>
              </Card>
            )}

            {/* Attachments (PAYMENT requests only - REIMBURSEMENT uses the Expense Receipts section above) */}
            {!isReimbursement && (request.attachments?.length ?? 0) > 0 && (
              <Card>
                <CardHeader><CardTitle>Attachments</CardTitle></CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {request.attachments.map((att) => (
                      <li key={att.id}>
                        <a
                          href={downloadUrl(att.fileUrl, att.fileName)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-800"
                        >
                          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                              d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
                          </svg>
                          {att.docType ? (
                            <span>
                              <span className="font-medium text-gray-700">{att.docType}</span>
                              <span className="text-gray-400"> - </span>
                              {att.fileName}
                            </span>
                          ) : (
                            att.fileName
                          )}
                        </a>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
