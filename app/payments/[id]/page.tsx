import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPaymentForProcessing } from "@/lib/data/payments";
import { PaymentForm } from "./payment-form";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { getCardMonthBalance } from "@/lib/card-balance";
import { getRequirePaymentReceipt } from "@/lib/settings";
import { formatCurrency, formatDate, shortId, humanCompany, humanDepartment, getCycleDueDate, downloadUrl } from "@/lib/format";

interface Props { params: Promise<{ id: string }> }

export default async function PaymentDetailPage({ params }: Props) {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;
  const { id } = await params;

  const request = await getPaymentForProcessing(id, user.id, user.company ?? null);
  if (!request) notFound();

  const isReimbursement = request.requestType === "REIMBURSEMENT";
  const requireReceipt = await getRequirePaymentReceipt();

  const fdApproval = request.approvals
    .filter((a) => a.stage === "FINANCE_DIRECTOR")
    .at(-1);

  const now = new Date();
  const cardBalance = request.creditCard
    ? await getCardMonthBalance(request.creditCard.id, now.getMonth() + 1, now.getFullYear(), request.creditCard.currency)
    : null;

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">

        {/* Header */}
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-gray-900">
              {isReimbursement
                ? `Process Reimbursement ${request.requestNumber || `#${shortId(request.id)}`}`
                : `Process Payment ${request.requestNumber || `#${shortId(request.id)}`}`}
            </h1>
            {request.totalCycles && request.totalCycles > 1 && (
              <span className="inline-flex items-center rounded-full bg-indigo-100 px-3 py-1 text-sm font-semibold text-indigo-700">
                Cycle {request.currentCycle ?? 1} of {request.totalCycles} - {request.billingCycle}
              </span>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            {isReimbursement
              ? request.reimbursementMethod === "CREDIT_CARD"
                ? `Charge the assigned credit card${requireReceipt ? " and upload the receipt" : ""}.`
                : "Confirm the bank transfer has been made and close the request."
              : requireReceipt
                ? "Complete the payment and upload proof of transaction."
                : "Complete the payment. Uploading proof of transaction is optional right now."}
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
                { label: "Department",   value: humanDepartment(request.requester.department) },
                { label: "Company",      value: humanCompany(request.requester.company) },
                { label: "Description",  value: request.description },
                isReimbursement
                  ? { label: "Expense Date", value: request.expenseDate ? formatDate(request.expenseDate) : "-" }
                  : { label: "Payee / Vendor", value: request.vendor ?? "-" },
                { label: "Approved By",  value: fdApproval?.approver.name ?? "-" },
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
              <div className="mt-5 pt-5 border-t border-gray-200">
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

        {/* Payment Method - reimbursements only */}
        {isReimbursement && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Payment Method (set by Finance Director)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {request.reimbursementMethod === "CREDIT_CARD" ? (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3">
                  <p className="text-sm font-medium text-indigo-800">💳 Credit Card</p>
                  <p className="text-xs text-indigo-600 mt-0.5">
                    Process this reimbursement by charging the assigned credit card.
                  </p>
                </div>
              ) : (
                <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3">
                  <p className="text-sm font-medium text-teal-800">🏦 Bank Transfer</p>
                  <p className="text-xs text-teal-600 mt-0.5">
                    Process this reimbursement as a bank transfer to the employee.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Expense Receipt (submitted by requester)
            LEGACY PATH - untouched: only renders when no Attachment rows exist for this
            request (pre-multi-attachment requests). Do not modify the markup below; only
            the surrounding condition may change. */}
        {isReimbursement && request.reimbursementReceipt && (request.attachments?.length ?? 0) === 0 && (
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

        {/* Supporting documents (submitted by requester) - Expense Receipts for reimbursements,
            Quotations/Invoices for Credit Card Payments - same visual pattern for both, and the
            same plain indigo-link/docType-aware pattern as the SPV Supporting Documents card. */}
        {(request.attachments?.length ?? 0) > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                {isReimbursement ? "Expense Receipts (submitted by requester)" : "Supporting Documents (submitted by requester)"}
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

        {/* Payment Card (assigned by FD) - shown for all payment requests and credit card reimbursements */}
        {(!isReimbursement || request.reimbursementMethod === "CREDIT_CARD") && (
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
                  currency={request.creditCard.currency}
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

        {/* Recurring payment schedule */}
        {request.totalCycles && request.totalCycles > 1 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold flex items-center justify-between">
                <span>Payment Schedule</span>
                <span className="normal-case text-xs font-medium text-gray-500">
                  {request.totalCycles} cycles · {request.billingCycle}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-lg bg-indigo-50 border border-indigo-100 px-4 py-3 mb-4">
                <p className="text-xs text-indigo-800 font-medium">
                  Process Cycle 1 below. Cycles 2-{request.totalCycles} will be automatically recorded on the card statement once Cycle 1 is completed.
                </p>
              </div>
              <ol className="space-y-2">
                {/* Cycle 1 - active, handled by Finance Team */}
                {(() => {
                  const cycle1Record = request.recurringCycles?.find((c) => c.cycleNumber === 1);
                  const cycle1Due = getCycleDueDate(request.neededByDate, request.billingCycle, 1);
                  return (
                    <li
                      key={1}
                      className="flex items-center justify-between rounded-lg px-3 py-2 text-sm bg-indigo-50 border border-indigo-200 ring-1 ring-indigo-300"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="h-6 w-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold bg-indigo-600 text-white">
                          1
                        </div>
                        <div>
                          <p className="font-medium text-indigo-900">
                            Cycle 1
                            <span className="ml-2 inline-flex items-center rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              Process now
                            </span>
                          </p>
                          <p className="text-xs mt-0.5 text-indigo-600">
                            {cycle1Record?.completedAt
                              ? `Completed ${formatDate(cycle1Record.completedAt)}`
                              : `Due ${formatDate(cycle1Due)}`}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {cycle1Record?.fileUrl && (
                          <a
                            href={cycle1Record.fileName ? downloadUrl(cycle1Record.fileUrl, cycle1Record.fileName) : cycle1Record.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            Receipt →
                          </a>
                        )}
                        <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-indigo-100 text-indigo-700">
                          Active
                        </span>
                      </div>
                    </li>
                  );
                })()}
                {/* Cycles 2..N - auto-scheduled */}
                {Array.from({ length: request.totalCycles - 1 }, (_, i) => {
                  const cycleNum = i + 2;
                  const cycleDate = getCycleDueDate(request.neededByDate, request.billingCycle, cycleNum);
                  return (
                    <li
                      key={cycleNum}
                      className="flex items-center justify-between rounded-lg px-3 py-2 text-sm border border-dashed border-gray-200"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="h-6 w-6 shrink-0 rounded-full flex items-center justify-center text-xs font-bold bg-gray-200 text-gray-500">
                          {cycleNum}
                        </div>
                        <div>
                          <p className="font-medium text-gray-400">Cycle {cycleNum}</p>
                          <p className="text-xs mt-0.5 text-gray-400">
                            Auto-deducted on {formatDate(cycleDate)}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium bg-gray-100 text-gray-400">
                        Auto-scheduled
                      </span>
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
          reimbursementMethod={request.reimbursementMethod ?? undefined}
          requireReceipt={requireReceipt}
        />
      </main>
    </AppShell>
  );
}
