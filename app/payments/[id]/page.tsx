import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getPaymentForProcessing } from "@/lib/data/payments";
import { PaymentForm } from "./payment-form";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { getCardMonthBalance } from "@/lib/card-balance";
import { formatCurrency, formatDate, shortId, humanCompany } from "@/lib/format";

interface Props { params: Promise<{ id: string }> }

export default async function PaymentDetailPage({ params }: Props) {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;
  const { id } = await params;

  const request = await getPaymentForProcessing(id, user.id);
  if (!request) notFound();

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
          <h1 className="mt-3 text-2xl font-bold text-gray-900">
            Process Payment {request.requestNumber || `#${shortId(request.id)}`}
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Complete the payment and upload proof of transaction.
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
                { label: "Payee / Vendor", value: request.vendor },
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

        {/* Payment Card (assigned by FD) */}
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
                expiryMonth={request.creditCard.expiryMonth}
                expiryYear={request.creditCard.expiryYear}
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

        {/* Payment form + checklist */}
        <PaymentForm requestId={request.id} />
      </main>
    </AppShell>
  );
}
