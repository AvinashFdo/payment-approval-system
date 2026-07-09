import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getRequestById } from "@/lib/data/requests";
import { SpvSignatures } from "@/components/spv-detail";
import { VoucherProcessPanel } from "@/components/voucher-process-panel";
import { formatCurrency, formatDate, shortId, humanCompany } from "@/lib/format";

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

  const summary: [string, string][] = [
    ["Voucher No.", request.requestNumber || `#${shortId(request.id)}`],
    ["Date", formatDate(request.neededByDate)],
    ["Payee", request.payeeName ?? "-"],
    ["Amount", formatCurrency(Number(request.amount), request.currency)],
    ["Payment Type", request.paymentTypeMethod ?? "-"],
    ["Company", humanCompany(request.company)],
    ["Description", request.description],
  ];

  return (
    <AppShell user={user}>
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link href="/payments" className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Back to Payments
          </Link>
          <div className="mt-3 flex items-center gap-3 flex-wrap">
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

            <Card>
              <CardHeader><CardTitle>Approval &amp; Authorization</CardTitle></CardHeader>
              <CardContent>
                <SpvSignatures signatures={request.voucherSignatures} />
              </CardContent>
            </Card>
          </div>

          {/* Right: processing action */}
          <div className="space-y-4">
            <VoucherProcessPanel
              requestId={request.id}
              pdfUrl={request.voucherPdfUrl}
              requestNumber={request.requestNumber || `#${shortId(request.id)}`}
            />
          </div>
        </div>
      </main>
    </AppShell>
  );
}
