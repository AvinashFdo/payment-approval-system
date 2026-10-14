"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { updateRequest } from "@/app/actions/requests";
import { uploadAllDirectly, checkTotalUploadSize } from "@/lib/direct-upload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Paperclip, X } from "lucide-react";
import { getMinNeededByDateString, sanitizeAmountInput } from "@/lib/format";

const CURRENCIES = [
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "LKR", label: "LKR - Sri Lankan Rupee" },
  { value: "KES", label: "KES - Kenyan Shilling" },
  { value: "EUR", label: "EUR - Euro" },
  { value: "GBP", label: "GBP - British Pound" },
];
const BILLING_CYCLES = ["One-time", "Monthly", "Quarterly", "Annual"];

// All fields optional at the schema level - superRefine enforces conditional requirements
const baseSchema = z.object({
  description:           z.string().min(1, "Required"),
  amount:                z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
  currency:              z.string().min(1, "Required"),
  // Payment-only
  vendor:                z.string().optional(),
  billingCycle:          z.string().optional(),
  duration:              z.string().optional(),
  businessJustification: z.string().optional(),
  neededByDate:          z.string().optional(),
  budgetSourceId:        z.string().optional(),
  budgetJustification:   z.string().optional(),
  // Reimbursement-only
  expenseDate:           z.string().optional(),
});

type FormValues = z.infer<typeof baseSchema>;

function makeSchema(isReimbursement: boolean) {
  return baseSchema.superRefine((data, ctx) => {
    if (!isReimbursement) {
      if (!data.vendor?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["vendor"] });
      }
      if (!data.billingCycle?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["billingCycle"] });
      }
      if (data.billingCycle && data.billingCycle !== "One-time") {
        const d = parseInt(data.duration ?? "", 10);
        if (isNaN(d) || d < 2) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Must be at least 2 cycles", path: ["duration"] });
        }
      }
      if (!data.businessJustification || data.businessJustification.trim().length < 10) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Minimum 10 characters", path: ["businessJustification"] });
      }
      if (!data.neededByDate?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["neededByDate"] });
      } else if (data.neededByDate < getMinNeededByDateString()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Needed by date must be at least 3 calendar days from today", path: ["neededByDate"] });
      }
      if (!data.budgetSourceId?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Please select a budget source", path: ["budgetSourceId"] });
      }
      if (data.budgetSourceId === "NOT_BUDGETED" && !data.budgetJustification?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Please provide a justification for unbudgeted requests",
          path: ["budgetJustification"],
        });
      }
    } else {
      if (!data.expenseDate?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["expenseDate"] });
      }
    }
  });
}

interface BudgetSourceOption { id: string; name: string }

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

interface Props {
  requestId: string;
  isResubmit: boolean;
  isReimbursement: boolean;
  budgetSources: BudgetSourceOption[];
  defaultValues: Partial<FormValues>;
  currentAttachments?: { id: string; url: string; name: string; size: number }[];
  currentReceiptUrl?: string;
  assignedExecName?: string | null;
  // Gates the direct-to-S3 upload flow (Stage 3) - server-derived from isS3Configured() in
  // the parent page component. False falls back to the exact old server-action-proxied
  // upload behavior, unchanged.
  useDirectUpload?: boolean;
}

export function EditRequestForm({ requestId, isResubmit, isReimbursement, budgetSources, defaultValues, currentAttachments, currentReceiptUrl, assignedExecName, useDirectUpload = false }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const [legacyReceiptRemoved, setLegacyReceiptRemoved] = useState(false);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const attachFileRef = useRef<HTMLInputElement>(null);
  // Unlike creation (Stage 2), a real requestId already exists here - it's used directly as
  // the upload session's context id (still combined with the authenticated user's own id
  // server-side, see app/actions/uploads.ts).
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);

  const schema = makeSchema(isReimbursement);

  const existingAttachments = (currentAttachments ?? []).filter(a => !removedAttachmentIds.includes(a.id));
  const totalAttachCount = existingAttachments.length + newFiles.length;
  // REIMBURSEMENT: count includes legacy receipt (if present and not removed) + attachment rows + new files
  const hasLegacyReceiptDisplay = !!currentReceiptUrl && !legacyReceiptRemoved;
  const totalReceiptCount = existingAttachments.length + (hasLegacyReceiptDisplay ? 1 : 0) + newFiles.length;

  const { register, handleSubmit, watch, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const amountField = register("amount");
  const watchedBudgetSourceId = watch("budgetSourceId");
  const watchedBillingCycle = watch("billingCycle");
  const isRecurring = !isReimbursement && watchedBillingCycle && watchedBillingCycle !== "One-time";

  function onSubmit(values: FormValues) {
    setServerError(null);
    if (!isReimbursement && totalAttachCount === 0) {
      setServerError("Please upload at least one quotation or invoice.");
      return;
    }
    if (isReimbursement && totalReceiptCount === 0) {
      setServerError("Please upload at least one expense receipt.");
      return;
    }
    // Total-per-submission cap (Stage 4): kept existing attachments' sizes + newly staged
    // files - not just the new batch in isolation.
    const totalSizeError = checkTotalUploadSize(newFiles, existingAttachments.map((a) => a.size));
    if (totalSizeError) {
      setServerError(totalSizeError);
      return;
    }
    startTransition(async () => {
      const fd = new FormData();
      // Always include common fields
      fd.append("description", values.description);
      fd.append("amount", values.amount);
      fd.append("currency", values.currency);
      if (isReimbursement) {
        // Reimbursement-only fields
        if (values.expenseDate) fd.append("expenseDate", values.expenseDate);
        // Signal legacy receipt removal to server
        if (legacyReceiptRemoved) fd.append("removeLegacyReceipt", "1");
      } else {
        // Payment-only fields
        if (values.vendor)                fd.append("vendor", values.vendor);
        if (values.billingCycle)          fd.append("billingCycle", values.billingCycle);
        if (values.duration)              fd.append("duration", values.duration);
        if (values.businessJustification) fd.append("businessJustification", values.businessJustification);
        if (values.neededByDate)          fd.append("neededByDate", values.neededByDate);
        if (values.budgetSourceId)        fd.append("budgetSourceId", values.budgetSourceId);
        if (values.budgetJustification)   fd.append("budgetJustification", values.budgetJustification);
      }
      // removedAttachmentId deletion is unrelated to how new files get uploaded - it
      // operates on already-persisted Attachment rows via their ids, unchanged either way.
      removedAttachmentIds.forEach(id => fd.append("removedAttachmentId", id));

      if (useDirectUpload) {
        const uploaded = await uploadAllDirectly(
          newFiles,
          requestId, // a real request already exists here - used directly as the context id
          (done, total) => setUploadProgress({ done, total }),
          (fileName, message) => setServerError(`"${fileName}" failed to upload: ${message}`)
        );
        setUploadProgress(null);
        if (!uploaded) return; // error already set, form/staged files untouched
        fd.append("fileKeys", JSON.stringify(uploaded));
      } else {
        newFiles.forEach(f => fd.append("file", f));
      }

      const result = await updateRequest(requestId, fd);
      if (result.ok) {
        router.push(`/requests/${requestId}`);
      } else {
        setServerError(result.error);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} autoComplete="off">
      <Card>
        <CardContent className="pt-6 space-y-5">

          <Field label="Description / Purpose" error={errors.description?.message}>
            {isReimbursement ? (
              <Textarea
                rows={3}
                placeholder="e.g. Team lunch expense"
                autoComplete="off-description"
                {...register("description")}
              />
            ) : (
              <Input
                placeholder="e.g. Annual software license"
                autoComplete="off-description"
                {...register("description")}
              />
            )}
          </Field>

          <div className="grid grid-cols-2 gap-4">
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
            <Field label="Currency" error={errors.currency?.message}>
              <Select {...register("currency")}>
                {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            </Field>
          </div>

          {isReimbursement ? (
            /* ── Reimbursement fields ── */
            <Field label="Expense Date" error={errors.expenseDate?.message}>
              <Input type="date" autoComplete="off-expenseDate" {...register("expenseDate")} className="max-w-[200px]" />
            </Field>
          ) : (
            /* ── Payment fields ── */
            <>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Payee / Vendor" error={errors.vendor?.message}>
                  <Input placeholder="e.g. Adobe Inc." autoComplete="off-vendor" {...register("vendor")} />
                </Field>
                <Field label="Payment Frequency" error={errors.billingCycle?.message}>
                  <Select {...register("billingCycle")}>
                    {BILLING_CYCLES.map((b) => <option key={b} value={b}>{b}</option>)}
                  </Select>
                </Field>
              </div>

              {isRecurring && (
                <Field label="Number of Cycles" error={errors.duration?.message}>
                  <Input
                    type="number"
                    min="2"
                    step="1"
                    placeholder="e.g. 12"
                    className="max-w-[160px]"
                    autoComplete="off-duration"
                    {...register("duration")}
                  />
                  <p className="text-xs text-gray-500 mt-1">
                    Total number of {watchedBillingCycle?.toLowerCase()} payments
                  </p>
                </Field>
              )}

              <Field label="Business Justification" error={errors.businessJustification?.message}>
                <Textarea
                  rows={4}
                  placeholder="Explain why this payment is required…"
                  autoComplete="off-businessJustification"
                  {...register("businessJustification")}
                />
              </Field>

              <Field label="Needed By Date" error={errors.neededByDate?.message}>
                <Input
                  type="date"
                  min={getMinNeededByDateString()}
                  className="max-w-[200px]"
                  autoComplete="off-neededByDate"
                  {...register("neededByDate")}
                />
              </Field>

              <Field label="Budget Source" error={errors.budgetSourceId?.message}>
                <Select {...register("budgetSourceId")}>
                  <option value="">- Select budget source -</option>
                  {budgetSources.map((bs) => (
                    <option key={bs.id} value={bs.id}>{bs.name}</option>
                  ))}
                  <option value="NOT_BUDGETED">Not Budgeted</option>
                </Select>
              </Field>

              {watchedBudgetSourceId === "NOT_BUDGETED" && (
                <Field label="Budget Justification" error={errors.budgetJustification?.message}>
                  <Textarea
                    rows={3}
                    placeholder="Please justify why this expense is not in an existing budget…"
                    autoComplete="off-budgetJustification"
                    {...register("budgetJustification")}
                  />
                </Field>
              )}
            </>
          )}

          {/* Executive Approver - read-only for LM requesters */}
          {assignedExecName && (
            <div className="space-y-1.5">
              <Label>Executive Approver</Label>
              <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
                {assignedExecName}
              </p>
              <p className="text-xs text-gray-400">
                Determined automatically by your department
              </p>
            </div>
          )}

          {/* File section */}
          {isReimbursement ? (
            /* REIMBURSEMENT: multi-file receipts (with legacy receipt support) */
            <div className="space-y-2">
              <Label>Expense Receipts <span className="text-red-500">*</span></Label>
              {/* Legacy receipt (stored in reimbursementReceipt, no Attachment row yet) */}
              {hasLegacyReceiptDisplay && currentReceiptUrl && (
                <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                  <Paperclip className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate flex-1">
                    {currentReceiptUrl.split("/").pop()?.split("?")[0] ?? "existing receipt"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setLegacyReceiptRemoved(true)}
                    className="shrink-0 text-gray-400 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}
              {/* Existing Attachment rows */}
              {existingAttachments.map((a) => (
                <div key={a.id} className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                  <Paperclip className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate flex-1">{a.name}</span>
                  <button
                    type="button"
                    onClick={() => setRemovedAttachmentIds(ids => [...ids, a.id])}
                    className="shrink-0 text-gray-400 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {/* New files staged for upload */}
              {newFiles.map((f, i) => (
                <div key={i} className="flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
                  <Paperclip className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setNewFiles(files => files.filter((_, idx) => idx !== i))}
                    className="shrink-0 text-amber-400 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {totalReceiptCount < 10 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => attachFileRef.current?.click()}
                  className="text-xs"
                >
                  + Add receipt
                </Button>
              )}
              <input
                ref={attachFileRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.zip,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) {
                    const room = 10 - (existingAttachments.length + (hasLegacyReceiptDisplay ? 1 : 0) + newFiles.length);
                    if (room > 0) setNewFiles(prev => [...prev, ...files.slice(0, room)]);
                  }
                  if (attachFileRef.current) attachFileRef.current.value = "";
                }}
              />
              {totalReceiptCount >= 10 && (
                <p className="text-xs text-red-500">Maximum 10 attachments reached</p>
              )}
            </div>
          ) : (
            /* PAYMENT: multi-file list */
            <div className="space-y-2">
              <Label>Quotations / Invoices <span className="text-red-500">*</span></Label>
              {existingAttachments.map((a) => (
                <div key={a.id} className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                  <Paperclip className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="truncate flex-1">{a.name}</span>
                  <button
                    type="button"
                    onClick={() => setRemovedAttachmentIds(ids => [...ids, a.id])}
                    className="shrink-0 text-gray-400 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {newFiles.map((f, i) => (
                <div key={i} className="flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
                  <Paperclip className="h-4 w-4 shrink-0" />
                  <span className="truncate flex-1">{f.name}</span>
                  <button
                    type="button"
                    onClick={() => setNewFiles(files => files.filter((_, idx) => idx !== i))}
                    className="shrink-0 text-indigo-400 hover:text-red-500"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
              {totalAttachCount < 10 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => attachFileRef.current?.click()}
                  className="text-xs"
                >
                  + Add file
                </Button>
              )}
              <input
                ref={attachFileRef}
                type="file"
                multiple
                accept=".pdf,.png,.jpg,.jpeg,.webp,.zip,application/zip,application/x-zip-compressed"
                className="hidden"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? []);
                  if (files.length > 0) {
                    const room = 10 - (existingAttachments.length + newFiles.length);
                    if (room > 0) setNewFiles(prev => [...prev, ...files.slice(0, room)]);
                  }
                  if (attachFileRef.current) attachFileRef.current.value = "";
                }}
              />
              {totalAttachCount >= 10 && (
                <p className="text-xs text-red-500">Maximum 10 attachments reached</p>
              )}
            </div>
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

          <div className="flex items-center gap-3 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push(`/requests/${requestId}`)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isPending}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {uploadProgress
                ? `Uploading ${uploadProgress.done}/${uploadProgress.total}…`
                : isPending
                ? (isResubmit ? "Resubmitting…" : "Saving…")
                : (isResubmit ? "Save & Resubmit" : "Save Changes")}
            </Button>
          </div>

        </CardContent>
      </Card>
    </form>
  );
}
