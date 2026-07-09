import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { RequestTypeBadge } from "@/components/request-type-badge";
import { ApprovalTimeline } from "@/components/approval-timeline";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequestById } from "@/lib/data/requests";
import { getFinanceTeamMembers, getExecUsers } from "@/lib/data/users";
import { getCardMonthBalance } from "@/lib/card-balance";
import { db } from "@/lib/db";
import { ApprovalActions } from "./approval-actions";
import {
  formatCurrency, formatDate, shortId, humanCompany, downloadUrl,
} from "@/lib/format";
type ApprovalStage = "LINE_MANAGER" | "EXEC" | "FINANCE_DIRECTOR";

const EXEC_ROLES = ["CHAIRMAN", "CEO", "COO"] as const;

interface Props { params: Promise<{ id: string }> }

export default async function ApprovalDetailPage({ params }: Props) {
  const session = await requireRole("LINE_MANAGER", "FINANCE_DIRECTOR", "CHAIRMAN", "CEO", "COO");
  const { user } = session;
  const { id } = await params;

  const request = await getRequestById(id, user.id, user.role);
  if (!request) notFound();

  const isLineManager = user.role === "LINE_MANAGER";
  const isFinanceDirector = user.role === "FINANCE_DIRECTOR";
  const isExec = (EXEC_ROLES as readonly string[]).includes(user.role);

  const canAct =
    (isLineManager && request.status === "LM_REVIEW") ||
    (isExec && request.status === "EXEC_REVIEW" && request.assignedExecId === user.id) ||
    (isFinanceDirector && request.status === "FD_REVIEW");

  const stage: ApprovalStage = isFinanceDirector
    ? "FINANCE_DIRECTOR"
    : isExec
    ? "EXEC"
    : "LINE_MANAGER";

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const isReimbursement = request.requestType === "REIMBURSEMENT";

  const [financeTeamMembers, execUsers, rawActiveCards] = await Promise.all([
    isFinanceDirector
      ? getFinanceTeamMembers(
          request.requester.role === "FINANCE_DIRECTOR"
            ? undefined
            : (request.requester.company ?? undefined)
        )
      : Promise.resolve([]),
    isLineManager ? getExecUsers(request.requester.company) : Promise.resolve([]),
    isFinanceDirector
      ? db.creditCard.findMany({ where: { isActive: true }, orderBy: { createdAt: "asc" } })
      : Promise.resolve([]),
  ]);

  const activeCards = await Promise.all(
    rawActiveCards.map(async (card) => {
      const bal = await getCardMonthBalance(card.id, currentMonth, currentYear, card.currency);
      return {
        id: card.id,
        last4: card.last4,
        cardHolder: card.cardHolder,
        expiryMonth: card.expiryMonth ?? undefined,
        expiryYear: card.expiryYear ?? undefined,
        colorScheme: card.colorScheme,
        currency: card.currency,
        bankName: card.bankName ?? undefined,
        isActive: card.isActive,
        remainingBalance: bal.remainingBalance,
        totalAvailable: bal.totalLimit,
        totalSpent: bal.totalSpent,
      };
    })
  );

  const requestInfoFields = isReimbursement
    ? [
        { label: "Expense Description", value: request.description },
        { label: "Amount",              value: formatCurrency(Number(request.amount), request.currency) },
        { label: "Currency",            value: request.currency },
        { label: "Department",          value: request.department },
        { label: "Company",             value: humanCompany(request.company) },
      ]
    : [
        { label: "Payment Description", value: request.description },
        { label: "Payee / Vendor",       value: request.vendor },
        { label: "Amount",               value: formatCurrency(Number(request.amount), request.currency) },
        { label: "Payment Frequency",    value: request.billingCycle },
        { label: "Currency",             value: request.currency },
        { label: "Department",           value: request.department },
        { label: "Company",              value: humanCompany(request.company) },
        { label: "Needed By",            value: formatDate(request.neededByDate) },
      ];

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        {/* Breadcrumb + header */}
        <div className="mb-6">
          <Link href="/approvals" className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Back to Approvals
          </Link>
          <div className="mt-3 flex items-center justify-between flex-wrap gap-3">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-gray-900">
                  Review Request {request.requestNumber || `#${shortId(request.id)}`}
                </h1>
                <StatusBadge status={request.status} />
                <RequestTypeBadge requestType={request.requestType} variant="header" />
              </div>
              <p className="text-sm text-gray-500 mt-0.5">
                Submitted by <span className="font-medium">{request.requester.name}</span>{" "}
                · {humanCompany(request.requester.company)} · {formatDate(request.createdAt)}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ── Left: request details ──────────────────────────────────────── */}
          <div className="col-span-1 lg:col-span-2 space-y-6">
            <Card>
              <CardHeader><CardTitle>Request Information</CardTitle></CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                  {requestInfoFields.map(({ label, value }) => (
                    <div key={label}>
                      <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">{label}</dt>
                      <dd className="text-gray-900 font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>

                {/* Payment Schedule - recurring payments only */}
                {!isReimbursement && request.totalCycles != null && request.totalCycles > 1 && (
                  <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600 mb-1">
                      Recurring Payment
                    </p>
                    <p className="text-sm font-medium text-indigo-900">
                      {request.billingCycle} &times; {request.totalCycles} cycles
                    </p>
                    <p className="text-xs text-indigo-700 mt-0.5">
                      Total commitment:{" "}
                      <span className="font-semibold">
                        {formatCurrency(Number(request.amount) * request.totalCycles, request.currency)}
                      </span>
                    </p>
                  </div>
                )}

                {/* Expense Date (reimbursements only) */}
                {request.requestType === "REIMBURSEMENT" && request.expenseDate && (
                  <div className="mt-4 pt-4 border-t border-gray-100">
                    <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Expense Date</dt>
                    <dd className="text-gray-900 font-medium text-sm">{formatDate(request.expenseDate)}</dd>
                  </div>
                )}

                <div className="mt-5 pt-5 border-t border-gray-100">
                  <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                    Business Justification
                  </dt>
                  <dd className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap">
                    {request.businessJustification}
                  </dd>
                </div>

                {/* Budget Source - hidden for reimbursements */}
                {request.requestType !== "REIMBURSEMENT" && (request.budgetSource || request.budgetJustification) && (
                  <div className="mt-5 pt-5 border-t border-gray-100 space-y-2">
                    <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                      Budget Source
                    </dt>
                    <dd>
                      {request.budgetSource ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                          {request.budgetSource.name}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                          Not Budgeted
                        </span>
                      )}
                    </dd>
                    {!request.budgetSource && request.budgetJustification && (
                      <dd className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap">
                        {request.budgetJustification}
                      </dd>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Expense Receipt (submitted by requester)
                LEGACY PATH - untouched: only renders when no Attachment rows exist for this
                request (pre-multi-attachment requests, e.g. REQ-2026-0003/0004). Do not modify
                the markup below; only the surrounding condition may change. */}
            {request.reimbursementReceipt && (request.attachments?.length ?? 0) === 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-amber-700">
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Expense Receipt (submitted by requester)
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <a href={request.reimbursementReceipt} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 hover:bg-amber-100 transition-colors">
                    <svg className="h-5 w-5 shrink-0 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                    <span className="font-medium">View Expense Receipt</span>
                  </a>
                </CardContent>
              </Card>
            )}

            {/* Expense Receipts (submitted by requester) - reimbursements with multi-file Attachment rows */}
            {isReimbursement && (request.attachments?.length ?? 0) > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-amber-700">
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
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
                          {att.fileName}
                        </a>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {/* Prior approvals */}
            {request.approvals.length > 0 && (
              <Card>
                <CardHeader><CardTitle>Prior Decisions</CardTitle></CardHeader>
                <CardContent>
                  <ol className="space-y-4">
                    {request.approvals.map((a: (typeof request.approvals)[number]) => (
                      <li key={a.id} className="flex gap-3 text-sm">
                        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                          <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
                            <circle cx="12" cy="12" r="4" />
                          </svg>
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">
                            {a.decision === "APPROVED" ? "Approved" : a.decision === "REJECTED" ? "Rejected" : "Changes Requested"}{" "}
                            by {a.approver.name}
                          </p>
                          {a.comment && (
                            <p className="text-gray-600 mt-0.5 italic">&ldquo;{a.comment}&rdquo;</p>
                          )}
                          <p className="text-xs text-gray-400 mt-0.5">
                            {a.stage === "LINE_MANAGER"
                              ? "Line Manager"
                              : a.stage === "EXEC"
                              ? "Executive"
                              : "Finance Director"}{" "}
                            · {formatDate(a.createdAt)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            )}
          </div>

          {/* ── Right: timeline + actions ──────────────────────────────────── */}
          <div className="space-y-4">
            <Card>
              <CardHeader><CardTitle>Approval Progress</CardTitle></CardHeader>
              <CardContent>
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
                />
              </CardContent>
            </Card>

            {canAct ? (
              <Card>
                <CardHeader><CardTitle>Your Decision</CardTitle></CardHeader>
                <CardContent>
                  <ApprovalActions
                    requestId={request.id}
                    requesterId={request.requesterId}
                    stage={stage}
                    isFinanceDirector={isFinanceDirector}
                    isLineManager={isLineManager}
                    financeTeamMembers={financeTeamMembers.map((m) => ({
                      id: m.id,
                      name: m.name ?? m.email,
                    }))}
                    execUsers={execUsers.map((m) => ({
                      id: m.id,
                      name: m.name ?? m.email,
                      role: m.role,
                    }))}
                    department={request.department ?? undefined}
                    activeCards={activeCards}
                    isReimbursement={isReimbursement}
                    totalCycles={request.totalCycles ?? undefined}
                    amount={Number(request.amount)}
                    currency={request.currency}
                    billingCycle={request.billingCycle ?? undefined}
                  />
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="py-6">
                  <p className="text-sm text-gray-500 text-center">
                    {request.status === "REJECTED"
                      ? "This request has been rejected."
                      : request.status === "COMPLETED"
                      ? "This request has been completed."
                      : "No action required from you at this stage."}
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
