"use client";

import { useState } from "react";
import { CURRENCIES } from "@/lib/constants/currencies";

export interface AdjustmentFormValues {
  date: string; // YYYY-MM-DD, a plain calendar date
  description: string;
  direction: "DEBIT" | "CREDIT";
  amount: string; // in `currency`
  currency: string; // from the shared currency list; the card's own currency by default
}

interface Props {
  title: string;
  currency: string; // the CARD's currency (the default, and what the ledger is kept in)
  month: number; // the statement month being viewed
  year: number;
  initial?: AdjustmentFormValues;
  onClose: () => void;
  onSave: (values: AdjustmentFormValues) => void;
}

const pad = (n: number) => String(n).padStart(2, "0");

// Client-side validation. The server repeats every one of these checks.
export function validateAdjustment(v: AdjustmentFormValues, month: number, year: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.date);
  if (!m) return "Enter a valid date.";
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "Enter a valid date.";
  if (mo !== month || y !== year) return "The date must fall inside the statement month being viewed.";
  if (!v.description.trim()) return "A description is required.";
  if (v.description.trim().length > 200) return "The description must be 200 characters or fewer.";
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(v.amount.trim()) || Number(v.amount) <= 0) {
    return "Enter a positive amount with at most 2 decimal places.";
  }
  return null;
}

export function AdjustmentModal({ title, currency, month, year, initial, onClose, onSave }: Props) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const min = `${year}-${pad(month)}-01`;
  const max = `${year}-${pad(month)}-${pad(lastDay)}`;

  // Default to today when it is inside the viewed month, otherwise the first day of that month.
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  const [values, setValues] = useState<AdjustmentFormValues>(
    initial ?? { date: todayStr >= min && todayStr <= max ? todayStr : min, description: "", direction: "DEBIT", amount: "", currency }
  );
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = validateAdjustment(values, month, year);
    if (problem) { setError(problem); return; }
    onSave({ ...values, description: values.description.trim(), amount: values.amount.trim() });
  }

  return (
    // Backdrop
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-sm mx-4 p-5">
        <h3 className="text-sm font-semibold text-gray-900 mb-1">{title}</h3>
        <p className="text-xs text-gray-500 mb-4">
          The change is added to your draft. Nothing is saved until you press Submit changes.
        </p>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Date</label>
            <input
              type="date"
              name="date"
              min={min}
              max={max}
              value={values.date}
              onChange={(e) => setValues({ ...values, date: e.target.value })}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Description</label>
            <input
              type="text"
              name="description"
              maxLength={200}
              value={values.description}
              onChange={(e) => setValues({ ...values, description: e.target.value })}
              placeholder="What is this adjustment for?"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Type</label>
            <div className="flex gap-4 text-sm text-gray-700">
              {(["DEBIT", "CREDIT"] as const).map((d) => (
                <label key={d} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="direction"
                    value={d}
                    checked={values.direction === d}
                    onChange={() => setValues({ ...values, direction: d })}
                    className="h-4 w-4 border-gray-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  {d === "DEBIT" ? "Debit" : "Credit"}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Amount</label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                name="amount"
                step="0.01"
                min="0.01"
                value={values.amount}
                onChange={(e) => setValues({ ...values, amount: e.target.value })}
                className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <select
                name="currency"
                value={values.currency}
                onChange={(e) => setValues({ ...values, currency: e.target.value })}
                className="rounded-md border border-gray-300 px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.value}</option>)}
              </select>
            </div>
            {values.currency !== currency && (
              <p className="mt-1 text-xs text-gray-500">Converted to {currency} at the live rate when submitted.</p>
            )}
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              {initial ? "Save to draft" : "Add to draft"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
