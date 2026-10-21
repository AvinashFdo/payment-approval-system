import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequestById } from "@/lib/data/requests";
import { SpvSignatures } from "@/components/spv-detail";
import { VoucherProcessPanel } from "@/components/voucher-process-panel";
import { getRequirePaymentReceipt } from "@/lib/settings";
import { formatCurrency, formatDate, shortId, humanCompany, downloadUrl } from "@/lib/format";

interface Props { params: Promise<{ id: string }> }

export default async function VoucherProcessPage({ params }: Props) {
  const session = await requireRole("FINANCE_TEAM");
  const { user } = session;
  const { id } = await params;

  const request = await getRequestById(id, user.id, user.role);
  if (!request || request.requestType !== "SUPPLIER_PAYMENT") notFound();

  // Once completed, processing is done - send to the read-only detail view
  if (request.status === "COMPLETED") redirect(`/requests/${id}`);
  if (request.status !== "PENDING_PAYMENT") notFound();

  // Entity guard (FD-submitted vouchers visible to both entities' FT)
  const requesterIsFD = request.requester.role === "FINANCE_DIRECTOR";
  if (!requesterIsFD && user.company && request.requester.company !== user.company) notFound();

  // A lone "-" is treated exactly like empty everywhere paymentReference is written or
  // checked (see verifyAndSignVoucher/completeVoucherPayment) - normalized here too, purely
  // defensively, in case a pre-fix record still has the literal "-" stored from before this
  // normalization existed.
  const requireReceipt = await getRequirePaymentReceipt();
  const paymentReference = request.paymentReference?.trim() === "-" ? null : request.paymentReference;

  const summary: [string, string][] = [
    ["Voucher No.", request.requestNumber || `#${shortId(request.id)}`],
    ["Date", formatDate(request.neededByDate)],
    ["Payee", request.payeeName ?? "-"],
    ["Amount", formatCurrency(Number(request.amount), request.currency)],
    ["Payment Type", request.paymentTypeMethod ?? "-"],
    ["Company", humanCompany(request.company)],
    ["Description", request.description],
    // Only shown here if Finance already recorded one at verification - if not, the
    // processing panel offers an input for it instead of duplicating an empty row here.
    ...(paymentReference ? ([["Payment Reference", paymentReference]] as [string, string][]) : []),
  ];

  return (
    <AppShell user={user}>
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900">
              Process Voucher {request.requestNumber || `#${shortId(request.id)}`}
            </h1>
            <StatusBadge status={request.status} />
            <span className="inline-flex items-center rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-semibold text-teal-700">
              Supplier Payment Voucher
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            Submitted by <span className="font-medium">{request.requester.name}</span> · {formatDate(request.createdAt)}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left: summary + signatures */}
          <div className="col-span-1 lg:col-span-2 space-y-6">
            <Card>
              <CardHeader><CardTitle>Voucher Summary</CardTitle></CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 text-sm">
                  {summary.map(([label, value]) => (
                    <div key={label}>
                      <dt className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">{label}</dt>
                      <dd className="text-sm font-medium text-gray-900 whitespace-pre-wrap">{value}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>

            {/* Supporting Documents - every Attachment row regardless of docType (Invoice,
                Purchase Order, Goods Received Note, Receipt, Other). Shown before Approval &
                Authorization so Finance Team reviews the documents before processing payment. */}
            {(request.attachments?.length ?? 0) > 0 && (
              <Card>
                <CardHeader><CardTitle>Supporting Documents</CardTitle></CardHeader>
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

            <Card>
              <CardHeader><CardTitle>Approval &amp; Authorization</CardTitle></CardHeader>
              <CardContent>
                <SpvSignatures signatures={request.voucherSignatures} spvExecRoute={request.spvExecRoute} status={request.status} />
              </CardContent>
            </Card>
          </div>

          {/* Right: processing action */}
          <div className="space-y-4">
            <VoucherProcessPanel
              requestId={request.id}
              pdfUrl={request.voucherPdfUrl}
              requestNumber={request.requestNumber || `#${shortId(request.id)}`}
              currentPaymentReference={paymentReference}
              requireReceipt={requireReceipt}
            />
          </div>
        </div>
      </main>
    </AppShell>
  );
}
