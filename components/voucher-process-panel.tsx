"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { completeVoucherPayment, regenerateVoucherPdf } from "@/app/actions/vouchers";
import { downloadUrl } from "@/lib/format";

interface Props {
  requestId: string;
  pdfUrl: string | null;
  requestNumber: string;
  // Only rendered when this is null/empty - Finance didn't have a reference yet at
  // verification time. If it's already set, it's shown elsewhere (voucher detail view, PDF)
  // and re-showing an empty, re-fillable input for an already-known value would be confusing.
  currentPaymentReference: string | null;
  // False only when an Admin has switched the receipt requirement off (/admin/settings). The
  // server re-checks the setting, so a stale value here can only ever be rejected, never bypass it.
  requireReceipt?: boolean;
}

export function VoucherProcessPanel({ requestId, pdfUrl, requestNumber, currentPaymentReference, requireReceipt = true }: Props) {
  const router = useRouter();
  const [proof, setProof] = useState<File | null>(null);
  const proofRef = useRef<HTMLInputElement>(null);
  const [paymentReference, setPaymentReference] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsPaymentReference = !currentPaymentReference;

  function handleGenerate() {
    setError(null);
    setGenerating(true);
    (async () => {
      const result = await regenerateVoucherPdf(requestId);
      if (result.ok) router.refresh();
      else { setError(result.error); setGenerating(false); }
    })();
  }

  function handleComplete() {
    setError(null);
    if (requireReceipt && !proof) {
      setError("Please upload proof of payment before marking this voucher as paid.");
      return;
    }
    const fd = new FormData();
    if (proof) fd.append("proof", proof);
    if (needsPaymentReference && paymentReference.trim()) {
      fd.append("paymentReference", paymentReference.trim());
    }
    setSubmitting(true);
    (async () => {
      const result = await completeVoucherPayment(requestId, fd);
      if (result.ok) router.push(`/requests/${requestId}`);
      else { setError(result.error); setSubmitting(false); }
    })();
  }

  return (
    <Card className="border-indigo-200">
      <CardHeader><CardTitle>Process Payment</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        {/* Voucher PDF */}
        <div>
          <Label>Signed Voucher PDF</Label>
          {pdfUrl ? (
            <a
              href={downloadUrl(pdfUrl, `${requestNumber}.pdf`)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1.5 flex items-center gap-3 rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-800 hover:bg-teal-100 transition-colors"
            >
              <svg className="h-5 w-5 shrink-0 text-teal-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              View &amp; download voucher PDF →
            </a>
          ) : (
            <div className="mt-1.5 rounded-lg border border-dashed border-amber-300 bg-amber-50 px-4 py-3">
              <p className="text-sm text-amber-800">The voucher PDF has not been generated yet.</p>
              <Button type="button" onClick={handleGenerate} disabled={generating} className="mt-2 h-8 bg-indigo-600 text-xs text-white hover:bg-indigo-700">
                {generating ? "Generating…" : "Generate voucher PDF"}
              </Button>
            </div>
          )}
        </div>

        {/* Payment Reference - only offered here if Finance didn't already record one at
            verification; otherwise it's already visible on the voucher itself. */}
        {needsPaymentReference && (
          <div className="space-y-1.5">
            <Label>Payment Reference</Label>
            <Input
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="e.g. TRX-000123"
              disabled={submitting}
            />
          </div>
        )}

        {/* Proof of payment */}
        <div className="space-y-1.5">
          <Label>
            {requireReceipt ? (
              <>Proof of Payment <span className="text-red-500">*</span></>
            ) : (
              "Proof of Payment (optional)"
            )}
          </Label>
          <input
            ref={proofRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-gray-500 file:mr-3 file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-xs file:font-medium file:rounded file:px-2 file:py-1 cursor-pointer"
            onChange={(e) => setProof(e.target.files?.[0] ?? null)}
            disabled={submitting}
          />
          {proof ? (
            <p className="text-xs text-green-600">{proof.name} selected</p>
          ) : (
            <p className="text-xs text-gray-400">
              Transfer confirmation, receipt or bank slip · PDF, JPG or PNG · max 10 MB
              {requireReceipt ? "" : " · optional, you can mark as paid without one"}
            </p>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <Button
          type="button"
          onClick={handleComplete}
          disabled={submitting}
          className="w-full bg-indigo-600 text-white hover:bg-indigo-700"
        >
          {submitting ? "Completing…" : "Mark as Paid & Complete"}
        </Button>
      </CardContent>
    </Card>
  );
}
