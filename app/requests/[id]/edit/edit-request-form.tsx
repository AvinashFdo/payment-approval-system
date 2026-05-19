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
  { value: "USD", label: "USD – US Dollar" },
  { value: "AED", label: "AED – UAE Dirham" },
  { value: "LKR", label: "LKR – Sri Lankan Rupee" },
  { value: "EUR", label: "EUR – Euro" },
  { value: "GBP", label: "GBP – British Pound" },
];
const BILLING_CYCLES = ["One-time", "Monthly", "Quarterly", "Annual"];

const schema = z.object({
  description:           z.string().min(1, "Required"),
  vendor:                z.string().min(1, "Required"),
  amount:                z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
  currency:              z.string().min(1, "Required"),
  billingCycle:          z.string().min(1, "Required"),
  businessJustification: z.string().min(10, "Minimum 10 characters"),
  neededByDate:          z.string().min(1, "Required"),
  budgetSourceId:        z.string().min(1, "Please select a budget source"),
  budgetJustification:   z.string().optional(),
}).superRefine((data, ctx) => {
  if (data.budgetSourceId === "NOT_BUDGETED" && !data.budgetJustification?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Please provide a justification for unbudgeted requests",
      path: ["budgetJustification"],
    });
  }
});

type FormValues = z.infer<typeof schema>;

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
  budgetSources: BudgetSourceOption[];
  defaultValues: FormValues;
}

export function EditRequestForm({ requestId, isResubmit, budgetSources, defaultValues }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);

  const { register, handleSubmit, watch, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const watchedBudgetSourceId = watch("budgetSourceId");

  function onSubmit(values: FormValues) {
    setServerError(null);
    const fd = new FormData();
    Object.entries(values).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, String(v));
    });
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

          <Field label="Payment Description / Purpose" error={errors.description?.message}>
            <Input placeholder="e.g. Annual software license" {...register("description")} />
          </Field>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Payee / Vendor" error={errors.vendor?.message}>
              <Input placeholder="e.g. Adobe Inc." {...register("vendor")} />
            </Field>
            <Field label="Currency" error={errors.currency?.message}>
              <Select {...register("currency")}>
                {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Field label="Amount" error={errors.amount?.message}>
              <Input type="number" step="0.01" min="0" placeholder="0.00" {...register("amount")} />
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

          {/* Budget Source */}
          <Field label="Budget Source" error={errors.budgetSourceId?.message}>
            <Select {...register("budgetSourceId")}>
              <option value="">— Select budget source —</option>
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
