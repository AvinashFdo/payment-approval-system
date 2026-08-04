"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { createSupplierPaymentRequest } from "@/app/actions/vouchers";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { formatCurrency, humanRole, humanDepartment, sanitizeAmountInput } from "@/lib/format";
import { getEntityForDepartment, getSpvExecApprover } from "@/lib/constants/departments";
import { SignatureCapture, type SignaturePayload } from "@/components/signature-capture";
import {
  SIGNATURE_BLOCKS,
  SignatureBlockShell,
  PendingSignatureBody,
  SignatureValueMark,
} from "@/components/spv-detail";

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
  // Voucher date must be today or later (ISO date strings compare lexicographically)
  voucherDate: z.string().min(1, "Required").refine((v) => v >= todayStr(), "Date cannot be in the past"),
  paymentTypeMethod: z.enum(PAYMENT_METHODS, { message: "Required" }),
  payeeName: z.string().trim().min(1, "Required"),
  vendorCode: z.string().trim().min(1, "Required"),
  payeeAddress: z.string().trim().min(1, "Required"),
  invoiceNo: z.string().trim().min(1, "Required"),
  invoiceDate: z.string().min(1, "Required"),
  description: z.string().trim().min(1, "Required"),
  currency: z.string().min(1, "Required"),
  amount: z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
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

interface Props {
  userName: string;
  userDepartment: string | null;
  spvExecName?: string | null;
  previousTypedSignature?: string | null;
  previousUploadedSignature?: string | null;
}

// Visual vertical stepper step - matches the Approval Route style on the other forms
function RouteStep({ label, sub, note, state }: {
  label: string; sub?: string; note?: string; state: "done" | "active" | "pending";
}) {
  return (
    <div className="flex items-start gap-3">
      <div className={cn(
        "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
        state === "done"    && "border-indigo-600 bg-indigo-600 text-white",
        state === "active"  && "border-indigo-600 bg-white text-indigo-700",
        state === "pending" && "border-gray-200 bg-white text-gray-400",
      )}>
        {state === "done" ? "✓" : ""}
      </div>
      <div className="min-w-0">
        <p className={cn("text-sm font-medium",
          state === "active"  ? "text-indigo-700" :
          state === "pending" ? "text-gray-400"   : "text-gray-700"
        )}>{label}</p>
        {note && <p className="text-xs text-gray-600 mt-0.5 truncate">{note}</p>}
        {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

interface FieldProps { label: string; error?: string; required?: boolean; children: React.ReactNode }
function Field({ label, error, required, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label>
        {label}{required && <span className="text-red-500"> *</span>}
      </Label>
      {children}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function OptionalFileInput({
  label, file, onChange, disabled,
}: { label: string; file: File | null; onChange: (f: File | null) => void; disabled: boolean }) {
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

export function SpvForm({ userName, userDepartment, spvExecName, previousTypedSignature, previousUploadedSignature }: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Files
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const invoiceRef = useRef<HTMLInputElement>(null);
  const [poFile, setPoFile] = useState<File | null>(null);
  const [grnFile, setGrnFile] = useState<File | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [otherFile, setOtherFile] = useState<File | null>(null);

  // Signature (Prepared By)
  const [signature, setSignature] = useState<SignaturePayload | null>(null);
  const [showSignature, setShowSignature] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      voucherDate: todayStr(),
      currency: "LKR",
      // Department auto-fills from the requester's profile and is read-only.
      // TODO: FD to confirm whether this is requester dept or separate accounting dept
      accountingDept: userDepartment ?? "",
    },
  });

  const amountField = register("amount");

  const watched = watch();
  const entity = userDepartment ? getEntityForDepartment(userDepartment) : null;
  const execRole = userDepartment ? getSpvExecApprover(userDepartment) : null;

  function onSubmit(values: FormValues) {
    setServerError(null);
    if (!invoiceFile) {
      setServerError("Please upload the invoice document before submitting.");
      return;
    }
    if (!signature) {
      setServerError("Please add your Prepared By signature before submitting.");
      return;
    }

    const fd = new FormData();
    Object.entries(values).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, String(v));
    });
    fd.append("signatureType", signature.signatureType);
    fd.append("signatureValue", signature.signatureValue);
    fd.append("signedDate", signature.signedDate);
    fd.append("invoice", invoiceFile);
    // Each optional supporting document is paired with its type (same order on the server)
    const supporting: { file: File | null; type: string }[] = [
      { file: poFile, type: "Purchase Order" },
      { file: grnFile, type: "Goods Received Note" },
      { file: receiptFile, type: "Receipt" },
      { file: otherFile, type: "Other" },
    ];
    supporting.forEach(({ file, type }) => {
      if (file) {
        fd.append("supporting", file);
        fd.append("supportingType", type);
      }
    });

    setSubmitting(true);
    (async () => {
      const result = await createSupplierPaymentRequest(fd);
      if (result.ok) {
        router.push(`/requests/${result.id}`);
      } else {
        setServerError(result.error);
        setSubmitting(false);
      }
    })();
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* ── Left: form ─────────────────────────────────────────────────── */}
        <div className="col-span-1 lg:col-span-2 space-y-6">
          {!userDepartment && (
            <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <span className="text-amber-500 text-base leading-5 shrink-0">⚠</span>
              <p className="text-sm text-amber-800">
                <span className="font-semibold">Your profile has no department.</span> A supplier payment
                voucher cannot be routed without a department. Please contact your administrator.
              </p>
            </div>
          )}

          {/* Voucher header */}
          <Card>
            <CardHeader><CardTitle>Voucher Details</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Voucher No.">
                  <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-400 italic">
                    Auto-generated on submission
                  </p>
                </Field>
                <Field label="Date" required error={errors.voucherDate?.message}>
                  <Input type="date" min={todayStr()} {...register("voucherDate")} />
                </Field>
              </div>
              <Field label="Payment Type" required error={errors.paymentTypeMethod?.message}>
                <Select {...register("paymentTypeMethod")} defaultValue="">
                  <option value="" disabled>- Select payment type -</option>
                  {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                </Select>
              </Field>
            </CardContent>
          </Card>

          {/* Payee information */}
          <Card>
            <CardHeader><CardTitle>Payee Information</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Payee Name" required error={errors.payeeName?.message}>
                  <Input placeholder="" {...register("payeeName")} />
                </Field>
                <Field label="Vendor Code" required error={errors.vendorCode?.message}>
                  <Input placeholder="" {...register("vendorCode")} />
                </Field>
              </div>
              <Field label="Address" required error={errors.payeeAddress?.message}>
                <Textarea rows={2} placeholder="" {...register("payeeAddress")} />
              </Field>
            </CardContent>
          </Card>

          {/* Payment information */}
          <Card>
            <CardHeader><CardTitle>Payment Information</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Invoice No." required error={errors.invoiceNo?.message}>
                  <Input placeholder="" {...register("invoiceNo")} />
                </Field>
                <Field label="Invoice Date" required error={errors.invoiceDate?.message}>
                  <Input type="date" {...register("invoiceDate")} />
                </Field>
              </div>
              <Field label="Description of Payment" required error={errors.description?.message}>
                <Textarea rows={3} placeholder="" {...register("description")} />
              </Field>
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
                    placeholder="0.00"
                    {...amountField}
                    onChange={(e) => {
                      e.target.value = sanitizeAmountInput(e.target.value);
                      void amountField.onChange(e);
                    }}
                  />
                </Field>
              </div>
              <Field label="Amount in Words" required error={errors.amountInWords?.message}>
                <Input placeholder="e.g. One thousand two hundred Rupees only" {...register("amountInWords")} />
              </Field>
            </CardContent>
          </Card>

          {/* Accounting information */}
          <Card>
            <CardHeader><CardTitle>Accounting Information (Internal)</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="GL Account" required error={errors.glAccount?.message}>
                  <Input placeholder="" {...register("glAccount")} />
                </Field>
                <Field label="Cost Centre" required error={errors.costCentre?.message}>
                  <Input placeholder="" {...register("costCentre")} />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Department" required error={errors.accountingDept?.message}>
                  {/* Department auto-fills from the requester profile and is read-only.
                      TODO: FD to confirm whether this is requester dept or separate accounting dept */}
                  <input type="hidden" {...register("accountingDept")} />
                  <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
                    {userDepartment ? humanDepartment(userDepartment) : "- Not assigned -"}
                  </p>
                </Field>
                <Field label="Project / Activity Code" required error={errors.projectCode?.message}>
                  <Input placeholder="" {...register("projectCode")} />
                </Field>
              </div>
            </CardContent>
          </Card>

          {/* Bank details */}
          <Card>
            <CardHeader>
              <CardTitle>Bank Details <span className="text-xs font-normal text-gray-400">(optional)</span></CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Bank Name" error={errors.payeeBankName?.message}>
                  <Input placeholder="" {...register("payeeBankName")} />
                </Field>
                <Field label="Account Name" error={errors.bankAccountName?.message}>
                  <Input {...register("bankAccountName")} />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Account Number" error={errors.bankAccountNumber?.message}>
                  <Input {...register("bankAccountNumber")} />
                </Field>
                <Field label="Reference Number" error={errors.bankReferenceNumber?.message}>
                  <Input {...register("bankReferenceNumber")} />
                </Field>
              </div>
            </CardContent>
          </Card>

          {/* Finance Use Only - shown to requester but disabled (filled later by Finance Team) */}
          <Card>
            <CardHeader>
              <CardTitle>Finance Use Only</CardTitle>
              <p className="text-xs text-gray-400 mt-1">To be completed by Finance Team.</p>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Payment Reference">
                  <Input disabled placeholder="" className="bg-gray-50 text-gray-400" />
                </Field>
                <Field label="Posting Date">
                  <Input type="date" disabled className="bg-gray-50 text-gray-400" />
                </Field>
              </div>
              <Field label="Processed By">
                <Input disabled placeholder="" className="bg-gray-50 text-gray-400" />
              </Field>
            </CardContent>
          </Card>

          {/* Supporting documents */}
          <Card>
            <CardHeader><CardTitle>Supporting Documents</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-1.5">
                <Label>Invoice <span className="text-red-500">*</span></Label>
                <input
                  ref={invoiceRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-gray-500 file:mr-3 file:border-0 file:bg-indigo-50 file:text-indigo-700 file:text-xs file:font-medium file:rounded file:px-2 file:py-1 cursor-pointer"
                  onChange={(e) => setInvoiceFile(e.target.files?.[0] ?? null)}
                  disabled={submitting}
                />
                {invoiceFile ? (
                  <p className="text-xs text-green-600">{invoiceFile.name} selected</p>
                ) : (
                  <p className="text-xs text-gray-400">PDF, PNG or JPG · max 10 MB · required</p>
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

          {/* Approval & Authorization - four-block panel (only Prepared By is active on the form) */}
          <Card>
            <CardHeader><CardTitle>Approval &amp; Authorization</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-gray-500">
                Sign as <span className="font-medium text-gray-700">Prepared By</span> to submit.
                The remaining signatures are collected at each later stage.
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
                            <button
                              type="button"
                              onClick={() => setShowSignature(true)}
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
                            onClick={() => setShowSignature(true)}
                            className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs h-8"
                          >
                            Add signature
                          </Button>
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
            <Button type="button" variant="outline" onClick={() => router.push("/requests")} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {submitting ? "Submitting…" : "Submit Voucher"}
            </Button>
          </div>
        </div>

        {/* ── Right: summary ─────────────────────────────────────────────── */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Voucher Route
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Entity / Department info block */}
              <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-gray-500 shrink-0">Entity</dt>
                  <dd className="text-gray-900 text-right font-medium">
                    {entity === "NEG" ? "NEXT Education Group" : entity === "NC" ? "NEXT Campus" : "-"}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-gray-500 shrink-0">Department</dt>
                  <dd className="text-gray-900 text-right font-medium truncate">{humanDepartment(userDepartment)}</dd>
                </div>
              </div>

              {/* Visual stepper */}
              <div className="space-y-4">
                <RouteStep
                  label="Prepared By"
                  note={userName}
                  sub="You create and sign the voucher"
                  state={signature ? "done" : "active"}
                />
                <Separator />
                <RouteStep
                  label="Finance Verification"
                  sub="Finance Team verifies and signs"
                  state="pending"
                />
                <Separator />
                <RouteStep
                  label="Executive Approval"
                  note={execRole ? `${humanRole(execRole)}${spvExecName ? ` · ${spvExecName}` : ""}` : undefined}
                  sub="Reviews and signs"
                  state="pending"
                />
                <Separator />
                <RouteStep
                  label="Finance Director"
                  sub="Final signature"
                  state="pending"
                />
                <Separator />
                <RouteStep
                  label="Payment"
                  sub="Finance Team processes payment"
                  state="pending"
                />
                <Separator />
                <RouteStep
                  label="Completed"
                  state="pending"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Voucher Summary
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-2 text-sm">
                {[
                  { label: "Payee", value: watched.payeeName || "-" },
                  { label: "Invoice No.", value: watched.invoiceNo || "-" },
                  {
                    label: "Amount",
                    value: watched.amount && watched.currency
                      ? formatCurrency(Number(watched.amount).toFixed(2), watched.currency)
                      : "-",
                  },
                  { label: "Payment Type", value: watched.paymentTypeMethod || "-" },
                  { label: "Invoice", value: invoiceFile ? invoiceFile.name : "Not uploaded" },
                  { label: "Signature", value: signature ? "Signed" : "Not signed" },
                ].map(({ label, value }) => (
                  <div key={label} className="flex justify-between gap-2">
                    <dt className="text-gray-500 shrink-0">{label}</dt>
                    <dd className={["text-right font-medium truncate", value === "Not uploaded" || value === "Not signed" ? "text-red-500" : "text-gray-900"].join(" ")}>
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}
