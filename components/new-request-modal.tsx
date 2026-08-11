"use client";

import { useRouter } from "next/navigation";
import { CreditCard, Receipt, FileText } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

export function NewRequestModal({ open, onClose }: Props) {
  const router = useRouter();

  if (!open) return null;

  function navigate(type: string) {
    onClose();
    // `started` makes every push a genuinely different URL, even when re-selecting the same
    // type while already on this page - otherwise Next's router treats a push to an identical
    // URL as a no-op (it aborts the RSC fetch), the page never re-renders, and any client state
    // inside the form (e.g. the SPV exec-route modal's choice) wrongly survives into what the
    // user expects to be a fresh request.
    router.push(`/requests/new?type=${type}&started=${Date.now()}`);
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-base font-semibold text-gray-900">What type of request?</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
            aria-label="Close"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => navigate("payment")}
            className="flex items-center gap-3 w-full rounded-xl border-2 border-gray-200 bg-white hover:border-indigo-400 hover:bg-indigo-50 px-4 py-3.5 text-left transition-all"
          >
            <CreditCard className="h-5 w-5 text-indigo-600 shrink-0" />
            <span className="font-semibold text-sm text-gray-900">Credit Card Payment Request</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("reimbursement")}
            className="flex items-center gap-3 w-full rounded-xl border-2 border-gray-200 bg-white hover:border-amber-400 hover:bg-amber-50 px-4 py-3.5 text-left transition-all"
          >
            <Receipt className="h-5 w-5 text-amber-600 shrink-0" />
            <span className="font-semibold text-sm text-gray-900">Expense Reimbursement</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("supplier")}
            className="flex items-center gap-3 w-full rounded-xl border-2 border-gray-200 bg-white hover:border-teal-400 hover:bg-teal-50 px-4 py-3.5 text-left transition-all"
          >
            <FileText className="h-5 w-5 text-teal-600 shrink-0" />
            <span className="font-semibold text-sm text-gray-900">Supplier Payment Request</span>
          </button>
        </div>
      </div>
    </div>
  );
}
