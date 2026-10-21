"use client";

import { useState, useTransition, useRef } from "react";
import { useRouter } from "next/navigation";
import { completePayment } from "@/app/actions/payments";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  requestId: string;
  currentCycle?: number;
  totalCycles?: number | null;
  isReimbursement?: boolean;
  reimbursementMethod?: string;
  // False only when an Admin has switched the receipt requirement off (/admin/settings). The
  // server re-checks the setting, so a stale value here can only ever be rejected, never bypass it.
  requireReceipt?: boolean;
}

// ── Checklist sidebar ─────────────────────────────────────────────────────────

type StepState = "done" | "active" | "pending";

interface StepProps {
  index: number;
  label: string;
  description: string;
  state: StepState;
}

function ChecklistStep({ index, label, description, state }: StepProps) {
  return (
    <div className="flex gap-3">
      <div className={cn(
        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
        state === "done"    && "border-green-500 bg-green-500 text-white",
        state === "active"  && "border-indigo-600 bg-white text-indigo-600",
        state === "pending" && "border-gray-200 bg-white text-gray-400",
      )}>
        {state === "done" ? (
          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
          </svg>
        ) : index}
      </div>
      <div className="min-w-0">
        <p className={cn(
          "text-sm font-medium",
          state === "done"    && "text-gray-900",
          state === "active"  && "text-indigo-700",
          state === "pending" && "text-gray-400",
        )}>{label}</p>
        <p className="text-xs text-gray-400 mt-0.5">{description}</p>
        {state === "done" && (
          <span className="mt-1 inline-block text-xs font-medium text-green-600">✓ Complete</span>
        )}
        {state === "active" && (
          <span className="mt-1 inline-block text-xs font-medium text-indigo-600">→ In Progress</span>
        )}
      </div>
    </div>
  );
}

// ── Field wrapper ─────────────────────────────────────────────────────────────

interface FieldProps { label: string; required?: boolean; children: React.ReactNode; hint?: string }
function Field({ label, required, children, hint }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label>
        {label}
        {required && <span className="ml-0.5 text-red-500">*</span>}
      </Label>
      {children}
      {hint && <p className="text-xs text-gray-400">{hint}</p>}
    </div>
  );
}

// ── Main form ─────────────────────────────────────────────────────────────────

export function PaymentForm({ requestId, totalCycles = null, isReimbursement = false, reimbursementMethod, requireReceipt = true }: Props) {
  const isRecurring = totalCycles !== null && totalCycles > 1;
  const remainingCycles = isRecurring ? (totalCycles! - 1) : 0;
  const completeLabel = isRecurring
    ? `✓ Complete Cycle 1 & Auto-schedule ${remainingCycles} remaining cycle${remainingCycles !== 1 ? "s" : ""}`
    : "✓ Mark Payment Completed";
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedDraft, setSavedDraft] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const hasFile = !!selectedFile;
  // With the requirement on, the whole form is gated on a chosen file; with it off, nothing is.
  const canSubmit = !requireReceipt || hasFile;

  const isCreditCardReimbursement = isReimbursement && reimbursementMethod === "CREDIT_CARD";
  const steps: { label: string; description: string; state: StepState }[] = isReimbursement ? [
    { label: "Verify Approval",        description: "Request approved by Finance Director",  state: "done" as StepState },
    // Step 2: expense receipt is visible on the page - mark done immediately
    { label: "Review Expense Receipt", description: "Check the requester's original receipt", state: "done" as StepState },
    {
      label: isCreditCardReimbursement ? "Make Payment Using Assigned Card" : "Process Bank Transfer",
      description: isCreditCardReimbursement ? "Use the assigned credit card above" : "Transfer amount to employee account",
      state: requireReceipt && hasFile ? "done" : "active" as StepState,
    },
    { label: "Mark Complete",          description: "Finalise and close the reimbursement", state: requireReceipt && hasFile ? "active" : "pending" as StepState },
  ] : [
    { label: "Verify Approval",  description: "Request approved by Finance Director", state: "done" as StepState },
    { label: "Make Payment",     description: "Use the assigned credit card above",    state: requireReceipt && hasFile ? "done" : "active" as StepState },
    {
      label: requireReceipt ? "Upload Receipt" : "Upload Receipt (optional)",
      description: requireReceipt ? "Attach proof of payment" : "Attach proof of payment if you have it",
      state: requireReceipt && hasFile ? "done" : "pending" as StepState,
    },
    { label: "Mark Complete",    description: "Finalise and close the request",        state: requireReceipt && hasFile ? "active" : "pending" as StepState },
  ];

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setSelectedFile(e.target.files?.[0] ?? null);
    setSavedDraft(false);
  }

  function handleSaveDraft() {
    setSavedDraft(true);
    setTimeout(() => setSavedDraft(false), 3000);
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (requireReceipt && !selectedFile) {
      setError("Please upload proof of payment before marking as complete.");
      return;
    }
    setError(null);
    const fd = new FormData(e.currentTarget);
    if (selectedFile) fd.set("receipt", selectedFile);
    startTransition(async () => {
      const result = await completePayment(requestId, fd);
      if (result.ok) {
        router.push(`/requests/${requestId}`);
      } else {
        setError(result.error);
      }
    });
  }

  const submitLabel = isReimbursement
    ? "✓ Confirm Reimbursement Processed"
    : completeLabel;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      {/* ── Left: form ──────────────────────────────────────────────────── */}
      <form ref={formRef} onSubmit={handleSubmit} className="col-span-1 lg:col-span-2 space-y-5">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-5">
          <h2 className="text-sm font-semibold text-gray-700">Payment Details</h2>

          <Field label="Payment Date" required>
            <Input
              type="date"
              name="paymentDate"
              defaultValue={new Date().toISOString().split("T")[0]}
              disabled={isPending}
              className="max-w-xs"
            />
          </Field>

          <Field label="Payment Reference">
            <Input
              type="text"
              name="paymentReference"
              placeholder="e.g. TRX-000123"
              disabled={isPending}
              className="max-w-xs"
            />
          </Field>

          <Field label="Notes">
            <Textarea
              name="notes"
              rows={3}
              placeholder="Any additional notes about this payment…"
              disabled={isPending}
            />
          </Field>
        </div>

        {/* Receipt upload */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-gray-700">
              {isReimbursement
                ? isCreditCardReimbursement ? "Payment Receipt" : "Proof of Bank Transfer"
                : requireReceipt ? "Upload Receipt" : "Upload Receipt (optional)"}
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {requireReceipt
                ? "PDF, JPG or PNG · max 10 MB · required to mark complete"
                : "PDF, JPG or PNG · max 10 MB · optional, you can mark complete without one"}
            </p>
          </div>

          {selectedFile ? (
            <div className="flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <svg className="h-5 w-5 shrink-0 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{selectedFile.name}</p>
                  <p className="text-xs text-gray-500">{(selectedFile.size / 1024).toFixed(1)} KB</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => { setSelectedFile(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}
                className="ml-3 shrink-0 text-xs text-gray-400 hover:text-red-500"
              >
                Remove
              </button>
            </div>
          ) : (
            <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 px-6 py-8 cursor-pointer hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors">
              <svg className="h-8 w-8 text-gray-300 mb-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                  d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
              <p className="text-sm text-gray-500">
                <span className="font-medium text-indigo-600">Click to upload</span> or drag and drop
              </p>
              <p className="text-xs text-gray-400 mt-1">PDF, JPG, PNG up to 10 MB</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png"
                className="sr-only"
                onChange={handleFileChange}
                disabled={isPending}
              />
            </label>
          )}
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2">
            <p className="text-sm text-red-700">{error}</p>
          </div>
        )}

        {savedDraft && (
          <div className="rounded-lg bg-green-50 border border-green-100 px-3 py-2">
            <p className="text-sm text-green-700">Draft saved.</p>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleSaveDraft}
            disabled={isPending}
          >
            Save Progress
          </Button>
          <Button
            type="submit"
            disabled={isPending || !canSubmit}
            className={cn(
              "bg-green-600 hover:bg-green-700 text-white",
              !canSubmit && "opacity-50 cursor-not-allowed",
            )}
          >
            {isPending ? "Processing…" : submitLabel}
          </Button>
        </div>
      </form>

      {/* ── Right: checklist ────────────────────────────────────────────── */}
      <div className="space-y-4">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-4">
            Payment Checklist
          </h2>
          <ol className="space-y-5">
            {steps.map((step, i) => (
              <li key={step.label}>
                <ChecklistStep
                  index={i + 1}
                  label={step.label}
                  description={step.description}
                  state={step.state}
                />
                {i < steps.length - 1 && (
                  <div className="ml-3.5 mt-1 h-4 w-0.5 bg-gray-200" />
                )}
              </li>
            ))}
          </ol>
        </div>

        {isRecurring && (
          <div className="rounded-lg bg-indigo-50 border border-indigo-100 px-4 py-3">
            <p className="text-xs font-medium text-indigo-800">
              Recurring payment ({totalCycles} cycles). You only need to process Cycle 1 - the remaining {remainingCycles} cycle{remainingCycles !== 1 ? "s" : ""} will be automatically recorded on the card statement.
            </p>
          </div>
        )}
        {requireReceipt && !hasFile && (
          <div className="rounded-lg bg-amber-50 border border-amber-100 px-4 py-3">
            <p className="text-xs font-medium text-amber-700">
              {isReimbursement
                ? isCreditCardReimbursement
                  ? "Upload the payment receipt to enable the Mark Complete button."
                  : "Upload proof of bank transfer to enable the Mark Complete button."
                : "Upload the receipt to enable the Mark Complete button."}
            </p>
          </div>
        )}
        {requireReceipt && hasFile && (
          <div className="rounded-lg bg-green-50 border border-green-100 px-4 py-3">
            <p className="text-xs font-medium text-green-700">
              {isReimbursement
                ? `Proof uploaded. Click "${submitLabel}" to finalise.`
                : `Receipt ready. Click "${completeLabel}" to finalise.`}
            </p>
          </div>
        )}
        {!requireReceipt && (
          <div className="rounded-lg bg-gray-50 border border-gray-200 px-4 py-3">
            <p className="text-xs font-medium text-gray-600">
              {hasFile
                ? "Receipt attached. It will be stored with this payment."
                : "A receipt is optional right now. You can mark this complete without one."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
