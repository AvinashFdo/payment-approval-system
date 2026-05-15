import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { ApprovalTimeline } from "@/components/approval-timeline";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequestById } from "@/lib/data/requests";
import { WithdrawButton } from "./withdraw-button";
import { db } from "@/lib/db";
import {
  formatCurrency, formatDate, formatDateTime,
  shortId, humanCompany,
} from "@/lib/format";

interface Props { params: Promise<{ id: string }> }

const ACTION_LABEL: Record<string, string> = {
  REQUEST_CREATED:            "Request submitted",
  REQUEST_UPDATED:            "Request edited",
  REQUEST_WITHDRAWN:          "Request withdrawn by requester",
  APPROVAL_APPROVED:          "Approved",
  APPROVAL_REJECTED:          "Rejected",
  PAYMENT_COMPLETED:          "Payment completed",
  APPROVAL_CHANGES_REQUESTED: "Changes requested",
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

  const EXEC_ROLES = ["CHAIRMAN", "CEO", "COO"];
  const canApprove =
    (user.role === "LINE_MANAGER" && request.status === "LM_REVIEW") ||
    (EXEC_ROLES.includes(user.role) && request.status === "EXEC_REVIEW" && request.assignedExecId === user.id) ||
    (user.role === "FINANCE_DIRECTOR" && request.status === "FD_REVIEW");

  const isRequester = request.requesterId === user.id;
  const canEdit = isRequester && request.status === "LM_REVIEW";
  const canWithdraw = isRequester && ["LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW"].includes(request.status);

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">

        {/* Breadcrumb + header */}
        <div className="mb-6">
          <Link href="/requests" className="text-sm text-indigo-600 hover:text-indigo-800">
            ← All Requests
          </Link>
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-gray-900">
                  Request {request.requestNumber || `#${shortId(request.id)}`}
                </h1>
                <StatusBadge status={request.status} />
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
                      <button className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors">
                        Edit
                      </button>
                    </Link>
                  )}
                  {canWithdraw && (
                    <WithdrawButton requestId={request.id} />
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
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* ── Left: details ─────────────────────────────────────────────── */}
          <div className="col-span-1 lg:col-span-2 space-y-6">
            <Card>
              <CardHeader><CardTitle>Request Information</CardTitle></CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                  {[
                    { label: "Payment Description",     value: request.description },
                    { label: "Payee / Vendor",          value: request.vendor },
                    { label: "Amount",                  value: formatCurrency(Number(request.amount), request.currency) },
                    { label: "Payment Frequency",        value: request.billingCycle },
                    { label: "Currency",                 value: request.currency },
                    { label: "Department",               value: request.department },
                    { label: "Company",                  value: humanCompany(request.company) },
                    { label: "Needed By",                value: formatDate(request.neededByDate) },
                  ].map(({ label, value }) => (
                    <div key={label}>
                      <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">{label}</dt>
                      <dd className="text-gray-900 font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-5 pt-5 border-t border-gray-100">
                  <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-2">
                    Business Justification
                  </dt>
                  <dd className="text-gray-700 text-sm leading-relaxed whitespace-pre-wrap">
                    {request.businessJustification}
                  </dd>
                </div>
              </CardContent>
            </Card>

            {/* Budget Assessment (shown once FD has reviewed) */}
            {request.budgetStatus && (() => {
              const fdApproval = request.approvals.find(
                (a: (typeof request.approvals)[number]) => a.stage === "FINANCE_DIRECTOR"
              );
              const isBudgeted = request.budgetStatus === "BUDGETED";
              return (
                <Card>
                  <CardHeader><CardTitle>Budget Assessment</CardTitle></CardHeader>
                  <CardContent>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                      <div>
                        <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Budget Status</dt>
                        <dd>
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                            isBudgeted
                              ? "bg-green-100 text-green-700"
                              : "bg-amber-100 text-amber-700"
                          }`}>
                            {isBudgeted ? "✓ Budgeted" : "⚠ Not Budgeted"}
                          </span>
                        </dd>
                      </div>
                      {fdApproval && (
                        <div>
                          <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">FD Reviewed By</dt>
                          <dd className="text-gray-900 font-medium">{fdApproval.approver.name}</dd>
                        </div>
                      )}
                      {!isBudgeted && request.budgetJustification && (
                        <div className="col-span-2">
                          <dt className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Justification</dt>
                          <dd className="text-gray-700 leading-relaxed whitespace-pre-wrap">{request.budgetJustification}</dd>
                        </div>
                      )}
                    </dl>
                  </CardContent>
                </Card>
              );
            })()}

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
                    }) => (
                      <li key={log.id} className="flex gap-3 text-sm">
                        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
                          <svg className="h-3 w-3" fill="currentColor" viewBox="0 0 24 24">
                            <circle cx="12" cy="12" r="4" />
                          </svg>
                        </div>
                        <div>
                          <p className="font-medium text-gray-900">
                            {ACTION_LABEL[log.action] ?? log.action}
                          </p>
                          <p className="text-xs text-gray-500 mt-0.5">
                            {actorMap[log.actorId] ?? log.actorId} · {formatDateTime(log.createdAt)}
                          </p>
                        </div>
                      </li>
                    ))}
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
                />
              </CardContent>
            </Card>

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
                    href={request.receipt.fileUrl}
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

            {/* Attachments */}
            {(request.attachments?.length ?? 0) > 0 && (
              <Card>
                <CardHeader><CardTitle>Attachments</CardTitle></CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {request.attachments.map((att) => (
                      <li key={att.id}>
                        <a
                          href={att.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 text-sm text-indigo-600 hover:text-indigo-800"
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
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
          </div>
        </div>
      </main>
    </AppShell>
  );
}
