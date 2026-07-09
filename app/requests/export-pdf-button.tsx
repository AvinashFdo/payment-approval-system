"use client";

import { useState, useTransition } from "react";
import { exportRequestsPdf } from "@/app/actions/export-requests-pdf";
import { ExportMonthModal } from "@/components/export-month-modal";

interface Props {
  search: string;
  company: string;
  status: string;
  type?: string;
}

export function ExportPdfButton({ search, company, status, type }: Props) {
  const [isPending, startTransition] = useTransition();
  const [showModal, setShowModal] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleConfirm(month: string) {
    setShowModal(false);
    setError(null);
    startTransition(async () => {
      const result = await exportRequestsPdf({ search, company, status, type, month });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const today = new Date().toISOString().split("T")[0];
      const link = document.createElement("a");
      link.href = result.base64;
      link.download = `payment-requests-${today}.pdf`;
      link.click();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => setShowModal(true)}
        disabled={isPending}
        className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-medium text-indigo-700 shadow-sm hover:bg-indigo-50 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
      >
        {isPending ? (
          <>
            <svg className="h-4 w-4 animate-spin text-indigo-500" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Generating…
          </>
        ) : (
          <>
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Export PDF
          </>
        )}
      </button>
      {error && <p className="text-xs text-red-600">{error}</p>}

      {showModal && (
        <ExportMonthModal
          onConfirm={handleConfirm}
          onCancel={() => setShowModal(false)}
        />
      )}
    </div>
  );
}
