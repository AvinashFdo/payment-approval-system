"use client";

import { useState, useTransition } from "react";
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
      if (!data.businessJustification || data.businessJustification.trim().length < 10) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Minimum 10 characters", path: ["businessJustification"] });
      }
      if (!data.neededByDate?.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Required", path: ["neededByDate"] });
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
}

export function EditRequestForm({ requestId, isResubmit, isReimbursement, budgetSources, defaultValues }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);

  const schema = makeSchema(isReimbursement);

  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const watchedBudgetSourceId = watch("budgetSourceId");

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
      if (values.businessJustification) fd.append("businessJustification", values.businessJustification);
      if (values.neededByDate)          fd.append("neededByDate", values.neededByDate);
      if (values.budgetSourceId)        fd.append("budgetSourceId", values.budgetSourceId);
      if (values.budgetJustification)   fd.append("budgetJustification", values.budgetJustification);
    }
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

              <Field label="Business Justification" error={errors.businessJustification?.message}>
                <Textarea
                  rows={4}
                  placeholder="Explain why this payment is required…"
                  {...register("businessJustification")}
                />
              </Field>

              <Field label="Needed By Date" error={errors.neededByDate?.message}>
                <Input type="date" {...register("neededByDate")} className="max-w-[200px]" />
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
