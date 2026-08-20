"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { createSupplierPaymentRequest } from "@/app/actions/vouchers";
import { newUploadSessionId, uploadAllDirectly, checkTotalUploadSize } from "@/lib/direct-upload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Paperclip, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCurrency, humanRole, humanDepartment, sanitizeAmountInput } from "@/lib/format";
import { getEntityForDepartment, getSpvExecApprover, SPV_CEO_ELIGIBLE_DEPARTMENTS, FACULTY_PAYMENT_DEPARTMENTS, NC_LM_APPROVAL_DEPARTMENTS } from "@/lib/constants/departments";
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
  vendorCode: z.string().trim().optional(),
  payeeAddress: z.string().trim().min(1, "Required"),
  // Faculty Payments only - conditionally required, enforced manually in onSubmit (mirrors
  // the spvExecRoute/signature checks below, since the requirement depends on component
  // state, not a static schema rule). Format is validated here regardless of whether it's
  // required, so a stray typo is still caught for any department that happens to fill it in.
  payeeEmail: z.string().trim().email("Enter a valid email address").optional().or(z.literal("")),
  invoiceNo: z.string().trim().min(1, "Required"),
  invoiceDate: z.string().min(1, "Required"),
  description: z.string().trim().min(1, "Required"),
  currency: z.string().min(1, "Required"),
  amount: z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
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

interface Props {
  userName: string;
  userRole: string;
  userDepartment: string | null;
  // Only meaningful for the NC Line Manager prediction below - Faculty Payments' own skip
  // (userRole === "LINE_MANAGER") never reads this flag.
  userSkipsLineManagerReview?: boolean;
  spvExecName?: string | null;
  spvFdName?: string | null;
  previousTypedSignature?: string | null;
  previousUploadedSignature?: string | null;
  // Gates the direct-to-S3 upload flow (Stage 3) - server-derived from isS3Configured() in
  // the parent page component. False falls back to the exact old server-action-proxied
  // upload behavior, unchanged.
  useDirectUpload?: boolean;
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
// Blocking modal - eligible-department creators must choose CEO vs FD routing before
// interacting with the rest of the form. No close button, no backdrop-click-to-dismiss,
// no Escape handling - the only way to proceed is picking one of the two options.
function SpvExecRouteModal({ onSelect, isFacultyDept, ceoName, fdName }: {
  onSelect: (route: "CEO" | "FD" | "FACULTY") => void;
  isFacultyDept: boolean;
  // Real, live-looked-up names (fetched server-side in app/requests/new/page.tsx) so these
  // labels never go stale if the CEO or FD changes. Both fall back to the generic role
  // wording if, for some edge-case reason, no active user currently holds that role.
  ceoName?: string | null;
  fdName?: string | null;
}) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spv-exec-route-modal-title"
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
        <h2 id="spv-exec-route-modal-title" className="text-base font-semibold text-gray-900 mb-2">
          How should this voucher route?
        </h2>
        <p className="text-sm text-gray-500 mb-5">
          Choose how this Supplier Payment Voucher should be routed for approval before continuing.
        </p>
        <div className="space-y-3">
          {isFacultyDept ? (
            <button
              type="button"
              onClick={() => onSelect("FACULTY")}
              className="flex items-center gap-3 w-full rounded-xl border-2 border-gray-200 bg-white hover:border-indigo-400 hover:bg-indigo-50 px-4 py-3.5 text-left transition-all"
            >
              <span className="font-semibold text-sm text-gray-900">Faculty Payments</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelect("CEO")}
              className="flex items-center gap-3 w-full rounded-xl border-2 border-gray-200 bg-white hover:border-indigo-400 hover:bg-indigo-50 px-4 py-3.5 text-left transition-all"
            >
              <span className="font-semibold text-sm text-gray-900">DXB Requests (Route to {ceoName || "CEO"})</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelect("FD")}
            className="flex items-center gap-3 w-full rounded-xl border-2 border-gray-200 bg-white hover:border-teal-400 hover:bg-teal-50 px-4 py-3.5 text-left transition-all"
          >
            <span className="font-semibold text-sm text-gray-900">NGES Requests (Route to {fdName || "Finance Director"})</span>
          </button>
        </div>
      </div>
    </div>
  );
}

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

export function SpvForm({ userName, userRole, userDepartment, userSkipsLineManagerReview = false, spvExecName, spvFdName, previousTypedSignature, previousUploadedSignature, useDirectUpload = false }: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [uploadSessionId] = useState(newUploadSessionId);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  // Files
  const [invoiceFiles, setInvoiceFiles] = useState<File[]>([]);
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
    setError,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      voucherDate: todayStr(),
      currency: "LKR",
    },
  });

  const amountField = register("amount");

  const watched = watch();
  const entity = userDepartment ? getEntityForDepartment(userDepartment) : null;
  const execRole = userDepartment ? getSpvExecApprover(userDepartment) : null;

  // Eligible departments must explicitly choose CEO vs FD routing before the rest of the
  // form is usable (enforced by the blocking modal below). Non-eligible departments never
  // set this - spvExecRoute stays null and nothing is sent, matching the server's own
  // auto-default to "FD" for those departments.
  // Override, checked before department eligibility: a Head of Academics must never see the
  // CEO/FD choice modal for his own SPVs, regardless of department - see the matching override
  // in createSupplierPaymentRequest (app/actions/vouchers.ts) for the full reasoning. Forcing
  // this false here means showExecRouteModal below never fires for him, and spvExecRoute stays
  // null client-side (matching the server's own auto-default to "FD" for non-eligible creators).
  const isEligibleForExecChoice = userRole !== "HEAD_OF_ACADEMICS" && !!userDepartment && SPV_CEO_ELIGIBLE_DEPARTMENTS.has(userDepartment);
  const isFacultyDept = !!userDepartment && FACULTY_PAYMENT_DEPARTMENTS.has(userDepartment);
  const [spvExecRoute, setSpvExecRoute] = useState<"CEO" | "FD" | "FACULTY" | null>(null);
  const showExecRouteModal = isEligibleForExecChoice && spvExecRoute === null;
  // This whole CEO/FD mechanism is NEG-only and never applies to NC - NC has no eligible
  // departments, so its modal never fires and spvExecRoute stays null forever for an NC
  // creator, exactly like a NEG non-eligible department. Checking spvExecRoute alone can't
  // tell those two "null" cases apart, so entity must gate this first: for anything that
  // isn't NEG (NC, or an unmapped department), Executive Approval always shows, unconditionally,
  // exactly as it did before this feature existed. Only within NEG does the explicit choice
  // ("CEO" vs "FD"/auto-default) decide whether it shows. "FACULTY" never shows this stage - as
  // of Stage 3, a Faculty Payment's exec-tier approval is Head of Academics, a separate stage
  // below, not CEO/COO Executive Approval.
  const showExecApprovalStage = entity !== "NEG" || spvExecRoute === "CEO";
  // No persisted request/signature exists yet at creation time, so this preview can't use the
  // signature/status-based signal the rest of the app uses (has(LM_APPROVED_BY) || status ===
  // SPV_AWAITING_LM_APPROVAL) - there's no status or signature history to read. Instead it
  // predicts the outcome directly from the current creator's own department/role/flag, mirroring
  // exactly what createSupplierPaymentRequest (app/actions/vouchers.ts) will decide on submit.
  // Two independent predictions, matching the two independent backend mechanisms:
  //  - Faculty Payments (NEG): spvExecRoute === "FACULTY", skipped when the creator IS the
  //    Line Manager himself (same principle as LM_REVIEW being skipped for a Line Manager's own
  //    standard requests).
  //  - NC Line Manager stage: department is in NC_LM_APPROVAL_DEPARTMENTS, skipped when the
  //    creator IS the Line Manager, OR has skipsLineManagerReview set.
  // These two predictions are mutually exclusive in practice (FACULTY_PAYMENT_DEPARTMENTS is
  // NEG-only, NC_LM_APPROVAL_DEPARTMENTS is NC-only), but combined with OR rather than assumed
  // exclusive, so neither depends on the other's department list staying disjoint.
  const isNcLmApprovalDept = !!userDepartment && NC_LM_APPROVAL_DEPARTMENTS.has(userDepartment);
  const showLmApprovalStage =
    (spvExecRoute === "FACULTY" && userRole !== "LINE_MANAGER") ||
    (isNcLmApprovalDept && userRole !== "LINE_MANAGER" && !userSkipsLineManagerReview);
  const showHoaApprovalStage = spvExecRoute === "FACULTY";
  const signatureBlocks = SIGNATURE_BLOCKS.filter((b) => {
    if (b.role === "LM_APPROVED_BY") return showLmApprovalStage;
    if (b.role === "APPROVED_BY") return showExecApprovalStage;
    if (b.role === "HEAD_OF_ACADEMICS_APPROVED_BY") return showHoaApprovalStage;
    return true;
  });

  function onSubmit(values: FormValues) {
    setServerError(null);
    // Defensive belt-and-braces check - the blocking modal already prevents reaching this
    // point without a choice for eligible departments, but never submit without one regardless.
    if (isEligibleForExecChoice && !spvExecRoute) {
      setServerError("Please choose how this voucher should route before submitting.");
      return;
    }
    // Payee Email is mandatory only for Faculty Payments - the field isn't even rendered for
    // any other route, so this can only fire when spvExecRoute === "FACULTY".
    if (spvExecRoute === "FACULTY" && !values.payeeEmail?.trim()) {
      setError("payeeEmail", { message: "Payee email is required for Faculty Payments" });
      return;
    }
    if (invoiceFiles.length === 0) {
      setServerError("Please upload the invoice document before submitting.");
      return;
    }
    // Total-per-submission cap (Stage 4) - across ALL categories combined (Invoice + PO +
    // GRN + Receipt + Other). Creation has no existing attachments to account for.
    const allStagedFiles = [...invoiceFiles, poFile, grnFile, receiptFile, otherFile].filter(
      (f): f is File => f !== null
    );
    const totalSizeError = checkTotalUploadSize(allStagedFiles);
    if (totalSizeError) {
      setServerError(totalSizeError);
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
    if (spvExecRoute) {
      fd.append("spvExecRoute", spvExecRoute);
    }
    fd.append("signatureType", signature.signatureType);
    fd.append("signatureValue", signature.signatureValue);
    fd.append("signedDate", signature.signedDate);

    // Every category combined into one ordered list, mirroring exactly how the server
    // already tags Invoice/Purchase Order/Goods Received Note/Receipt/Other - so both the
    // direct-upload path (below) and the old path (untouched) describe the identical set of
    // files the same way.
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
          uploadSessionId,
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
      }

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
    <>
      {showExecRouteModal && (
        <SpvExecRouteModal
          onSelect={setSpvExecRoute}
          isFacultyDept={isFacultyDept}
          ceoName={spvExecName}
          fdName={spvFdName}
        />
      )}
      <form onSubmit={handleSubmit(onSubmit)} autoComplete="off">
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
                  <Input type="date" min={todayStr()} autoComplete="off-voucherDate" {...register("voucherDate")} />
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
                  <Input placeholder="" autoComplete="off-payeeName" {...register("payeeName")} />
                </Field>
                <Field label="Vendor Code" error={errors.vendorCode?.message}>
                  <Input placeholder="" autoComplete="off-vendorCode" {...register("vendorCode")} />
                </Field>
                {spvExecRoute === "FACULTY" && (
                  <Field label="Payee Email" required error={errors.payeeEmail?.message}>
                    <Input type="email" placeholder="" autoComplete="off-payeeEmail" {...register("payeeEmail")} />
                  </Field>
                )}
              </div>
              <Field label="Address" required error={errors.payeeAddress?.message}>
                <Textarea rows={2} placeholder="" autoComplete="off-payeeAddress" {...register("payeeAddress")} />
              </Field>
            </CardContent>
          </Card>

          {/* Payment information */}
          <Card>
            <CardHeader><CardTitle>Payment Information</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Invoice No." required error={errors.invoiceNo?.message}>
                  <Input placeholder="" autoComplete="off-invoiceNo" {...register("invoiceNo")} />
                </Field>
                <Field label="Invoice Date" required error={errors.invoiceDate?.message}>
                  <Input type="date" autoComplete="off-invoiceDate" {...register("invoiceDate")} />
                </Field>
              </div>
              <Field label="Description of Payment" required error={errors.description?.message}>
                <Textarea rows={3} placeholder="" autoComplete="off-description" {...register("description")} />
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
                    autoComplete="off-amount"
                    {...amountField}
                    onChange={(e) => {
                      e.target.value = sanitizeAmountInput(e.target.value);
                      void amountField.onChange(e);
                    }}
                  />
                </Field>
              </div>
              <Field label="Amount in Words" required error={errors.amountInWords?.message}>
                <Input placeholder="e.g. One thousand two hundred Rupees only" autoComplete="off-amountInWords" {...register("amountInWords")} />
              </Field>
            </CardContent>
          </Card>

          {/* Accounting information */}
          <Card>
            <CardHeader><CardTitle>Accounting Information (Internal)</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="GL Account" error={errors.glAccount?.message}>
                  <Input placeholder="" autoComplete="off-glAccount" {...register("glAccount")} />
                </Field>
                <Field label="Cost Centre" error={errors.costCentre?.message}>
                  <Input placeholder="" autoComplete="off-costCentre" {...register("costCentre")} />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Department" error={errors.accountingDept?.message}>
                  <Input placeholder="" autoComplete="off-accountingDept" {...register("accountingDept")} />
                </Field>
                <Field label="Project / Activity Code" error={errors.projectCode?.message}>
                  <Input placeholder="" autoComplete="off-projectCode" {...register("projectCode")} />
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
                  <Input placeholder="" autoComplete="off-payeeBankName" {...register("payeeBankName")} />
                </Field>
                <Field label="Account Name" error={errors.bankAccountName?.message}>
                  <Input autoComplete="off-bankAccountName" {...register("bankAccountName")} />
                </Field>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Account Number" error={errors.bankAccountNumber?.message}>
                  <Input autoComplete="off-bankAccountNumber" {...register("bankAccountNumber")} />
                </Field>
                <Field label="Reference Number" error={errors.bankReferenceNumber?.message}>
                  <Input autoComplete="off-bankReferenceNumber" {...register("bankReferenceNumber")} />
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
                  <Input disabled placeholder="" autoComplete="off" className="bg-gray-50 text-gray-400" />
                </Field>
                <Field label="Posting Date">
                  <Input type="date" disabled autoComplete="off" className="bg-gray-50 text-gray-400" />
                </Field>
              </div>
              <Field label="Processed By">
                <Input disabled placeholder="" autoComplete="off" className="bg-gray-50 text-gray-400" />
              </Field>
            </CardContent>
          </Card>

          {/* Supporting documents */}
          <Card>
            <CardHeader><CardTitle>Supporting Documents</CardTitle></CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label>Invoice <span className="text-red-500">*</span></Label>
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
                {invoiceFiles.length < 10 && (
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
                  accept=".pdf,.png,.jpg,.jpeg,.zip,application/zip,application/x-zip-compressed"
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files ?? []);
                    if (files.length > 0) {
                      setInvoiceFiles((prev) => [...prev, ...files].slice(0, 10));
                    }
                    if (invoiceRef.current) invoiceRef.current.value = "";
                  }}
                  disabled={submitting}
                />
                {invoiceFiles.length === 0 && (
                  <p className="text-xs text-gray-400">PDF, PNG, JPG or ZIP · at least 1 required</p>
                )}
                {invoiceFiles.length >= 10 && (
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

          {/* Approval & Authorization - four-block panel (only Prepared By is active on the form) */}
          <Card>
            <CardHeader><CardTitle>Approval &amp; Authorization</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-gray-500">
                Sign as <span className="font-medium text-gray-700">Prepared By</span> to submit.
                The remaining signatures are collected at each later stage.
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
            <Button type="button" variant="outline" onClick={() => router.push("/requests")} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={submitting || (isEligibleForExecChoice && !spvExecRoute)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {uploadProgress
                ? `Uploading ${uploadProgress.done}/${uploadProgress.total}…`
                : submitting ? "Submitting…" : "Submit Voucher"}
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
                {showLmApprovalStage && (
                  <>
                    <RouteStep
                      label="Line Manager Approval"
                      sub="Your Line Manager reviews and signs"
                      state="pending"
                    />
                    <Separator />
                  </>
                )}
                <RouteStep
                  label="Finance Verification"
                  sub="Finance Team verifies and signs"
                  state="pending"
                />
                {showExecApprovalStage && (
                  <>
                    <Separator />
                    <RouteStep
                      label="Executive Approval"
                      note={execRole ? `${humanRole(execRole)}${spvExecName ? ` · ${spvExecName}` : ""}` : undefined}
                      sub="Reviews and signs"
                      state="pending"
                    />
                  </>
                )}
                {showHoaApprovalStage && (
                  <>
                    <Separator />
                    <RouteStep
                      label="Head of Academics Approval"
                      sub="Reviews and signs"
                      state="pending"
                    />
                  </>
                )}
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
                  {
                    label: "Invoice",
                    value: invoiceFiles.length > 0
                      ? `${invoiceFiles.length} file${invoiceFiles.length > 1 ? "s" : ""}`
                      : "Not uploaded",
                  },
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
    </>
  );
}
