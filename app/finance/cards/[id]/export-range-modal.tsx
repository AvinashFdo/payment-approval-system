"use client";

import { useState } from "react";
import { colomboDay, lastDayOfMonth, validateRange } from "@/lib/card-range";

interface Props {
  month: number; // the statement month being viewed
  year: number;
  busy: boolean;
  serverError: string | null;
  onClose: () => void;
  onExport: (from: string, to: string) => void;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function ExportRangeModal({ month, year, busy, serverError, onClose, onExport }: Props) {
  // The cap and the validation use the same Asia/Colombo calendar day as the server.
  const today = colomboDay(new Date());
  const max = lastDayOfMonth(today);

  const first = `${year}-${pad(month)}-01`;
  const last = lastDayOfMonth(first);
  const [from, setFrom] = useState(first > max ? max : first);
  const [to, setTo] = useState(last > max ? max : last);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return; // Enter held down or a double click cannot start a second export
    const problem = validateRange(from, to, today);
    if (problem) { setError(problem); return; }
    setError(null);
    onExport(from, to);
  }

  const shown = error ?? serverError;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label="Export statement PDF"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
      onKeyDown={(e) => { if (e.key === "Escape" && !busy) onClose(); }}
    >
      <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-sm mx-4 p-5">
        <h3 className="text-sm font-semibold text-gray-900 mb-1">Export statement PDF</h3>
        <p className="text-xs text-gray-500 mb-4">
          Choose the exact days to include. The period can span several months, up to 366 days.
        </p>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1" htmlFor="range-from">From</label>
              <input
                id="range-from"
                type="date"
                name="from"
                autoFocus
                max={max}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1" htmlFor="range-to">To</label>
              <input
                id="range-to"
                type="date"
                name="to"
                max={max}
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {shown && <p className="text-xs text-red-600" role="alert">{shown}</p>}

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="rounded-md border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {busy ? "Generating…" : "Export PDF"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
