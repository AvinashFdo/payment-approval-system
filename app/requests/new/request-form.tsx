"use client";

import { useState, useTransition, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { createRequest } from "@/app/actions/requests";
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
import { formatCurrency, getMinNeededByDateString, humanRole, humanDepartment, sanitizeAmountInput } from "@/lib/format";
import type { Role } from "@prisma/client";
import { SELECTABLE_DEPARTMENTS, getExecApproverForDepartment, skipsExecReviewForDepartment } from "@/lib/constants/departments";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { SpvForm } from "./spv-form";
import { type RequestTypeChoice } from "./request-type-selector";

const CURRENCIES = [
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "LKR", label: "LKR - Sri Lankan Rupee" },
  { value: "KES", label: "KES - Kenyan Shilling" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
];
const BILLING_CYCLES = ["One-time", "Monthly", "Quarterly", "Annual"];

const schema = z.object({
  requestType: z.enum(["PAYMENT", "REIMBURSEMENT"]),
  department: z.string().min(1, "Required"),
  description: z.string().min(1, "Required"),
  vendor: z.string().optional(),
  amount: z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Required"),
  billingCycle: z.string().optional(),
  duration: z.string().optional(),
  expenseDate: z.string().optional(),
  businessJustification: z.string().optional(),
  neededByDate: z.string().optional(),
  lineManagerId: z.string().optional(),
  financeTeamMemberId: z.string().optional(),
  execId: z.string().optional(),
  budgetSourceId: z.string().optional(),
  budgetJustification: z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.requestType === "REIMBURSEMENT") {
    if (!data.expenseDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["expenseDate"] });
    }
    if (data.expenseDate) {
      const d = new Date(data.expenseDate);
      if (d > new Date()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Expense date cannot be in the future", path: ["expenseDate"] });
      }
    }
  } else {
    // PAYMENT
    if (!data.vendor?.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["vendor"] });
    if (!data.billingCycle) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["billingCycle"] });
    if (!data.businessJustification || data.businessJustification.length < 10) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Minimum 10 characters", path: ["businessJustification"] });
    }
    if (!data.neededByDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["neededByDate"] });
    } else if (data.neededByDate < getMinNeededByDateString()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Needed by date must be at least 3 calendar days from today", path: ["neededByDate"] });
    }
    if (!data.budgetSourceId) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please select a budget source", path: ["budgetSourceId"] });
    if (data.budgetSourceId === "NOT_BUDGETED" && !data.budgetJustification?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please provide a justification for unbudgeted requests", path: ["budgetJustification"] });
    }
    if (data.billingCycle && data.billingCycle !== "One-time") {
      if (!data.duration?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["duration"] });
      } else {
        const n = parseInt(data.duration, 10);
        if (isNaN(n) || n < 2 || n > 120) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Duration must be between 2 and 120 cycles", path: ["duration"] });
        }
      }
    }
  }
});
type FormValues = z.infer<typeof schema>;

interface LineManager { id: string; name: string; email: string; department: string | null; role: string; }
interface FinanceTeamMember { id: string; name: string | null; email: string; }
interface ExecUser { id: string; name: string | null; email: string; role: string; }
interface LineManagerInfo { id: string; name: string | null; role: string; }
interface BudgetSourceOption { id: string; name: string; }
interface CardOption {
  id: string;
  last4: string;
  cardHolder: string;
  expiryMonth?: number | null;
  expiryYear?: number | null;
  colorScheme: string;
  currency: string;
  isActive: boolean;
  remainingBalance: number;
  totalAvailable: number;
  totalSpent: number;
}

interface Props {
  userRole: Role;
  userDepartment: string | null;
  userLineManager: LineManagerInfo | null;
  userCompany: string | null;
  userSkipsLineManagerReview?: boolean;
  lineManagers: LineManager[];
  financeTeamMembers: FinanceTeamMember[];
  execUsers: ExecUser[];
  budgetSources: BudgetSourceOption[];
  activeCards?: CardOption[];
  userName: string;
  previousTypedSignature?: string | null;
  previousUploadedSignature?: string | null;
  spvExecName?: string | null;
  spvFdName?: string | null;
  initialType?: RequestTypeChoice;
  // Gates the entire direct-to-S3 upload flow (Stage 2) - server-derived from
  // isS3Configured() in the parent page component. False (local dev, no S3 credentials)
  // falls back to the exact old server-action-proxied upload behavior, unchanged.
  useDirectUpload?: boolean;
}

// newUploadSessionId / uploadAllDirectly now live in lib/direct-upload.ts, shared with the
// SPV creation/resubmit forms rather than duplicated per form (Stage 3).

// ── Module-level sub-components ───────────────────────────────────────────────

interface FieldProps { label: string; error?: string; children: React.ReactNode }
function Field({ label, error, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

function ReadOnlyValue({ value }: { value: string }) {
  return (
    <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
      {value}
    </p>
  );
}

interface RouteStepProps { label: string; sub?: string; state: "done" | "active" | "pending" | "skipped" }
function RouteStep({ label, sub, state }: RouteStepProps) {
  return (
    <div className="flex items-start gap-3">
      <div className={cn(
        "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
        state === "done"    && "border-indigo-600 bg-indigo-600 text-white",
        state === "active"  && "border-indigo-600 bg-white text-indigo-700",
        state === "pending" && "border-gray-200 bg-white text-gray-400",
        state === "skipped" && "border-gray-200 bg-gray-100 text-gray-400",
      )}>
        {state === "done" ? "✓" : state === "skipped" ? "-" : ""}
      </div>
      <div>
        <p className={cn("text-sm font-medium",
          state === "active"  ? "text-indigo-700" :
          state === "pending" ? "text-gray-400"   :
          state === "skipped" ? "text-gray-400"   : "text-gray-700"
        )}>{label}</p>
        {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

const EXEC_ROLES = ["CHAIRMAN", "CEO", "COO"] as const;

// ── Card Picker Modal ─────────────────────────────────────────────────────────

function CardPickerModal({
  cards,
  selectedId,
  onSelect,
  onClose,
}: {
  cards: CardOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Select Payment Card</h2>
            <p className="text-sm text-gray-500 mt-0.5">Choose the credit card to use for this payment.</p>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="overflow-y-auto p-6">
          {cards.length === 0 ? (
            <div className="text-center py-10 text-gray-400">
              <p className="text-sm">No active credit cards found.</p>
              <p className="text-xs mt-1">Add a card in Finance → Credit Cards first.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => { onSelect(card.id); onClose(); }}
                  onMouseEnter={() => setHovered(card.id)}
                  onMouseLeave={() => setHovered(null)}
                  className={[
                    "rounded-xl p-3 text-left transition-all border-2",
                    selectedId === card.id
                      ? "border-indigo-500 bg-indigo-50"
                      : hovered === card.id
                      ? "border-indigo-300 bg-gray-50"
                      : "border-transparent bg-gray-50 hover:border-indigo-200",
                  ].join(" ")}
                >
                  <CreditCardDisplay
                    last4={card.last4}
                    cardHolder={card.cardHolder}
                    expiryMonth={card.expiryMonth ?? undefined}
                    expiryYear={card.expiryYear ?? undefined}
                    colorScheme={card.colorScheme}
                    currency={card.currency}
                    isActive={card.isActive}
                    remainingBalance={card.remainingBalance}
                    totalAvailable={card.totalAvailable}
                    totalSpent={card.totalSpent}
                    compact
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main form ─────────────────────────────────────────────────────────────────

export function RequestForm({
  userRole, userDepartment, userLineManager, userSkipsLineManagerReview = false,
  lineManagers, financeTeamMembers, execUsers, budgetSources, activeCards = [], userName,
  previousTypedSignature, previousUploadedSignature, spvExecName, spvFdName, initialType = "PAYMENT",
  useDirectUpload = false,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const showSpv = initialType === "SUPPLIER_PAYMENT";
  const [serverError, setServerError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<File[]>([]);
  const attachmentRef = useRef<HTMLInputElement>(null);
  const [selectedCardId, setSelectedCardId] = useState<string>("");
  const [showCardPicker, setShowCardPicker] = useState(false);
  const [expenseReceipts, setExpenseReceipts] = useState<File[]>([]);
  const expenseReceiptRef = useRef<HTMLInputElement>(null);
  const [reimbursementMethod, setReimbursementMethod] = useState<"BANK_TRANSFER" | "CREDIT_CARD">("BANK_TRANSFER");
  // One id per mount, shared by every file uploaded in this submission (see
  // newUploadSessionId's comment above).
  const [uploadSessionId] = useState(newUploadSessionId);
  // Simple "uploading N of M" progress - deliberately not per-file spinners/progress bars,
  // since no such pattern exists elsewhere in this form and the task explicitly asked not
  // to over-engineer this.
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  const isLMRequester   = userRole === "LINE_MANAGER";
  const isFDRequester   = userRole === "FINANCE_DIRECTOR";
  const isExecRequester = (EXEC_ROLES as readonly string[]).includes(userRole);
  const selectedCard    = activeCards.find((c) => c.id === selectedCardId) ?? null;
  // Explicitly flagged (Admin-set) - reports directly to an Executive, no Line Manager stage
  const skipsLMRequester = userSkipsLineManagerReview && !isLMRequester && !isFDRequester && !isExecRequester;
  // Pre-fill applies to regular employees/admins/finance_team - not LM/FD/exec
  const showPrefilledLM = !!userLineManager && !isLMRequester && !isFDRequester && !isExecRequester && !skipsLMRequester;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      requestType: initialType === "REIMBURSEMENT" ? "REIMBURSEMENT" : "PAYMENT",
      department: userDepartment ?? "",
      currency: "LKR",
      billingCycle: "One-time",
      lineManagerId: userLineManager?.id ?? "",
    },
  });

  const watchedValues  = watch();
  const amountField    = register("amount");
  const selectedLM     = lineManagers.find((lm) => lm.id === watchedValues.lineManagerId);
  const selectedFT     = financeTeamMembers.find((m) => m.id === watchedValues.financeTeamMemberId);
  const selectedExec   = execUsers.find((m) => m.id === watchedValues.execId);

  // Auto-determine exec from department - for LM requesters (their chosen department)
  // and for employees explicitly flagged to skip Line Manager review (their fixed profile department)
  const autoExecRole = isLMRequester
    ? getExecApproverForDepartment(watchedValues.department ?? "")
    : skipsLMRequester
    ? getExecApproverForDepartment(userDepartment ?? "")
    : null;
  const autoExec     = autoExecRole ? execUsers.find((m) => m.role === autoExecRole) : null;

  const requestTypeValue = watchedValues.requestType ?? "PAYMENT";
  const isReimbursement  = requestTypeValue === "REIMBURSEMENT";

  // Some departments (e.g. NGES Consultancy) skip Executive Review entirely for
  // Payment Requests / Reimbursements - goes straight from Line Manager to Finance
  // Director. Never applies to SUPPLIER_PAYMENT (handled by the separate SpvForm).
  const deptSkipsExecReview = skipsExecReviewForDepartment(watchedValues.department ?? "", requestTypeValue);

  useEffect(() => {
    if (isLMRequester) {
      setValue("execId", deptSkipsExecReview ? "" : (autoExec?.id ?? ""));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoExec?.id, isLMRequester, deptSkipsExecReview]);

  // When switching request type, reset currency to a sensible default
  const prevRequestType = useRef(requestTypeValue);
  useEffect(() => {
    if (requestTypeValue !== prevRequestType.current) {
      prevRequestType.current = requestTypeValue;
      if (requestTypeValue === "REIMBURSEMENT") {
        setValue("currency", "LKR");
      } else {
        setValue("currency", "LKR");
      }
    }
  }, [requestTypeValue, setValue]);

  // Effective LM name/role for sidebar - prefer the pre-filled object, fall back to selected
  const effectiveLMName   = userLineManager?.name ?? selectedLM?.name ?? null;
  const effectiveLMIsFD   = userLineManager
    ? userLineManager.role === "FINANCE_DIRECTOR"
    : selectedLM?.role === "FINANCE_DIRECTOR";
  const selectedLMIsFD    = !isLMRequester && !isFDRequester && !isExecRequester && effectiveLMIsFD;

  // Incomplete profile banner: show when both department and LM are unset
  // (not relevant for LM/FD/exec who manage their own routing, nor for employees
  // flagged to skip Line Manager review - they only need a department)
  const showIncompleteWarning = skipsLMRequester
    ? !userDepartment
    : !userDepartment && !userLineManager &&
      !isLMRequester && !isFDRequester && !isExecRequester;

  // Thin wrapper around the shared uploadAllDirectly (lib/direct-upload.ts) that wires its
  // progress/error callbacks into this form's local state.
  async function uploadStagedFiles(files: File[]) {
    const result = await uploadAllDirectly(
      files,
      uploadSessionId,
      (done, total) => setUploadProgress({ done, total }),
      (fileName, message) => setServerError(`"${fileName}" failed to upload: ${message}`)
    );
    setUploadProgress(null);
    return result;
  }

  function onSubmit(values: FormValues) {
    setServerError(null);

    if (isReimbursement) {
      if (expenseReceipts.length === 0) {
        setServerError("Please upload at least one expense receipt.");
        return;
      }
      const totalSizeError = checkTotalUploadSize(expenseReceipts);
      if (totalSizeError) {
        setServerError(totalSizeError);
        return;
      }
      if (isFDRequester && !values.financeTeamMemberId) {
        setServerError("Please assign a Finance Team member to process this reimbursement.");
        return;
      }
      if (isFDRequester && reimbursementMethod === "CREDIT_CARD" && !selectedCardId) {
        setServerError("Please select a credit card for this reimbursement.");
        return;
      }
      if (isLMRequester && !deptSkipsExecReview && !values.execId) {
        setServerError("Executive approver could not be determined for your department. Please contact Admin.");
        return;
      }
      startTransition(async () => {
        const fd = new FormData();
        fd.append("requestType", "REIMBURSEMENT");
        fd.append("department", values.department);
        fd.append("description", values.description);
        fd.append("amount", values.amount);
        fd.append("currency", values.currency);
        fd.append("billingCycle", "One-time");
        fd.append("vendor", "");
        fd.append("businessJustification", "Expense reimbursement");
        fd.append("neededByDate", values.expenseDate || new Date().toISOString().split("T")[0]);
        fd.append("budgetSourceId", "");
        if (values.expenseDate) fd.append("expenseDate", values.expenseDate);
        if (values.lineManagerId) fd.append("lineManagerId", values.lineManagerId);
        if (values.execId) fd.append("execId", values.execId);
        if (values.financeTeamMemberId) fd.append("financeTeamMemberId", values.financeTeamMemberId);
        if (isFDRequester) {
          fd.append("reimbursementMethod", reimbursementMethod);
          if (reimbursementMethod === "CREDIT_CARD" && selectedCardId) fd.append("creditCardId", selectedCardId);
        }

        if (useDirectUpload) {
          const uploaded = await uploadStagedFiles(expenseReceipts);
          if (!uploaded) return; // error already set, files/fields untouched
          fd.append("receiptKeys", JSON.stringify(uploaded));
        } else {
          expenseReceipts.forEach(f => fd.append("expenseReceipt", f));
        }

        const result = await createRequest(fd);
        if (result.ok) {
          router.push(`/requests/${result.id}`);
        } else {
          setServerError(result.error);
        }
      });
      return;
    }

    // PAYMENT path
    if (attachments.length === 0) {
      setServerError("Please upload at least one quotation or invoice.");
      return;
    }
    const paymentTotalSizeError = checkTotalUploadSize(attachments);
    if (paymentTotalSizeError) {
      setServerError(paymentTotalSizeError);
      return;
    }
    if (isLMRequester && !deptSkipsExecReview && !values.execId) {
      setServerError("Executive approver could not be determined for your department. Please contact Admin.");
      return;
    }
    if (isFDRequester && !selectedCardId) {
      setServerError("Please select a payment card before submitting.");
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      fd.append("requestType", "PAYMENT");
      Object.entries(values).forEach(([k, v]) => {
        if (k === "requestType") return; // already appended
        if (v !== undefined && v !== null) fd.append(k, String(v));
      });
      if (isFDRequester && selectedCardId) fd.append("creditCardId", selectedCardId);

      if (useDirectUpload) {
        const uploaded = await uploadStagedFiles(attachments);
        if (!uploaded) return; // error already set, files/fields untouched
        fd.append("attachmentKeys", JSON.stringify(uploaded));
      } else {
        attachments.forEach(f => fd.append("attachment", f));
      }

      const result = await createRequest(fd);
      if (result.ok) {
        router.push(`/requests/${result.id}`);
      } else {
        setServerError(result.error);
      }
    });
  }

  // Supplier Payment Voucher is a separate form with its own submission flow
  if (showSpv) {
    return (
      <SpvForm
        userName={userName}
        userRole={userRole}
        userDepartment={userDepartment}
        userSkipsLineManagerReview={userSkipsLineManagerReview}
        spvExecName={spvExecName}
        spvFdName={spvFdName}
        previousTypedSignature={previousTypedSignature}
        previousUploadedSignature={previousUploadedSignature}
        useDirectUpload={useDirectUpload}
      />
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} autoComplete="off">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">

        {/* ── Left: form fields ──────────────────────────────────────────── */}
        <div className="col-span-1 lg:col-span-2 space-y-6">

          {/* Hidden input to carry requestType in form data */}
          <input type="hidden" {...register("requestType")} />

          {/* Incomplete profile warning */}
          {showIncompleteWarning && (
            <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <span className="text-amber-500 text-base leading-5 shrink-0">⚠</span>
              <p className="text-sm text-amber-800">
                <span className="font-semibold">Your profile is incomplete.</span> Your department
                and line manager have not been assigned yet. Please contact your administrator
                before submitting a request, or fill in the fields manually below.
              </p>
            </div>
          )}

          {/* Payment Details Card - shown only for PAYMENT type */}
          {!isReimbursement && (
            <Card>
              <CardHeader>
                <CardTitle>Payment Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* Row 1 - Department + Currency */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Department" error={errors.department?.message}>
                    {userDepartment ? (
                      <>
                        {/* Hidden input keeps the value in RHF for form submission */}
                        <input type="hidden" {...register("department")} />
                        <ReadOnlyValue value={humanDepartment(userDepartment)} />
                      </>
                    ) : (
                      <Select {...register("department")} defaultValue="">
                        <option value="">- Not assigned -</option>
                        {SELECTABLE_DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>{humanDepartment(d)}</option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Currency" error={errors.currency?.message}>
                    <Select {...register("currency")}>
                      {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </Select>
                  </Field>
                </div>

                {/* Payment description */}
                <Field label="Payment Description / Purpose" error={errors.description?.message}>
                  <Input placeholder="" autoComplete="off-description" {...register("description")} />
                </Field>

                {/* Row 2 - Vendor + LM / Exec / Finance Team */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Payee / Vendor" error={errors.vendor?.message}>
                    <Input placeholder="" autoComplete="off-vendor" {...register("vendor")} />
                  </Field>

                  {isFDRequester ? (
                    <Field label="Assign to Finance Team Member" error={errors.financeTeamMemberId?.message}>
                      <Select {...register("financeTeamMemberId")}>
                        <option value="">Select team member</option>
                        {financeTeamMembers.map((m) => (
                          <option key={m.id} value={m.id}>{m.name ?? m.email}</option>
                        ))}
                      </Select>
                    </Field>
                  ) : isLMRequester ? (
                    <Field label="Executive Approver">
                      <input type="hidden" {...register("execId")} />
                      {deptSkipsExecReview ? (
                        <>
                          <p className="flex h-10 w-full items-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm text-indigo-700">
                            Goes straight to Finance Director
                          </p>
                          <p className="text-xs text-gray-400 mt-1">
                            This department&apos;s requests skip Executive Review
                          </p>
                        </>
                      ) : !watchedValues.department ? (
                        <p className="flex h-10 w-full items-center rounded-md border border-amber-200 bg-amber-50 px-3 text-sm text-amber-600">
                          Select a department to determine approver
                        </p>
                      ) : autoExec ? (
                        <ReadOnlyValue value={autoExec.name ?? autoExec.email} />
                      ) : (
                        <p className="flex h-10 w-full items-center rounded-md border border-red-200 bg-red-50 px-3 text-sm text-red-600">
                          {autoExecRole ? `No active ${humanRole(autoExecRole)} found - contact Admin` : "Not determined - contact Admin"}
                        </p>
                      )}
                    </Field>
                  ) : skipsLMRequester ? (
                    <Field label="Executive Approver">
                      {deptSkipsExecReview ? (
                        <p className="flex h-10 w-full items-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm text-indigo-700">
                          Goes straight to Finance Director
                        </p>
                      ) : autoExec ? (
                        <ReadOnlyValue value={autoExec.name ?? autoExec.email} />
                      ) : (
                        <p className="flex h-10 w-full items-center rounded-md border border-red-200 bg-red-50 px-3 text-sm text-red-600">
                          {autoExecRole ? `No active ${humanRole(autoExecRole)} found - contact Admin` : "Not determined - contact Admin"}
                        </p>
                      )}
                      <p className="text-xs text-gray-400 mt-1">
                        {deptSkipsExecReview
                          ? "You report directly to an executive and this department skips Executive Review - this request skips both stages"
                          : "You report directly to an executive - this request skips Line Manager review"}
                      </p>
                    </Field>
                  ) : !isExecRequester && (
                    <Field label="Line Manager" error={errors.lineManagerId?.message}>
                      {showPrefilledLM ? (
                        <>
                          {/* Hidden input carries the pre-filled LM ID through RHF */}
                          <input type="hidden" {...register("lineManagerId")} />
                          <ReadOnlyValue value={userLineManager!.name ?? ""} />
                          <p className="text-xs text-gray-400 mt-1">
                            Your line manager is set by your administrator
                          </p>
                        </>
                      ) : (
                        <Select {...register("lineManagerId")}>
                          <option value="">Select line manager</option>
                          {lineManagers.map((lm) => (
                            <option key={lm.id} value={lm.id}>
                              {lm.name}{lm.department ? ` - ${humanDepartment(lm.department)}` : ""}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                  )}
                </div>

                {/* Payment Card - required for FD requesters */}
                {isFDRequester && (
                  <div className="space-y-1.5">
                    <Label>
                      Payment Card <span className="text-red-500">*</span>
                    </Label>
                    {selectedCard ? (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 space-y-2">
                        <CreditCardDisplay
                          last4={selectedCard.last4}
                          cardHolder={selectedCard.cardHolder}
                          expiryMonth={selectedCard.expiryMonth ?? undefined}
                          expiryYear={selectedCard.expiryYear ?? undefined}
                          colorScheme={selectedCard.colorScheme}
                          currency={selectedCard.currency}
                          isActive={selectedCard.isActive}
                          remainingBalance={selectedCard.remainingBalance}
                          totalAvailable={selectedCard.totalAvailable}
                          totalSpent={selectedCard.totalSpent}
                          compact
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setShowCardPicker(true)}
                            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            Change card →
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowCardPicker(true)}
                        disabled={isPending}
                        className="w-full flex items-center justify-between rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors disabled:opacity-50"
                      >
                        <span>Select Card →</span>
                        <svg className="h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                            d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                        </svg>
                      </button>
                    )}
                  </div>
                )}

                {/* Row 3 - Amount + Frequency */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Amount" error={errors.amount?.message}>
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
                  <Field label="Payment Frequency" error={errors.billingCycle?.message}>
                    <Select {...register("billingCycle")}>
                      {BILLING_CYCLES.map((b) => <option key={b} value={b}>{b}</option>)}
                    </Select>
                  </Field>
                </div>

                {/* Duration - shown only for recurring billing cycles */}
                {watchedValues.billingCycle && watchedValues.billingCycle !== "One-time" && (
                  <Field label="Number of Cycles (Duration) *" error={errors.duration?.message}>
                    <Input
                      type="number"
                      min="2"
                      max="120"
                      placeholder={
                        watchedValues.billingCycle === "Monthly"   ? "e.g. 6 (for 6 monthly payments)" :
                        watchedValues.billingCycle === "Quarterly" ? "e.g. 4 (for 4 quarterly payments = 1 year)" :
                        watchedValues.billingCycle === "Annual"    ? "e.g. 3 (for 3 annual payments)" :
                        "e.g. 12"
                      }
                      autoComplete="off-duration"
                      {...register("duration")}
                      className="max-w-xs"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      {watchedValues.billingCycle === "Monthly"   ? "How many monthly payments in total?" :
                       watchedValues.billingCycle === "Quarterly" ? "How many quarterly payments in total?" :
                       watchedValues.billingCycle === "Annual"    ? "How many annual payments in total?" :
                       `How many ${watchedValues.billingCycle.toLowerCase()} payments in total?`}
                    </p>
                  </Field>
                )}

                {/* Justification */}
                <Field label="Business Justification" error={errors.businessJustification?.message}>
                  <Textarea
                    rows={4}
                    placeholder="Explain why this payment is required and how it benefits the organisation…"
                    autoComplete="off-businessJustification"
                    {...register("businessJustification")}
                  />
                </Field>

                {/* Budget Source */}
                <Field label="Budget Source" error={errors.budgetSourceId?.message}>
                  <Select {...register("budgetSourceId")}>
                    <option value="">- Select budget source -</option>
                    {budgetSources.map((bs) => (
                      <option key={bs.id} value={bs.id}>{bs.name}</option>
                    ))}
                    <option value="NOT_BUDGETED">Not Budgeted</option>
                  </Select>
                </Field>

                {/* Budget justification - shown only when "Not Budgeted" is selected */}
                {watchedValues.budgetSourceId === "NOT_BUDGETED" && (
                  <Field label="Budget Justification" error={errors.budgetJustification?.message}>
                    <Textarea
                      rows={3}
                      placeholder="Please justify why this expense is not in an existing budget…"
                      autoComplete="off-budgetJustification"
                      {...register("budgetJustification")}
                    />
                  </Field>
                )}

                {/* Needed By Date */}
                <Field label="Needed By Date" error={errors.neededByDate?.message}>
                  <Input
                    type="date"
                    min={getMinNeededByDateString()}
                    autoComplete="off-neededByDate"
                    {...register("neededByDate")}
                  />
                </Field>

                {/* Attachments */}
                <div className="space-y-2">
                  <Label>Quotations / Invoices <span className="text-red-500">*</span></Label>
                  {attachments.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
                      <Paperclip className="h-4 w-4 shrink-0" />
                      <span className="truncate flex-1">{f.name}</span>
                      <button
                        type="button"
                        onClick={() => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
                        disabled={isPending}
                        className="shrink-0 text-indigo-400 hover:text-red-500"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  {attachments.length < 10 && (
                    <button
                      type="button"
                      onClick={() => attachmentRef.current?.click()}
                      disabled={isPending}
                      className="flex items-center gap-2 w-full rounded-md border border-dashed border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-500 hover:border-indigo-400 hover:text-indigo-600 transition-colors disabled:opacity-50"
                    >
                      <span className="font-semibold">+</span>
                      <span>Add quotation or invoice</span>
                    </button>
                  )}
                  <input
                    ref={attachmentRef}
                    type="file"
                    multiple
                    accept=".pdf,.png,.jpg,.jpeg,.zip,application/zip,application/x-zip-compressed"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      if (files.length > 0) {
                        setAttachments(prev => [...prev, ...files].slice(0, 10));
                      }
                      if (attachmentRef.current) attachmentRef.current.value = "";
                    }}
                    disabled={isPending}
                  />
                  {attachments.length >= 10 && (
                    <p className="text-xs text-red-500">Maximum 10 attachments reached</p>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Expense Details Card - shown only for REIMBURSEMENT type */}
          {isReimbursement && (
            <Card>
              <CardHeader>
                <CardTitle>Expense Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {/* Row 1 - Department + Currency */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Department" error={errors.department?.message}>
                    {userDepartment ? (
                      <>
                        <input type="hidden" {...register("department")} />
                        <ReadOnlyValue value={humanDepartment(userDepartment)} />
                      </>
                    ) : (
                      <Select {...register("department")} defaultValue="">
                        <option value="">- Not assigned -</option>
                        {SELECTABLE_DEPARTMENTS.map((d) => (
                          <option key={d} value={d}>{humanDepartment(d)}</option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Currency" error={errors.currency?.message}>
                    <Select {...register("currency")}>
                      {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </Select>
                  </Field>
                </div>

                {/* Payment Method - FD reimbursement only */}
                {isFDRequester && (
                  <div className="space-y-1.5">
                    <Label>Payment Method <span className="text-red-500">*</span></Label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setReimbursementMethod("BANK_TRANSFER")}
                        className={[
                          "flex items-center gap-2 rounded-lg border-2 p-3 text-left transition-all",
                          reimbursementMethod === "BANK_TRANSFER"
                            ? "border-teal-500 bg-teal-50"
                            : "border-gray-200 bg-white hover:border-gray-300",
                        ].join(" ")}
                      >
                        <span className="text-lg">🏦</span>
                        <div>
                          <p className={`text-sm font-semibold ${reimbursementMethod === "BANK_TRANSFER" ? "text-teal-800" : "text-gray-700"}`}>
                            Bank Transfer
                          </p>
                          <p className={`text-xs ${reimbursementMethod === "BANK_TRANSFER" ? "text-teal-600" : "text-gray-400"}`}>
                            Transfer to employee account
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReimbursementMethod("CREDIT_CARD")}
                        className={[
                          "flex items-center gap-2 rounded-lg border-2 p-3 text-left transition-all",
                          reimbursementMethod === "CREDIT_CARD"
                            ? "border-indigo-500 bg-indigo-50"
                            : "border-gray-200 bg-white hover:border-gray-300",
                        ].join(" ")}
                      >
                        <span className="text-lg">💳</span>
                        <div>
                          <p className={`text-sm font-semibold ${reimbursementMethod === "CREDIT_CARD" ? "text-indigo-800" : "text-gray-700"}`}>
                            Credit Card
                          </p>
                          <p className={`text-xs ${reimbursementMethod === "CREDIT_CARD" ? "text-indigo-600" : "text-gray-400"}`}>
                            Charge to company card
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* Card picker - FD + Credit Card reimbursement */}
                {isFDRequester && reimbursementMethod === "CREDIT_CARD" && (
                  <div className="space-y-1.5">
                    <Label>
                      Payment Card <span className="text-red-500">*</span>
                    </Label>
                    {selectedCard ? (
                      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 space-y-2">
                        <CreditCardDisplay
                          last4={selectedCard.last4}
                          cardHolder={selectedCard.cardHolder}
                          expiryMonth={selectedCard.expiryMonth ?? undefined}
                          expiryYear={selectedCard.expiryYear ?? undefined}
                          colorScheme={selectedCard.colorScheme}
                          currency={selectedCard.currency}
                          isActive={selectedCard.isActive}
                          remainingBalance={selectedCard.remainingBalance}
                          totalAvailable={selectedCard.totalAvailable}
                          totalSpent={selectedCard.totalSpent}
                          compact
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setShowCardPicker(true)}
                            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                          >
                            Change card →
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowCardPicker(true)}
                        disabled={isPending}
                        className="w-full flex items-center justify-between rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors disabled:opacity-50"
                      >
                        <span>Select Card →</span>
                        <svg className="h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                            d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                        </svg>
                      </button>
                    )}
                  </div>
                )}

                {/* Line Manager (for routing) */}
                {!isLMRequester && !isFDRequester && !isExecRequester && !skipsLMRequester && (
                  <Field label="Line Manager" error={errors.lineManagerId?.message}>
                    {showPrefilledLM ? (
                      <>
                        <input type="hidden" {...register("lineManagerId")} />
                        <ReadOnlyValue value={userLineManager!.name ?? ""} />
                        <p className="text-xs text-gray-400 mt-1">Your line manager is set by your administrator</p>
                      </>
                    ) : (
                      <Select {...register("lineManagerId")}>
                        <option value="">Select line manager</option>
                        {lineManagers.map((lm) => (
                          <option key={lm.id} value={lm.id}>
                            {lm.name}{lm.department ? ` - ${humanDepartment(lm.department)}` : ""}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}

                {/* Finance Team assignment - required when FD submits a reimbursement */}
                {isFDRequester && (
                  <Field label="Assign to Finance Team Member" error={errors.financeTeamMemberId?.message}>
                    <Select {...register("financeTeamMemberId")}>
                      <option value="">Select team member</option>
                      {financeTeamMembers.map((m) => (
                        <option key={m.id} value={m.id}>{m.name ?? m.email}</option>
                      ))}
                    </Select>
                  </Field>
                )}

                {/* Executive approver - auto-determined for LM requesters */}
                {isLMRequester && (
                  <Field label="Executive Approver">
                    {deptSkipsExecReview ? (
                      <>
                        <p className="flex h-10 w-full items-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm text-indigo-700">
                          Goes straight to Finance Director
                        </p>
                        <p className="text-xs text-gray-400 mt-1">
                          This department&apos;s requests skip Executive Review
                        </p>
                      </>
                    ) : !watchedValues.department ? (
                      <p className="flex h-10 w-full items-center rounded-md border border-amber-200 bg-amber-50 px-3 text-sm text-amber-600">
                        Select a department to determine approver
                      </p>
                    ) : autoExec ? (
                      <ReadOnlyValue value={autoExec.name ?? autoExec.email} />
                    ) : (
                      <p className="flex h-10 w-full items-center rounded-md border border-red-200 bg-red-50 px-3 text-sm text-red-600">
                        {autoExecRole ? `No active ${humanRole(autoExecRole)} found - contact Admin` : "Not determined - contact Admin"}
                      </p>
                    )}
                  </Field>
                )}

                {/* Executive approver - auto-determined for employees flagged to skip Line Manager review */}
                {skipsLMRequester && (
                  <Field label="Executive Approver">
                    {deptSkipsExecReview ? (
                      <p className="flex h-10 w-full items-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm text-indigo-700">
                        Goes straight to Finance Director
                      </p>
                    ) : autoExec ? (
                      <ReadOnlyValue value={autoExec.name ?? autoExec.email} />
                    ) : (
                      <p className="flex h-10 w-full items-center rounded-md border border-red-200 bg-red-50 px-3 text-sm text-red-600">
                        {autoExecRole ? `No active ${humanRole(autoExecRole)} found - contact Admin` : "Not determined - contact Admin"}
                      </p>
                    )}
                    <p className="text-xs text-gray-400 mt-1">
                      {deptSkipsExecReview
                        ? "You report directly to an executive and this department skips Executive Review - this request skips both stages"
                        : "You report directly to an executive - this request skips Line Manager review"}
                    </p>
                  </Field>
                )}

                {/* Expense Description */}
                <Field label="Expense Description" error={errors.description?.message}>
                  <Textarea
                    rows={3}
                    placeholder=""
                    autoComplete="off-description"
                    {...register("description")}
                  />
                </Field>

                {/* Row 2 - Expense Date + Amount */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Expense Date" error={errors.expenseDate?.message}>
                    <Input
                      type="date"
                      max={new Date().toISOString().split("T")[0]}
                      autoComplete="off-expenseDate"
                      {...register("expenseDate")}
                    />
                    <p className="text-xs text-gray-400 mt-1">Date the expense was incurred</p>
                  </Field>
                  <Field label="Amount" error={errors.amount?.message}>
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

                {/* Expense Receipt Upload */}
                <div className="space-y-2">
                  <Label>Expense Receipts <span className="text-red-500">*</span></Label>
                  {expenseReceipts.map((f, i) => (
                    <div key={i} className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                      <Paperclip className="h-4 w-4 shrink-0" />
                      <span className="truncate flex-1">{f.name}</span>
                      <button
                        type="button"
                        onClick={() => setExpenseReceipts(prev => prev.filter((_, idx) => idx !== i))}
                        disabled={isPending}
                        className="shrink-0 text-amber-400 hover:text-red-500"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  {expenseReceipts.length < 10 && (
                    <button
                      type="button"
                      onClick={() => expenseReceiptRef.current?.click()}
                      disabled={isPending}
                      className="flex items-center gap-2 w-full rounded-md border border-dashed border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-500 hover:border-amber-400 hover:text-amber-600 transition-colors disabled:opacity-50"
                    >
                      <span className="font-semibold">+</span>
                      <span>Add expense receipt</span>
                    </button>
                  )}
                  <input
                    ref={expenseReceiptRef}
                    type="file"
                    multiple
                    accept=".pdf,.png,.jpg,.jpeg,.zip,application/zip,application/x-zip-compressed"
                    className="hidden"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      if (files.length > 0) {
                        setExpenseReceipts(prev => [...prev, ...files].slice(0, 10));
                      }
                      if (expenseReceiptRef.current) expenseReceiptRef.current.value = "";
                    }}
                    disabled={isPending}
                  />
                  {expenseReceipts.length >= 10 && (
                    <p className="text-xs text-red-500">Maximum 10 attachments reached</p>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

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
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push("/requests")}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {uploadProgress
                ? `Uploading ${uploadProgress.done}/${uploadProgress.total}…`
                : isPending ? "Submitting…" : "Submit Request"}
            </Button>
          </div>
        </div>

        {/* ── Right: sidebar ─────────────────────────────────────────────── */}
        <div className="space-y-4">
          {/* Approval route */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Approval Route
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <RouteStep label="Requester" sub={userName} state="done" />
              <Separator />
              {isFDRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped - you are Finance Director" state="skipped" />
                  <Separator />
                  <RouteStep label="Executive" sub="Skipped - you are Finance Director" state="skipped" />
                  <Separator />
                  <RouteStep label="Finance Director" sub="Skipped - you are Finance Director" state="skipped" />
                </>
              ) : isExecRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped - you are an executive" state="skipped" />
                  <Separator />
                  <RouteStep label="Executive" sub="Skipped - you are an executive" state="skipped" />
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              ) : isLMRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped - you are a Line Manager" state="skipped" />
                  <Separator />
                  {deptSkipsExecReview ? (
                    <RouteStep label="Executive" sub="Skipped - this department skips Executive Review" state="skipped" />
                  ) : (
                    <RouteStep
                      label="Executive"
                      sub={selectedExec ? (selectedExec.name ?? selectedExec.email) : "Not selected"}
                      state={selectedExec ? "active" : "pending"}
                    />
                  )}
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              ) : skipsLMRequester ? (
                <>
                  <RouteStep label="Line Manager" sub="Skipped - you report directly to an executive" state="skipped" />
                  <Separator />
                  {deptSkipsExecReview ? (
                    <RouteStep label="Executive" sub="Skipped - this department skips Executive Review" state="skipped" />
                  ) : (
                    <RouteStep
                      label="Executive"
                      sub={autoExec ? (autoExec.name ?? autoExec.email) : "Not determined"}
                      state={autoExec ? "active" : "pending"}
                    />
                  )}
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              ) : selectedLMIsFD ? (
                <>
                  <RouteStep
                    label="Line Manager"
                    sub="Skipped - Line Manager is Finance Director"
                    state="skipped"
                  />
                  <Separator />
                  <RouteStep label="Executive" sub="Selected by Line Manager" state="pending" />
                  <Separator />
                  <RouteStep
                    label="Finance Director"
                    sub={effectiveLMName ?? ""}
                    state="active"
                  />
                </>
              ) : (
                <>
                  <RouteStep
                    label="Line Manager"
                    sub={effectiveLMName ?? "Not selected"}
                    state={effectiveLMName ? "active" : "pending"}
                  />
                  <Separator />
                  {deptSkipsExecReview ? (
                    <RouteStep label="Executive" sub="Skipped - this department skips Executive Review" state="skipped" />
                  ) : (
                    <RouteStep label="Executive" sub="Selected by Line Manager" state="pending" />
                  )}
                  <Separator />
                  <RouteStep label="Finance Director" state="pending" />
                </>
              )}
              <Separator />
              <RouteStep
                label={isReimbursement ? "Finance Team (Reimbursement)" : "Finance Team"}
                sub={isFDRequester ? (selectedFT?.name ?? selectedFT?.email ?? "Not selected") : undefined}
                state={isFDRequester ? (selectedFT ? "active" : "pending") : "pending"}
              />
              <Separator />
              <RouteStep label="Completed" state="pending" />
            </CardContent>
          </Card>

          {/* Live request summary */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm uppercase tracking-wide text-gray-500 font-semibold">
                Request Summary
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isReimbursement ? (
                <dl className="space-y-2 text-sm">
                  {[
                    { label: "Description", value: watchedValues.description || "-" },
                    {
                      label: "Amount",
                      value: watchedValues.amount && watchedValues.currency
                        ? formatCurrency(Number(watchedValues.amount).toFixed(2), watchedValues.currency)
                        : "-",
                    },
                    {
                      label: "Expense Date",
                      value: watchedValues.expenseDate
                        ? new Date(watchedValues.expenseDate).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
                        : "-",
                    },
                    { label: "Receipts", value: expenseReceipts.length > 0 ? `${expenseReceipts.length} file${expenseReceipts.length !== 1 ? "s" : ""}` : "Not uploaded" },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex justify-between gap-2">
                      <dt className="text-gray-500 shrink-0">{label}</dt>
                      <dd className={["text-right font-medium truncate", value === "Not uploaded" ? "text-red-500" : "text-gray-900"].join(" ")}>{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <dl className="space-y-2 text-sm">
                  {[
                    { label: "Description", value: watchedValues.description || "-" },
                    { label: "Payee",       value: watchedValues.vendor || "-" },
                    {
                      label: "Amount",
                      value: watchedValues.amount && watchedValues.currency
                        ? formatCurrency(Number(watchedValues.amount).toFixed(2), watchedValues.currency)
                        : "-",
                    },
                    {
                      label: "Frequency",
                      value: (() => {
                        if (!watchedValues.billingCycle) return "-";
                        if (watchedValues.billingCycle === "One-time") return "One-time";
                        if (watchedValues.duration && parseInt(watchedValues.duration, 10) >= 2) {
                          return `${watchedValues.billingCycle} · Cycle 1 of ${watchedValues.duration}`;
                        }
                        return watchedValues.billingCycle;
                      })(),
                    },
                    {
                      label: "Needed by",
                      value: watchedValues.neededByDate
                        ? new Date(watchedValues.neededByDate).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
                        : "-",
                    },
                  ].map(({ label, value }) => (
                    <div key={label} className="flex justify-between gap-2">
                      <dt className="text-gray-500 shrink-0">{label}</dt>
                      <dd className="text-gray-900 text-right font-medium truncate">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {showCardPicker && (
        <CardPickerModal
          cards={activeCards}
          selectedId={selectedCardId}
          onSelect={setSelectedCardId}
          onClose={() => setShowCardPicker(false)}
        />
      )}
    </form>
  );
}
