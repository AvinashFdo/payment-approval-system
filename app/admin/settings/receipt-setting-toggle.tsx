"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setRequirePaymentReceipt } from "@/app/actions/settings";

export function ReceiptSettingToggle({ initialRequired }: { initialRequired: boolean }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [required, setRequired] = useState(initialRequired);
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    const next = !required;
    setError(null);
    startTransition(async () => {
      const result = await setRequirePaymentReceipt(next);
      if (result.ok) {
        setRequired(next);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">
            Require payment receipt/proof to complete a payment
          </p>
          <p className="mt-1 text-sm text-gray-500">
            When ON, Finance Team must upload a receipt or proof of payment before they can mark a
            Credit Card Payment Request, an Expense Reimbursement (including cycle 1 of a recurring
            payment) or a Supplier Payment Voucher as completed. When OFF, the upload is optional and
            Finance Team can complete a payment without one. A file that is uploaded is still stored.
          </p>
          <p className="mt-1 text-xs text-gray-400">
            This only affects the proof Finance Team uploads when completing a payment. Invoices,
            quotations and expense receipts uploaded by requesters are not affected.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={required}
          aria-label="Require payment receipt/proof to complete a payment"
          onClick={toggle}
          disabled={isPending}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:opacity-60 ${
            required ? "bg-indigo-600" : "bg-gray-300"
          }`}
        >
          <span
            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
              required ? "translate-x-5" : "translate-x-0.5"
            }`}
          />
        </button>
      </div>

      <p className="text-xs font-medium text-gray-600">
        Current setting: <span className={required ? "text-green-700" : "text-amber-700"}>{required ? "ON (receipt required)" : "OFF (receipt optional)"}</span>
      </p>

      {!required && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-sm font-medium text-amber-800">
            While this is OFF, completed payments may have no proof on file.
          </p>
          <p className="mt-0.5 text-xs text-amber-700">
            Payments completed without a receipt cannot be given one afterwards. Turn this back ON to
            restore the requirement.
          </p>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      {isPending && <p className="text-xs text-gray-400">Saving…</p>}
    </div>
  );
}
