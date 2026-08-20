"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { resubmitSupplierPaymentRequest } from "@/app/actions/vouchers";
import { uploadAllDirectly, checkTotalUploadSize } from "@/lib/direct-upload";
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
import { downloadUrl, sanitizeAmountInput } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Paperclip, X } from "lucide-react";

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
  vendorCode: z.string().trim().optional(),
  payeeAddress: z.string().trim().min(1, "Required"),
  // Faculty Payments only - conditionally required, enforced manually in onSubmit (gated on
  // the plain spvExecRoute prop here, not a modal choice - see spv-form.tsx for that variant).
  payeeEmail: z.string().trim().email("Enter a valid email address").optional().or(z.literal("")),
  invoiceNo: z.string().trim().min(1, "Required"),
  invoiceDate: z.string().min(1, "Required"),
  description: z.string().trim().min(1, "Required"),
  currency: z.string().min(1, "Required"),
  amount: z.string().min(1, "Required").refine((v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0, "Must be a positive number"),
  amountInWords: z.string().trim().min(1, "Required"),
  glAccount: z.string().trim().optional(),
  costCentre: z.string().trim().optional(),
  accountingDept: z.string().trim().optional(),
  projectCode: z.string().trim().optional(),
  payeeBankName: z.string().trim().optional(),
  bankAccountName: z.string().trim().optional(),
  bankAccountNumber: z.string().trim().optional(),
  bankReferenceNumber: z.string().trim().optional(),
});
type FormValues = z.infer<typeof schema>;

export type SpvEditDefaults = FormValues;
export interface ExistingAttachment { id: string; fileName: string; docType: string | null; fileUrl: string; fileSize: number }

interface Props {
  requestId: string;
  userName: string;
  isResubmit: boolean;
  defaultValues: SpvEditDefaults;
  existingAttachments: ExistingAttachment[];
  changeReason: { by: string; date: string; comment: string | null } | null;
  previousTypedSignature?: string | null;
  previousUploadedSignature?: string | null;
  spvExecRoute?: string | null;
  // True only when a Faculty Payment's Line Manager (not Finance/Exec/FD) requested the changes -
  // resubmitting then returns to SPV_AWAITING_LM_APPROVAL rather than the SPV default.
  restartsAtLmApproval?: boolean;
  // Whether the LM Approved By block should render at all in this session - true only when the
  // Line Manager stage genuinely still applies (either it already signed, for a voluntary edit,
  // or resubmitting will send it back to them). False omits the block entirely rather than
  // showing it as "Pending" forever - see the computation in app/requests/[id]/edit/page.tsx.
  showLmApprovalBlock?: boolean;
  // Gates the direct-to-S3 upload flow (Stage 3) - server-derived from isS3Configured() in
  // the parent page component. False falls back to the exact old server-action-proxied
  // upload behavior, unchanged.
  useDirectUpload?: boolean;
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
  requestId, userName, isResubmit, defaultValues, existingAttachments, changeReason,
  previousTypedSignature, previousUploadedSignature, spvExecRoute, restartsAtLmApproval,
  showLmApprovalBlock, useDirectUpload = false,
}: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  // Attachment management
  const [removedIds, setRemovedIds] = useState<Set<string>>(new Set());
  const [invoiceFiles, setInvoiceFiles] = useState<File[]>([]);
  const [poFile, setPoFile] = useState<File | null>(null);
  const [grnFile, setGrnFile] = useState<File | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [otherFile, setOtherFile] = useState<File | null>(null);
  const invoiceRef = useRef<HTMLInputElement>(null);

  // Signature (re-sign Prepared By)
  const [signature, setSignature] = useState<SignaturePayload | null>(null);
  const [showSignature, setShowSignature] = useState(false);

  const { register, handleSubmit, setError, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const amountField = register("amount");

  // spvExecRoute === "FD" means this voucher's department skips Exec Review entirely - there
  // was never an APPROVED_BY stage, so resubmission must not show one pending either.
  // HEAD_OF_ACADEMICS_APPROVED_BY is the mirror case - only ever shown for Faculty Payments,
  // mutually exclusive with APPROVED_BY. LM_APPROVED_BY uses showLmApprovalBlock (computed in
  // the parent page - see its comment) rather than spvExecRoute alone, since whether the Line
  // Manager stage still applies depends on which edit/resubmit window this is, not just on
  // the department being a Faculty Payment.
  const signatureBlocks = SIGNATURE_BLOCKS.filter((b) => {
    if (b.role === "LM_APPROVED_BY") return !!showLmApprovalBlock;
    if (b.role === "HEAD_OF_ACADEMICS_APPROVED_BY") return spvExecRoute === "FACULTY";
    if (b.role === "APPROVED_BY") return spvExecRoute !== "FD" && spvExecRoute !== "FACULTY";
    return true;
  });

  function toggleRemove(id: string) {
    setRemovedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  const keptInvoiceCount = existingAttachments.filter((a) => a.docType === "Invoice" && !removedIds.has(a.id)).length;
  // Mirrors the server check in resubmitSupplierPaymentRequest: resulting count (kept
  // existing + newly staged) must be between 1 and 10 inclusive.
  const resultingInvoiceCount = keptInvoiceCount + invoiceFiles.length;

  function onSubmit(values: FormValues) {
    setServerError(null);
    // Payee Email is mandatory only for Faculty Payments - the field isn't even rendered for
    // any other route, so this can only fire when spvExecRoute === "FACULTY".
    if (spvExecRoute === "FACULTY" && !values.payeeEmail?.trim()) {
      setError("payeeEmail", { message: "Payee email is required for Faculty Payments" });
      return;
    }
    if (resultingInvoiceCount === 0) {
      setServerError("The invoice document is required - keep the existing one or upload a replacement.");
      return;
    }
    if (resultingInvoiceCount > 10) {
      setServerError("Maximum 10 invoice attachments allowed - please remove some before adding more.");
      return;
    }
    // Total-per-submission cap (Stage 4) - KEPT existing attachments' sizes + every new file
    // across ALL categories combined.
    const keptAttachmentSizes = existingAttachments
      .filter((a) => !removedIds.has(a.id))
      .map((a) => a.fileSize);
    const allStagedFiles = [...invoiceFiles, poFile, grnFile, receiptFile, otherFile].filter(
      (f): f is File => f !== null
    );
    const totalSizeError = checkTotalUploadSize(allStagedFiles, keptAttachmentSizes);
    if (totalSizeError) {
      setServerError(totalSizeError);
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
    // removeAttachmentId is unrelated to how NEW files arrive - it always deletes
    // already-persisted Attachment rows by id, regardless of upload path.
    removedIds.forEach((id) => fd.append("removeAttachmentId", id));

    // Every new-file category combined into one ordered list, same shape as spv-form.tsx's
    // creation flow - see that file's comment for why.
    const filesWithType: { file: File; docType: string }[] = [
      ...invoiceFiles.map((file) => ({ file, docType: "Invoice" })),
      ...([
        { file: poFile, docType: "Purchase Order" },
        { file: grnFile, docType: "Goods Received Note" },
        { file: receiptFile, docType: "Receipt" },
        { file: otherFile, docType: "Other" },
      ].filter((f): f is { file: File; docType: string } => f.file !== null)),
    ];

    setSubmitting(true);
    (async () => {
      if (useDirectUpload) {
        const files = filesWithType.map((f) => f.file);
        const uploaded = await uploadAllDirectly(
          files,
          requestId, // a real voucher already exists here - used directly as the context id
          (done, total) => setUploadProgress({ done, total }),
          (fileName, message) => setServerError(`"${fileName}" failed to upload: ${message}`)
        );
        setUploadProgress(null);
        if (!uploaded) {
          setSubmitting(false);
          return; // error already set, form/staged files untouched
        }
        const attachmentRefs = uploaded.map((ref, i) => ({ ...ref, docType: filesWithType[i].docType }));
        fd.append("attachmentRefs", JSON.stringify(attachmentRefs));
      } else {
        invoiceFiles.forEach((f) => fd.append("invoice", f));
        const supporting: { file: File | null; type: string }[] = [
          { file: poFile, type: "Purchase Order" },
          { file: grnFile, type: "Goods Received Note" },
          { file: receiptFile, type: "Receipt" },
          { file: otherFile, type: "Other" },
        ];
        supporting.forEach(({ file, type }) => { if (file) { fd.append("supporting", file); fd.append("supportingType", type); } });
      }

      const result = await resubmitSupplierPaymentRequest(requestId, fd);
      if (result.ok) router.push(`/requests/${requestId}`);
      else { setServerError(result.error); setSubmitting(false); }
    })();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} autoComplete="off">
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
              {restartsAtLmApproval
                ? "Resubmitting sends the voucher back to your Line Manager for approval."
                : "Resubmitting restarts the voucher from Finance verification."}
            </p>
          </div>
        )}

        {/* Voucher header */}
        <Card>
          <CardHeader><CardTitle>Voucher Details</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <Field label="Date" required error={errors.voucherDate?.message}>
              <Input type="date" min={todayStr()} autoComplete="off-voucherDate" {...register("voucherDate")} />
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
              <Field label="Payee Name" required error={errors.payeeName?.message}><Input autoComplete="off-payeeName" {...register("payeeName")} /></Field>
              <Field label="Vendor Code" error={errors.vendorCode?.message}><Input autoComplete="off-vendorCode" {...register("vendorCode")} /></Field>
              {spvExecRoute === "FACULTY" && (
                <Field label="Payee Email" required error={errors.payeeEmail?.message}><Input type="email" autoComplete="off-payeeEmail" {...register("payeeEmail")} /></Field>
              )}
            </div>
            <Field label="Address" required error={errors.payeeAddress?.message}><Textarea rows={2} autoComplete="off-payeeAddress" {...register("payeeAddress")} /></Field>
          </CardContent>
        </Card>

        {/* Payment */}
        <Card>
          <CardHeader><CardTitle>Payment Information</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Invoice No." required error={errors.invoiceNo?.message}><Input autoComplete="off-invoiceNo" {...register("invoiceNo")} /></Field>
              <Field label="Invoice Date" required error={errors.invoiceDate?.message}><Input type="date" autoComplete="off-invoiceDate" {...register("invoiceDate")} /></Field>
            </div>
            <Field label="Description of Payment" required error={errors.description?.message}><Textarea rows={3} autoComplete="off-description" {...register("description")} /></Field>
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
                  autoComplete="off-amount"
                  {...amountField}
                  onChange={(e) => {
                    e.target.value = sanitizeAmountInput(e.target.value);
                    void amountField.onChange(e);
                  }}
                />
              </Field>
            </div>
            <Field label="Amount in Words" required error={errors.amountInWords?.message}><Input autoComplete="off-amountInWords" {...register("amountInWords")} /></Field>
          </CardContent>
        </Card>

        {/* Accounting */}
        <Card>
          <CardHeader><CardTitle>Accounting Information (Internal)</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="GL Account" error={errors.glAccount?.message}><Input autoComplete="off-glAccount" {...register("glAccount")} /></Field>
              <Field label="Cost Centre" error={errors.costCentre?.message}><Input autoComplete="off-costCentre" {...register("costCentre")} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Department" error={errors.accountingDept?.message}><Input autoComplete="off-accountingDept" {...register("accountingDept")} /></Field>
              <Field label="Project / Activity Code" error={errors.projectCode?.message}><Input autoComplete="off-projectCode" {...register("projectCode")} /></Field>
            </div>
          </CardContent>
        </Card>

        {/* Bank */}
        <Card>
          <CardHeader><CardTitle>Bank Details <span className="text-xs font-normal text-gray-400">(optional)</span></CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Bank Name" error={errors.payeeBankName?.message}><Input autoComplete="off-payeeBankName" {...register("payeeBankName")} /></Field>
              <Field label="Account Name" error={errors.bankAccountName?.message}><Input autoComplete="off-bankAccountName" {...register("bankAccountName")} /></Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Account Number" error={errors.bankAccountNumber?.message}><Input autoComplete="off-bankAccountNumber" {...register("bankAccountNumber")} /></Field>
              <Field label="Reference Number" error={errors.bankReferenceNumber?.message}><Input autoComplete="off-bankReferenceNumber" {...register("bankReferenceNumber")} /></Field>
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
              <Field label="Payment Reference"><Input disabled placeholder="-" autoComplete="off" className="bg-gray-50 text-gray-400" /></Field>
              <Field label="Posting Date"><Input type="date" disabled autoComplete="off" className="bg-gray-50 text-gray-400" /></Field>
            </div>
            <Field label="Processed By"><Input disabled placeholder="-" autoComplete="off" className="bg-gray-50 text-gray-400" /></Field>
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
                {resultingInvoiceCount === 0 && (
                  <p className="text-xs text-red-500">An invoice is required - keep the existing one or upload a replacement below.</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>{keptInvoiceCount === 0 ? <>Invoice <span className="text-red-500">*</span></> : "Add Invoice"}</Label>
              {invoiceFiles.map((f, i) => (
                <div key={i} className="flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
                  <Paperclip className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setInvoiceFiles((prev) => prev.filter((_, idx) => idx !== i))}
                    disabled={submitting}
                    className="shrink-0 text-indigo-400 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {resultingInvoiceCount < 10 && (
                <button
                  type="button"
                  onClick={() => invoiceRef.current?.click()}
                  disabled={submitting}
                  className="flex items-center gap-2 w-full rounded-md border border-dashed border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-500 hover:border-indigo-400 hover:text-indigo-600 transition-colors disabled:opacity-50"
                >
                  <span className="font-semibold">+</span>
                  <span>Add invoice</span>
                </button>
              )}
              <input
                ref={invoiceRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.zip,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) {
                    const room = 10 - (keptInvoiceCount + invoiceFiles.length);
                    if (room > 0) setInvoiceFiles((prev) => [...prev, ...files.slice(0, room)]);
                  }
                  if (invoiceRef.current) invoiceRef.current.value = "";
                }}
                disabled={submitting}
              />
              {resultingInvoiceCount >= 10 && (
                <p className="text-xs text-red-500">Maximum 10 invoice attachments reached</p>
              )}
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
              Re-sign as <span className="font-medium text-gray-700">Prepared By</span> to {isResubmit ? "resubmit" : "save your changes"}.
            </p>
            <div className={cn("grid grid-cols-1 sm:grid-cols-2 gap-4", signatureBlocks.length === 3 ? "lg:grid-cols-3" : "lg:grid-cols-4")}>
              {signatureBlocks.map(({ role, label, sub }) => {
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

        {uploadProgress && (
          <div className="rounded-lg bg-indigo-50 border border-indigo-100 p-3">
            <p className="text-sm text-indigo-700">
              Uploading file {Math.min(uploadProgress.done + 1, uploadProgress.total)} of {uploadProgress.total}…
            </p>
          </div>
        )}

        {serverError && (
          <div className="rounded-lg bg-red-50 border border-red-100 p-3">
            <p className="text-sm text-red-700">{serverError}</p>
          </div>
        )}

        <div className="flex items-center gap-3">
          <Button type="button" variant="outline" onClick={() => router.push(`/requests/${requestId}`)} disabled={submitting}>Cancel</Button>
          <Button type="submit" disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white">
            {uploadProgress
              ? `Uploading ${uploadProgress.done}/${uploadProgress.total}…`
              : submitting
              ? (isResubmit ? "Resubmitting…" : "Saving…")
              : (isResubmit ? "Resubmit Voucher" : "Save Changes")}
          </Button>
        </div>
      </div>
    </form>
  );
}
