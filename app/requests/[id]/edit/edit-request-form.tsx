"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { updateRequest } from "@/app/actions/requests";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Paperclip, X } from "lucide-react";
import { getMinNeededByDate } from "@/lib/format";

const CURRENCIES = [
  { value: "USD", label: "USD - US Dollar" },
  { value: "AED", label: "AED - UAE Dirham" },
  { value: "LKR", label: "LKR - Sri Lankan Rupee" },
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
      } else if (new Date(data.neededByDate) < getMinNeededByDate()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Needed by date must be at least 3 business days from today", path: ["neededByDate"] });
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
  currentAttachment?: { url: string; name: string };
  currentReceiptUrl?: string;
  assignedExecName?: string | null;
}

export function EditRequestForm({ requestId, isResubmit, isReimbursement, budgetSources, defaultValues, currentAttachment, currentReceiptUrl, assignedExecName }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const schema = makeSchema(isReimbursement);

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const watchedBudgetSourceId = watch("budgetSourceId");
  const watchedBillingCycle = watch("billingCycle");
  const isRecurring = !isReimbursement && watchedBillingCycle && watchedBillingCycle !== "One-time";

  const currentReceiptName = currentReceiptUrl
    ? (currentReceiptUrl.split("/").pop()?.split("?")[0] ?? "existing receipt")
    : undefined;

  function onSubmit(values: FormValues) {
    setServerError(null);
    const fd = new FormData();
    // Always include common fields
    fd.append("description", values.description);
    fd.append("amount", values.amount);
    fd.append("currency", values.currency);
    if (isReimbursement) {
      // Reimbursement-only fields
      if (values.expenseDate) fd.append("expenseDate", values.expenseDate);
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
    if (selectedFile) fd.append("file", selectedFile);
    startTransition(async () => {
      const result = await updateRequest(requestId, fd);
      if (result.ok) {
        router.push(`/requests/${requestId}`);
      } else {
        setServerError(result.error);
      }
    });
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)}>
      <Card>
        <CardContent className="pt-6 space-y-5">

          <Field label="Description / Purpose" error={errors.description?.message}>
            <Input
              placeholder={isReimbursement ? "e.g. Team lunch expense" : "e.g. Annual software license"}
              {...register("description")}
            />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount" error={errors.amount?.message}>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                {...register("amount")}
                onBlur={(e) => {
                  const v = parseFloat(e.target.value);
                  if (!isNaN(v)) setValue("amount", v.toFixed(2));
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
              <Input type="date" {...register("expenseDate")} className="max-w-[200px]" />
            </Field>
          ) : (
            /* ── Payment fields ── */
            <>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Payee / Vendor" error={errors.vendor?.message}>
                  <Input placeholder="e.g. Adobe Inc." {...register("vendor")} />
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
                  {...register("businessJustification")}
                />
              </Field>

              <Field label="Needed By Date" error={errors.neededByDate?.message}>
                <Input
                  type="date"
                  min={getMinNeededByDate().toISOString().split("T")[0]}
                  className="max-w-[200px]"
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

          {/* File replacement */}
          <div className="space-y-1.5">
            <Label>{isReimbursement ? "Replace Expense Receipt" : "Replace Quotation / Invoice"}</Label>
            {!selectedFile && (isReimbursement ? currentReceiptName : currentAttachment?.name) && (
              <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="truncate">{isReimbursement ? currentReceiptName : currentAttachment?.name}</span>
              </div>
            )}
            {selectedFile ? (
              <div className="flex items-center gap-2 rounded-md border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
                <Paperclip className="h-4 w-4 shrink-0" />
                <span className="truncate flex-1">{selectedFile.name}</span>
                <button
                  type="button"
                  onClick={() => { setSelectedFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                  className="shrink-0 text-indigo-400 hover:text-indigo-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="text-xs"
              >
                {isReimbursement ? (currentReceiptName ? "Replace file" : "Upload receipt") : (currentAttachment?.name ? "Replace file" : "Upload file")}
              </Button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
          </div>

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
              {isPending
                ? (isResubmit ? "Resubmitting…" : "Saving…")
                : (isResubmit ? "Save & Resubmit" : "Save Changes")}
            </Button>
          </div>

        </CardContent>
      </Card>
    </form>
  );
}
