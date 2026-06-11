import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPaymentForProcessing } from "@/lib/data/payments";
import { PaymentForm } from "./payment-form";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { getCardMonthBalance } from "@/lib/card-balance";
import { formatCurrency, formatDate, shortId, humanCompany, getCycleDueDate } from "@/lib/format";

interface Props { params: Promise<{ id: string }> }

export default async function PaymentDetailPage({ params }: Props) {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;
  const { id } = await params;

  const request = await getPaymentForProcessing(id, user.id);
  if (!request) notFound();

  const isReimbursement = request.requestType === "REIMBURSEMENT";

  const fdApproval = request.approvals
    .filter((a) => a.stage === "FINANCE_DIRECTOR")
    .at(-1);

  const now = new Date();
  const cardBalance = request.creditCard
    ? await getCardMonthBalance(request.creditCard.id, now.getMonth() + 1, now.getFullYear())
    : null;

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* Breadcrumb */}
        <div>
          <Link href="/payments" className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Payment Queue
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">
              {isReimbursement
                ? `Process Reimbursement ${request.requestNumber || `#${shortId(request.id)}`}`
                : `Process Payment ${request.requestNumber || `#${shortId(request.id)}`}`}
            </h1>
            {request.totalCycles && request.totalCycles > 1 && (
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-3 py-1 text-sm font-semibold text-indigo-700">
                Cycle {request.currentCycle ?? 1} of {request.totalCycles} — {request.billingCycle}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            {isReimbursement
              ? "Confirm the bank transfer has been made and close the request."
              : "Complete the payment and upload proof of transaction."}
          </p>
        </div>

        {/* Approved request details */}
        <Card>
          <CardHeader>
            <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
              Approved Request Details
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-sm">
              {[
                { label: "Requester",    value: request.requester.name },
                { label: "Department",   value: request.requester.department ?? "—" },
                { label: "Company",      value: humanCompany(request.requester.company) },
                { label: "Description",  value: request.description },
                isReimbursement
                  ? { label: "Expense Date", value: request.expenseDate ? formatDate(request.expenseDate) : "—" }
                  : { label: "Payee / Vendor", value: request.vendor ?? "—" },
                { label: "Approved By",  value: fdApproval?.approver.name ?? "—" },
                {
                  label: "Approved Amount",
                  value: formatCurrency(Number(request.amount), request.currency),
                },
                { label: "Currency",     value: request.currency },
                { label: "Due Date",     value: formatDate(request.neededByDate) },
              ].map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-1">{label}</dt>
                  <dd className="font-medium text-gray-900">{value}</dd>
                </div>
              ))}
            </dl>
            {request.businessJustification && (
              <div className="mt-5 pt-5 border-t border-gray-100">
                <dt className="text-xs font-medium uppercase tracking-wide text-gray-400 mb-2">
                  Business Justification
                </dt>
                <dd className="text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
                  {request.businessJustification}
                </dd>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Expense Receipt (submitted by requester) — reimbursements only */}
        {isReimbursement && request.reimbursementReceipt && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Expense Receipt (submitted by requester)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 mb-3">
                <p className="text-xs text-amber-700 font-medium">
                  Review this receipt before processing the bank transfer.
                </p>
              </div>
              <a href={request.reimbursementReceipt} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 hover:bg-amber-100 transition-colors">
                <svg className="h-5 w-5 shrink-0 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span className="font-medium">View Expense Receipt</span>
              </a>
            </CardContent>
          </Card>
        )}

        {/* Payment Card (assigned by FD) — hidden for reimbursements */}
        {!isReimbursement && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Payment Card (selected by Finance Director)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {request.creditCard ? (
                <CreditCardDisplay
                  last4={request.creditCard.last4}
                  cardHolder={request.creditCard.cardHolder}
                  expiryMonth={request.creditCard.expiryMonth ?? undefined}
                  expiryYear={request.creditCard.expiryYear ?? undefined}
                  colorScheme={request.creditCard.colorScheme}
                  isActive={request.creditCard.isActive}
                  remainingBalance={cardBalance?.remainingBalance}
                  totalAvailable={cardBalance?.totalLimit}
                  totalSpent={cardBalance?.totalSpent}
                  compact
                />
              ) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                  <p className="text-sm font-medium text-amber-800">No card assigned</p>
                  <p className="text-xs text-amber-600 mt-0.5">
                    Contact the Finance Director to assign a payment card before processing.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Recurring cycle progress */}
        {request.totalCycles && request.totalCycles > 1 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold flex items-center justify-between">
                <span>Payment Cycle Progress</span>
                <span className="normal-case text-xs font-medium text-gray-500">
                  {(request.currentCycle ?? 1) - 1} of {request.totalCycles} completed
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {/* Progress bar */}
              <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden mb-4">
                <div
                  className="h-2 rounded-full bg-indigo-500 transition-all"
                  style={{
                    width: `${Math.round(
                      (((request.currentCycle ?? 1) - 1) / request.totalCycles) * 100
                    )}%`,
                  }}
                />
              </div>
              {/* Cycle rows — built from totalCycles count so all cycles show even if DB rows pending */}
              <ol className="space-y-2">
                {Array.from({ length: request.totalCycles }, (_, i) => {
                  const cycleNum = i + 1;
                  const currentCycle = request.currentCycle ?? 1;
                  const isActive = cycleNum === currentCycle;
                  const isCompleted = cycleNum < currentCycle;
                  const cycleRecord = request.recurringCycles?.find(
                    (c) => c.cycleNumber === cycleNum
                  );
                  const cycleDue = getCycleDueDate(request.neededByDate, request.billingCycle, cycleNum);

                  return (
                    <li
                      key={cycleNum}
                      className={[
                        "flex items-center justify-between rounded-lg px-3 py-2 text-sm",
                        isActive
                          ? "bg-indigo-50 border border-indigo-200 ring-1 ring-indigo-300"
                          : isCompleted
                          ? "bg-gray-50 border border-gray-100"
                          : "border border-dashed border-gray-200",
                      ].join(" ")}
                    >
                      <div className="flex items-center gap-2.5">
                        {/* Circle indicator */}
                        <div className={[
                          "h-6 w-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold",
                          isCompleted
                            ? "bg-green-500 text-white"
                            : isActive
                            ? "bg-indigo-600 text-white"
                            : "bg-gray-200 text-gray-500",
                        ].join(" ")}>
                          {isCompleted ? "✓" : cycleNum}
                        </div>
                        <div>
                          <p className={`font-medium ${isActive ? "text-indigo-900" : isCompleted ? "text-gray-500" : "text-gray-400"}`}>
                            Cycle {cycleNum}
                            {isActive && (
                              <span className="ml-2 inline-flex items-center rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                                Processing now
                              </span>
                            )}
                          </p>
                          <p className={`text-xs mt-0.5 ${isCompleted ? "text-gray-400" : isActive ? "text-indigo-600" : "text-gray-400"}`}>
                            {isCompleted && cycleRecord?.completedAt
                              ? `Completed ${formatDate(cycleRecord.completedAt)}`
                              : `Due ${formatDate(cycleDue)}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {cycleRecord?.fileUrl && (
                          <a
                            href={cycleRecord.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            Receipt →
                          </a>
                        )}
                        <span className={[
                          "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
                          isCompleted
                            ? "bg-green-100 text-green-700"
                            : isActive
                            ? "bg-indigo-100 text-indigo-700"
                            : "bg-gray-100 text-gray-400",
                        ].join(" ")}>
                          {isCompleted ? "Completed" : isActive ? "Active" : "Pending"}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        )}

        {/* Payment form + checklist */}
        <PaymentForm
          requestId={request.id}
          currentCycle={request.currentCycle ?? 1}
          totalCycles={request.totalCycles ?? null}
          isReimbursement={isReimbursement}
        />
      </main>
    </AppShell>
  );
}
