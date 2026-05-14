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
  description: z.string().min(1, "Required"),
  vendor: z.string().min(1, "Required"),
  amount: z.string().min(1, "Required").refine(
    (v) => !isNaN(parseFloat(v)) && parseFloat(v) > 0,
    "Must be a positive number"
  ),
  currency: z.string().min(1, "Required"),
  billingCycle: z.string().min(1, "Required"),
  businessJustification: z.string().min(10, "Minimum 10 characters"),
  neededByDate: z.string().min(1, "Required"),
});
type FormValues = z.infer<typeof schema>;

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
  defaultValues: FormValues;
}

export function EditRequestForm({ requestId, defaultValues }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [serverError, setServerError] = useState<string | null>(null);

  const { register, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  function onSubmit(values: FormValues) {
    setServerError(null);
    const fd = new FormData();
    Object.entries(values).forEach(([k, v]) => fd.append(k, v));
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
              {isPending ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
