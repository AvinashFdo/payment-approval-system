"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelRecurringPayment } from "@/app/actions/requests";

interface Props {
  requestId: string;
  remainingCycles: number;
  currency: string;
  amountPerCycle: number;
}

export function CancelRecurringButton({
  requestId,
  remainingCycles,
  currency,
  amountPerCycle,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [showModal, setShowModal] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const totalRemaining = remainingCycles * amountPerCycle;
  const formattedTotal = `${currency} ${totalRemaining.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  function handleConfirm() {
    if (!reason.trim()) {
      setError("Please provide a reason for cancellation.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await cancelRecurringPayment(requestId, reason);
      if (result.ok) {
        setShowModal(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <>
      <button
        onClick={() => { setShowModal(true); setError(null); setReason(""); }}
        className="mt-4 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 transition-colors"
      >
        Cancel Future Cycles
      </button>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => !isPending && setShowModal(false)}
          />

          {/* Modal */}
          <div className="relative w-full max-w-md rounded-xl bg-white shadow-xl">
            <div className="px-6 pt-6 pb-4">
              {/* Title */}
              <div className="flex items-center gap-3 mb-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100">
                  <svg className="h-5 w-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-gray-900">Cancel Recurring Payment</h2>
                  <p className="text-sm text-gray-500">This action cannot be undone</p>
                </div>
              </div>

              {/* Warning */}
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 mb-4">
                <p className="text-sm text-red-800">
                  This will cancel{" "}
                  <span className="font-semibold">{remainingCycles} remaining auto-scheduled payment{remainingCycles !== 1 ? "s" : ""}</span>{" "}
                  totalling{" "}
                  <span className="font-semibold">{formattedTotal}</span>.
                  The Finance Team will be notified.
                </p>
              </div>

              {/* Reason */}
              <div className="mb-4">
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  Reason for cancellation <span className="text-red-500">*</span>
                </label>
                <textarea
                  value={reason}
                  onChange={(e) => { setReason(e.target.value); setError(null); }}
                  rows={3}
                  placeholder="Provide a reason for cancelling the remaining cycles..."
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-red-400 focus:outline-none focus:ring-1 focus:ring-red-400 resize-none"
                  disabled={isPending}
                />
                {error && (
                  <p className="mt-1.5 text-xs text-red-600">{error}</p>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex justify-end gap-3 border-t border-gray-200 px-6 py-4">
              <button
                onClick={() => setShowModal(false)}
                disabled={isPending}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Keep Payments
              </button>
              <button
                onClick={handleConfirm}
                disabled={isPending || !reason.trim()}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isPending ? "Cancelling…" : "Cancel Payment"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
