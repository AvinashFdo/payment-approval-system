"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate, downloadUrl } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SignatureCapture, type SignaturePayload } from "@/components/signature-capture";
import {
  SIGNATURE_BLOCKS,
  SignatureBlockShell,
  PendingSignatureBody,
  SignedSignatureBody,
  SignatureValueMark,
  type VoucherSig,
} from "@/components/spv-detail";
import {
  lmApproveAndSignVoucher,
  verifyAndSignVoucher,
  approveAndSignVoucher,
  hoaApproveAndSignVoucher,
  fdSignVoucher,
  type VoucherSignResult,
} from "@/app/actions/vouchers";

type SignStage = "LM_APPROVE" | "VERIFY" | "APPROVE" | "HOA_APPROVE" | "FD";

export interface VoucherData {
  id: string;
  requestNumber: string;
  company: string;
  paymentTypeMethod: string | null;
  voucherDateISO: string;
  payeeName: string | null;
  vendorCode: string | null;
  payeeAddress: string | null;
  payeeEmail: string | null;
  invoiceNo: string | null;
  invoiceDateISO: string | null;
  description: string;
  currency: string;
  amount: number;
  amountInWords: string | null;
  glAccount: string | null;
  costCentre: string | null;
  accountingDept: string | null;
  projectCode: string | null;
  payeeBankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankReferenceNumber: string | null;
  paymentReference: string | null;
  postingDateISO: string | null;
  processedByName: string | null;
  voucherPdfUrl: string | null;
  spvExecRoute: string | null;
  status: string;
}

interface Props {
  voucher: VoucherData;
  signatures: VoucherSig[];
  signStage: SignStage | null;
  userName: string;
  previousTyped?: string | null;
  previousUploaded?: string | null;
}

const STAGE_BLOCK: Record<SignStage, string> = {
  LM_APPROVE: "LM_APPROVED_BY",
  VERIFY: "VERIFIED_BY",
  APPROVE: "APPROVED_BY",
  HOA_APPROVE: "HEAD_OF_ACADEMICS_APPROVED_BY",
  FD: "RECEIVED_BY",
};
const STAGE_SUBMIT: Record<SignStage, string> = {
  LM_APPROVE: "Approve & Sign",
  VERIFY: "Verify & Sign",
  APPROVE: "Approve & Sign",
  HOA_APPROVE: "Approve & Sign",
  FD: "Sign & Complete Authorization",
};

function todayStr(): string {
  return new Date().toISOString().split("T")[0];
}
function fmtDate(iso: string | null): string {
  return iso ? formatDate(new Date(iso)) : "-";
}

// ── Presentational helpers (SPV detail readability) ───────────────────────────

function Group({ title, first, children }: { title: string; first?: boolean; children: React.ReactNode }) {
  return (
    <div className={first ? "" : "mt-6 border-t border-gray-200 pt-6"}>
      <h3 className="mb-4 text-sm font-semibold uppercase tracking-wider text-gray-700">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">{children}</dl>
    </div>
  );
}

function ReadField({ label, value, wide }: { label: string; value?: string | null; wide?: boolean }) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="mb-1 text-xs font-medium uppercase tracking-wide text-gray-400">{label}</dt>
      <dd className="text-sm font-medium text-gray-900 whitespace-pre-wrap">{value || "-"}</dd>
    </div>
  );
}

export function SpvVoucherView({ voucher, signatures, signStage, userName, previousTyped, previousUploaded }: Props) {
  const router = useRouter();

  // Finance Use Only editable state (verify stage only)
  const [paymentReference, setPaymentReference] = useState(voucher.paymentReference ?? "");
  const [postingDate, setPostingDate] = useState(voucher.postingDateISO ? voucher.postingDateISO.split("T")[0] : todayStr());
  const [processedBy, setProcessedBy] = useState(voucher.processedByName ?? userName);

  // Signature state (held until submit)
  const [signature, setSignature] = useState<SignaturePayload | null>(null);
  const [showCapture, setShowCapture] = useState(false);

  // Optional comment on approve/sign - same Approval-row storage as Reject/Request Changes'
  // (mandatory) reason, matching Payment/Reimbursement's approval UI pattern where the comment
  // box is always present and only required for the negative decisions.
  const [comment, setComment] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasBankDetails = !!(voucher.payeeBankName || voucher.bankAccountName || voucher.bankAccountNumber || voucher.bankReferenceNumber);
  const hasFinanceUseOnly = !!(voucher.paymentReference || voucher.postingDateISO || voucher.processedByName);
  const editingFinanceUse = signStage === "VERIFY";
  const activeBlockRole = signStage ? STAGE_BLOCK[signStage] : null;

  // spvExecRoute === "FD" means this voucher's department skips Exec Review entirely - there
  // was never an APPROVED_BY stage, so the block is omitted rather than shown pending. Note:
  // signStage can never be "APPROVE" when this is true - the backend never puts an FD-routed
  // voucher into SPV_AWAITING_APPROVAL, which is the only status that produces "APPROVE" (see
  // app/requests/[id]/page.tsx's spvSignStage derivation), so no extra guard is needed here.
  // HEAD_OF_ACADEMICS_APPROVED_BY is the mirror case - only ever shown for Faculty Payments,
  // mutually exclusive with APPROVED_BY.
  //
  // LM_APPROVED_BY is shared between two independent mechanisms - Faculty Payments (NEG,
  // spvExecRoute === "FACULTY") and the NC Line Manager approval stage (NC, spvExecRoute always
  // null) - so it is deliberately NOT gated on spvExecRoute. It needs a three-way distinction
  // instead of a plain boolean: signed (show done), genuinely still pending (status is exactly
  // SPV_AWAITING_LM_APPROVAL - show pending, and this is also what renders the "Add signature"
  // capture widget for the acting Line Manager), or skipped/never-applicable for this cycle -
  // either the creator was the Line Manager himself (or, for NC, had skipsLineManagerReview), a
  // full-restart changes-request wiped it and routed straight back to SPV_AWAITING_VERIFICATION,
  // or the LM stage never applies to this request at all (NEXT Finance, classic NEG CEO/FD
  // routing) - omit in every one of those cases, never show as "Pending" forever for something
  // that will never be signed.
  const hasLmSignature = signatures.some((s) => s.role === "LM_APPROVED_BY");
  const signatureBlocks = SIGNATURE_BLOCKS.filter((b) => {
    if (b.role === "LM_APPROVED_BY") return hasLmSignature || voucher.status === "SPV_AWAITING_LM_APPROVAL";
    if (b.role === "HEAD_OF_ACADEMICS_APPROVED_BY") return voucher.spvExecRoute === "FACULTY";
    if (b.role === "APPROVED_BY") return voucher.spvExecRoute !== "FD" && voucher.spvExecRoute !== "FACULTY";
    return true;
  });

  function handleSubmit() {
    if (!signStage) return;
    setError(null);

    if (signStage === "VERIFY" && (!paymentReference.trim() || !postingDate || !processedBy.trim())) {
      setError("Please complete all Finance Use Only fields.");
      return;
    }
    if (!signature) {
      setError("Please add your signature before submitting.");
      return;
    }

    const fd = new FormData();
    fd.append("signatureType", signature.signatureType);
    fd.append("signatureValue", signature.signatureValue);
    fd.append("signedDate", signature.signedDate);
    fd.append("comment", comment.trim());
    if (signStage === "VERIFY") {
      fd.append("paymentReference", paymentReference.trim());
      fd.append("postingDate", postingDate);
      fd.append("processedByName", processedBy.trim());
    }

    setSubmitting(true);
    (async () => {
      let result: VoucherSignResult;
      if (signStage === "LM_APPROVE") result = await lmApproveAndSignVoucher(voucher.id, fd);
      else if (signStage === "VERIFY") result = await verifyAndSignVoucher(voucher.id, fd);
      else if (signStage === "APPROVE") result = await approveAndSignVoucher(voucher.id, fd);
      else if (signStage === "HOA_APPROVE") result = await hoaApproveAndSignVoucher(voucher.id, fd);
      else result = await fdSignVoucher(voucher.id, fd);

      if (result.ok) {
        router.refresh();
      } else {
        setError(result.error);
        setSubmitting(false);
      }
    })();
  }

  return (
    <>
      {/* Signed voucher PDF (available once the FD has signed) */}
      {voucher.voucherPdfUrl && (
        <a
          href={downloadUrl(voucher.voucherPdfUrl, `${voucher.requestNumber}.pdf`)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800 hover:bg-teal-100 transition-colors"
        >
          <svg className="h-5 w-5 shrink-0 text-teal-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          View &amp; download signed voucher PDF →
        </a>
      )}

      {/* ── Voucher information ─────────────────────────────────────────────── */}
      <Card>
        <CardHeader><CardTitle>Voucher Information</CardTitle></CardHeader>
        <CardContent>
          <Group title="Voucher" first>
            <ReadField label="Voucher No." value={voucher.requestNumber} />
            <ReadField label="Date" value={fmtDate(voucher.voucherDateISO)} />
            <ReadField label="Payment Type" value={voucher.paymentTypeMethod} />
            <ReadField label="Company" value={voucher.company} />
          </Group>

          <Group title="Payee Information">
            <ReadField label="Payee Name" value={voucher.payeeName} />
            <ReadField label="Vendor Code" value={voucher.vendorCode} />
            <ReadField label="Address" value={voucher.payeeAddress} wide />
            {/* Mandatory for every SPV going forward - shown unconditionally. A pre-widening
                record may still have payeeEmail = null (never backfilled); ReadField's own
                `value || "-"` fallback already renders that gracefully, same as every other
                empty field on this page - no special-casing needed here. */}
            <ReadField label="Payee Email" value={voucher.payeeEmail} />
          </Group>

          <Group title="Payment Information">
            <ReadField label="Invoice No." value={voucher.invoiceNo} />
            <ReadField label="Invoice Date" value={fmtDate(voucher.invoiceDateISO)} />
            <ReadField label="Description of Payment" value={voucher.description} wide />
            <ReadField label="Currency" value={voucher.currency} />
            <ReadField label="Amount" value={formatCurrency(voucher.amount, voucher.currency)} />
            <ReadField label="Amount in Words" value={voucher.amountInWords} wide />
          </Group>

          <Group title="Accounting Information">
            <ReadField label="GL Account" value={voucher.glAccount} />
            <ReadField label="Cost Centre" value={voucher.costCentre} />
            <ReadField label="Department" value={voucher.accountingDept} />
            <ReadField label="Project / Activity Code" value={voucher.projectCode} />
          </Group>

          {hasBankDetails && (
            <Group title="Bank Details">
              <ReadField label="Bank Name" value={voucher.payeeBankName} />
              <ReadField label="Account Name" value={voucher.bankAccountName} />
              <ReadField label="Account Number" value={voucher.bankAccountNumber} />
              <ReadField label="Reference Number" value={voucher.bankReferenceNumber} />
            </Group>
          )}

          {/* Finance Use Only - editable in place for FT at verification, else read-only */}
          {(editingFinanceUse || hasFinanceUseOnly) && (
            <div className="mt-6 border-t border-gray-200 pt-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-700">Finance Use Only</h3>
                {editingFinanceUse && (
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600">
                    Complete before signing
                  </span>
                )}
              </div>
              {editingFinanceUse ? (
                <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Payment Reference <span className="text-red-500">*</span></Label>
                    <Input value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} placeholder="e.g. TRX-000123" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Posting Date <span className="text-red-500">*</span></Label>
                    <Input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Processed By <span className="text-red-500">*</span></Label>
                    <Input value={processedBy} onChange={(e) => setProcessedBy(e.target.value)} placeholder="Name" />
                  </div>
                </div>
              ) : (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                  <ReadField label="Payment Reference" value={voucher.paymentReference} />
                  <ReadField label="Posting Date" value={fmtDate(voucher.postingDateISO)} />
                  <ReadField label="Processed By" value={voucher.processedByName} />
                </dl>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Approval & Authorization ───────────────────────────────────────── */}
      <Card>
        <CardHeader><CardTitle>Approval &amp; Authorization</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className={cn("grid grid-cols-1 gap-4 sm:grid-cols-2", signatureBlocks.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
            {signatureBlocks.map(({ role, label, sub }) => {
              const existing = signatures.find((s) => s.role === role);
              if (existing) {
                return (
                  <SignatureBlockShell key={role} label={label} sub={sub} filled>
                    <SignedSignatureBody sig={existing} />
                  </SignatureBlockShell>
                );
              }
              if (activeBlockRole === role) {
                return (
                  <SignatureBlockShell key={role} label={label} sub={sub} filled>
                    {signature ? (
                      <div className="flex flex-1 flex-col justify-end">
                        <div className="flex min-h-[4.5rem] items-end">
                          <SignatureValueMark signatureType={signature.signatureType} signatureValue={signature.signatureValue} />
                        </div>
                        <div className="mt-2 border-t border-gray-200 pt-2">
                          <p className="text-xs font-medium text-gray-700 truncate">{userName}</p>
                          <p className="text-xs text-gray-400">{signature.signedDate}</p>
                          <button
                            type="button"
                            onClick={() => setShowCapture(true)}
                            className="mt-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                          >
                            Change
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-1 flex-col items-center justify-center py-4">
                        <Button
                          type="button"
                          onClick={() => setShowCapture(true)}
                          className="h-8 bg-indigo-600 text-xs text-white hover:bg-indigo-700"
                        >
                          Add signature
                        </Button>
                      </div>
                    )}
                  </SignatureBlockShell>
                );
              }
              return (
                <SignatureBlockShell key={role} label={label} sub={sub}>
                  <PendingSignatureBody label={label} />
                </SignatureBlockShell>
              );
            })}
          </div>

          {/* Signature capture (opens full width below the blocks) */}
          {signStage && showCapture && (
            <SignatureCapture
              userName={userName}
              previousTyped={previousTyped}
              previousUploaded={previousUploaded}
              onComplete={(payload) => { setSignature(payload); setShowCapture(false); }}
              onCancel={() => setShowCapture(false)}
            />
          )}

          {/* Comment - optional on approve/sign, same field Reject/Request Changes use for
              their (mandatory) reason, in "Other Actions" below. */}
          {signStage && (
            <div className="border-t border-gray-200 pt-4 space-y-1.5">
              <Label htmlFor="spv-sign-comment">Comment</Label>
              <Textarea
                id="spv-sign-comment"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add context for your decision (optional)…"
                rows={3}
                disabled={submitting}
              />
            </div>
          )}

          {/* Submit action for the acting role */}
          {signStage && (
            <div className="pt-4">
              {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="w-full bg-indigo-600 text-white hover:bg-indigo-700"
              >
                {submitting ? "Submitting…" : STAGE_SUBMIT[signStage]}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
