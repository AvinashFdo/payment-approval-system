"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { resubmitSupplierPaymentRequest } from "@/app/actions/vouchers";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SignatureCapture, type SignaturePayload } from "@/components/signature-capture";
import {
  SIGNATURE_BLOCKS,
  SignatureBlockShell,
  PendingSignatureBody,
  SignatureValueMark,
} from "@/components/spv-detail";
import { downloadUrl, humanDepartment, sanitizeAmountInput } from "@/lib/format";

const CURRENCIES = [
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "LKR", label: "LKR - Sri Lankan Rupee" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
];
const PAYMENT_METHODS = ["Cash", "Bank Transfer", "Cheque", "Petty Cash"] as const;

function todayStr(): string {
  return new Date().toISOString().split("T")[0];
}

const schema = z.object({
  voucherDate: z.string().min(1, "Required").refine((v) => v >= todayStr(), "Date cannot be in the past"),
  paymentTypeMethod: z.enum(PAYMENT_METHODS, { message: "Required" }),
  payeeName: z.string().trim().min(1, "Required"),
  vendorCode: z.string().trim().min(1, "Required"),
  payeeAddress: z.string().trim().min(1, "Required"),
  invoiceNo: z.string().trim().min(1, "Required"),
  invoiceDate: z.string().min(1, "Required"),
  description: z.string().trim().min(1, "Required"),
  currency: z.string().min(1, "Required"),
  amount: z.string().min(1, "Required").refine((v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0, "Must be a positive number"),
  amountInWords: z.string().trim().min(1, "Required"),
  glAccount: z.string().trim().min(1, "Required"),
  costCentre: z.string().trim().min(1, "Required"),
  accountingDept: z.string().trim().min(1, "Required"),
  projectCode: z.string().trim().min(1, "Required"),
  payeeBankName: z.string().trim().optional(),
  bankAccountName: z.string().trim().optional(),
  bankAccountNumber: z.string().trim().optional(),
  bankReferenceNumber: z.string().trim().optional(),
});
type FormValues = z.infer<typeof schema>;

export type SpvEditDefaults = FormValues;
export interface ExistingAttachment { id: string; fileName: string; docType: string | null; fileUrl: string }

interface Props {
  requestId: string;
  userName: string;
  userDepartment: string | null;
  defaultValues: SpvEditDefaults;
  existingAttachments: ExistingAttachment[];
  changeReason: { by: string; date: string; comment: string | null } | null;
  previousTypedSignature?: string | null;
  previousUploadedSignature?: string | null;
}

interface FieldProps { label: string; error?: string; required?: boolean; children: React.ReactNode }
function Field({ label, error, required, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label>{label}{required && <span className="text-red-500"> *</span>}</Label>
      {children}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function OptionalFileInput({ label, file, onChange, disabled }: { label: string; file: File | null; onChange: (f: File | null) => void; disabled: boolean }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <input
        type="file"
        accept=".pdf,.png,.jpg,.jpeg"
        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-gray-500 file:mr-3 file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-xs file:font-medium file:rounded file:px-2 file:py-1 cursor-pointer"
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
        disabled={disabled}
      />
      {file && <p className="text-xs text-green-600">{file.name} selected</p>}
    </div>
  );
}

export function SpvEditForm({
  requestId, userName, userDepartment, defaultValues, existingAttachments, changeReason,
  previousTypedSignature, previousUploadedSignature,
}: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Attachment management
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [poFile, setPoFile] = useState<File | null>(null);
  const [grnFile, setGrnFile] = useState<File | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [otherFile, setOtherFile] = useState<File | null>(null);
  const invoiceRef = useRef<HTMLInputElement>(null);

  // Signature (re-sign Prepared By)
  const [signature, setSignature] = useState<SignaturePayload | null>(null);
  const [showSignature, setShowSignature] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const amountField = register("amount");

  function toggleRemove(id: string) {
    setRemovedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const keptInvoiceCount = existingAttachments.filter((a) => a.docType === "Invoice" && !removedIds.has(a.id)).length;

  function onSubmit(values: FormValues) {
    setServerError(null);
    if (keptInvoiceCount === 0 && !invoiceFile) {
      setServerError("The invoice document is required - keep the existing one or upload a replacement.");
      return;
    }
    if (!signature) {
      setServerError("Please re-sign as Prepared By before resubmitting.");
      return;
    }

    const fd = new FormData();
    Object.entries(values).forEach(([k, v]) => { if (v !== undefined && v !== null) fd.append(k, String(v)); });
    fd.append("signatureType", signature.signatureType);
    fd.append("signatureValue", signature.signatureValue);
    fd.append("signedDate", signature.signedDate);
    removedIds.forEach((id) => fd.append("removeAttachmentId", id));
    if (invoiceFile) fd.append("invoice", invoiceFile);
    const supporting: { file: File | null; type: string }[] = [
      { file: poFile, type: "Purchase Order" },
      { file: grnFile, type: "Goods Received Note" },
      { file: receiptFile, type: "Receipt" },
      { file: otherFile, type: "Other" },
    ];
    supporting.forEach(({ file, type }) => { if (file) { fd.append("supporting", file); fd.append("supportingType", type); } });

    setSubmitting(true);
    (async () => {
      const result = await resubmitSupplierPaymentRequest(requestId, fd);
      if (result.ok) router.push(`/requests/${requestId}`);
      else { setServerError(result.error); setSubmitting(false); }
    })();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="space-y-6">
        {/* Change request reason */}
        {changeReason && (
          <div className="rounded-lg border border-yellow-300 bg-yellow-50 px-4 py-3">
            <p className="text-sm font-semibold text-yellow-800">Changes requested</p>
            <p className="text-sm text-yellow-700 mt-0.5">
              <span className="font-medium">{changeReason.by}</span> on {changeReason.date}
            </p>
            {changeReason.comment && (
              <p className="mt-1.5 text-sm text-yellow-800 bg-yellow-100 rounded px-2.5 py-1.5 italic">
                &ldquo;{changeReason.comment}&rdquo;
              </p>
            )}
            <p className="mt-2 text-xs text-yellow-700">
              Resubmitting restarts the voucher from Finance verification.
            </p>
          </div>
        )}

        {/* Voucher header */}
        <Card>
          <CardHeader><CardTitle>Voucher Details</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Field label="Date" required error={errors.voucherDate?.message}>
              <Input type="date" min={todayStr()} {...register("voucherDate")} />
            </Field>
            <Field label="Payment Type" required error={errors.paymentTypeMethod?.message}>
              <Select {...register("paymentTypeMethod")}>
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            </Field>
          </CardContent>
        </Card>

        {/* Payee */}
        <Card>
          <CardHeader><CardTitle>Payee Information</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Payee Name" required error={errors.payeeName?.message}><Input {...register("payeeName")} /></Field>
              <Field label="Vendor Code" required error={errors.vendorCode?.message}><Input {...register("vendorCode")} /></Field>
            </div>
            <Field label="Address" required error={errors.payeeAddress?.message}><Textarea rows={2} {...register("payeeAddress")} /></Field>
          </CardContent>
        </Card>

        {/* Payment */}
        <Card>
          <CardHeader><CardTitle>Payment Information</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Invoice No." required error={errors.invoiceNo?.message}><Input {...register("invoiceNo")} /></Field>
              <Field label="Invoice Date" required error={errors.invoiceDate?.message}><Input type="date" {...register("invoiceDate")} /></Field>
            </div>
            <Field label="Description of Payment" required error={errors.description?.message}><Textarea rows={3} {...register("description")} /></Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Currency" required error={errors.currency?.message}>
                <Select {...register("currency")}>
                  {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </Select>
              </Field>
              <Field label="Amount" required error={errors.amount?.message}>
                <Input
                  type="text"
                  inputMode="decimal"
                  {...amountField}
                  onChange={(e) => {
                    e.target.value = sanitizeAmountInput(e.target.value);
                    void amountField.onChange(e);
                  }}
                />
              </Field>
            </div>
            <Field label="Amount in Words" required error={errors.amountInWords?.message}><Input {...register("amountInWords")} /></Field>
          </CardContent>
        </Card>

        {/* Accounting */}
        <Card>
          <CardHeader><CardTitle>Accounting Information (Internal)</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="GL Account" required error={errors.glAccount?.message}><Input {...register("glAccount")} /></Field>
              <Field label="Cost Centre" required error={errors.costCentre?.message}><Input {...register("costCentre")} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Department" required error={errors.accountingDept?.message}>
                {/* Department auto-fills from the requester profile and is read-only. */}
                <input type="hidden" {...register("accountingDept")} />
                <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
                  {userDepartment ? humanDepartment(userDepartment) : "- Not assigned -"}
                </p>
              </Field>
              <Field label="Project / Activity Code" required error={errors.projectCode?.message}><Input {...register("projectCode")} /></Field>
            </div>
          </CardContent>
        </Card>

        {/* Bank */}
        <Card>
          <CardHeader><CardTitle>Bank Details <span className="text-xs font-normal text-gray-400">(optional)</span></CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Bank Name" error={errors.payeeBankName?.message}><Input {...register("payeeBankName")} /></Field>
              <Field label="Account Name" error={errors.bankAccountName?.message}><Input {...register("bankAccountName")} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Account Number" error={errors.bankAccountNumber?.message}><Input {...register("bankAccountNumber")} /></Field>
              <Field label="Reference Number" error={errors.bankReferenceNumber?.message}><Input {...register("bankReferenceNumber")} /></Field>
            </div>
          </CardContent>
        </Card>

        {/* Finance Use Only (disabled) */}
        <Card>
          <CardHeader>
            <CardTitle>Finance Use Only</CardTitle>
            <p className="text-xs text-gray-400 mt-1">To be completed by Finance Team.</p>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Payment Reference"><Input disabled placeholder="-" className="bg-gray-50 text-gray-400" /></Field>
              <Field label="Posting Date"><Input type="date" disabled className="bg-gray-50 text-gray-400" /></Field>
            </div>
            <Field label="Processed By"><Input disabled placeholder="-" className="bg-gray-50 text-gray-400" /></Field>
          </CardContent>
        </Card>

        {/* Supporting documents: existing (removable) + new */}
        <Card>
          <CardHeader><CardTitle>Supporting Documents</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            {existingAttachments.length > 0 && (
              <div className="space-y-2">
                <Label>Existing documents</Label>
                <ul className="space-y-2">
                  {existingAttachments.map((a) => {
                    const removed = removedIds.has(a.id);
                    return (
                      <li key={a.id} className={`flex items-center justify-between rounded-lg border px-3 py-2 text-sm ${removed ? "border-red-200 bg-red-50" : "border-gray-200 bg-white"}`}>
                        <div className="min-w-0">
                          <span className="font-medium text-gray-700">{a.docType ?? "Document"}</span>
                          <span className="text-gray-400"> - </span>
                          <a href={downloadUrl(a.fileUrl, a.fileName)} target="_blank" rel="noopener noreferrer" className={`${removed ? "line-through text-gray-400" : "text-indigo-600 hover:text-indigo-800"}`}>{a.fileName}</a>
                        </div>
                        <button type="button" onClick={() => toggleRemove(a.id)} className={`ml-3 shrink-0 text-xs font-medium ${removed ? "text-gray-500 hover:text-gray-700" : "text-red-500 hover:text-red-700"}`}>
                          {removed ? "Undo" : "Remove"}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {keptInvoiceCount === 0 && !invoiceFile && (
                  <p className="text-xs text-red-500">An invoice is required - keep the existing one or upload a replacement below.</p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label>{keptInvoiceCount === 0 ? <>Invoice <span className="text-red-500">*</span></> : "Replace / add Invoice"}</Label>
              <input
                ref={invoiceRef}
                type="file"
                accept=".pdf,.png,.jpg,.jpeg"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-gray-500 file:mr-3 file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-xs file:font-medium file:rounded file:px-2 file:py-1 cursor-pointer"
                onChange={(e) => setInvoiceFile(e.target.files?.[0] ?? null)}
                disabled={submitting}
              />
              {invoiceFile && <p className="text-xs text-green-600">{invoiceFile.name} selected</p>}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <OptionalFileInput label="Purchase Order" file={poFile} onChange={setPoFile} disabled={submitting} />
              <OptionalFileInput label="Goods Received Note" file={grnFile} onChange={setGrnFile} disabled={submitting} />
              <OptionalFileInput label="Receipt" file={receiptFile} onChange={setReceiptFile} disabled={submitting} />
              <OptionalFileInput label="Other" file={otherFile} onChange={setOtherFile} disabled={submitting} />
            </div>
          </CardContent>
        </Card>

        {/* Approval & Authorization — Prepared By re-sign, others locked */}
        <Card>
          <CardHeader><CardTitle>Approval &amp; Authorization</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-gray-500">
              Re-sign as <span className="font-medium text-gray-700">Prepared By</span> to resubmit.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {SIGNATURE_BLOCKS.map(({ role, label, sub }) => {
                if (role !== "PREPARED_BY") {
                  return (
                    <SignatureBlockShell key={role} label={label} sub={sub}>
                      <PendingSignatureBody label={label} />
                    </SignatureBlockShell>
                  );
                }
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
                          <button type="button" onClick={() => setShowSignature(true)} className="mt-1 text-xs font-medium text-indigo-600 hover:text-indigo-800">Change</button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-1 flex-col items-center justify-center py-4">
                        <Button type="button" onClick={() => setShowSignature(true)} className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs h-8">Add signature</Button>
                      </div>
                    )}
                  </SignatureBlockShell>
                );
              })}
            </div>
            {showSignature && (
              <SignatureCapture
                userName={userName}
                previousTyped={previousTypedSignature}
                previousUploaded={previousUploadedSignature}
                onComplete={(payload) => { setSignature(payload); setShowSignature(false); }}
                onCancel={() => setShowSignature(false)}
              />
            )}
          </CardContent>
        </Card>

        {serverError && (
          <div className="rounded-lg bg-red-50 border border-red-100 p-3">
            <p className="text-sm text-red-700">{serverError}</p>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Button type="button" variant="outline" onClick={() => router.push(`/requests/${requestId}`)} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white">
            {submitting ? "Resubmitting…" : "Resubmit Voucher"}
          </Button>
        </div>
      </div>
    </form>
  );
}
