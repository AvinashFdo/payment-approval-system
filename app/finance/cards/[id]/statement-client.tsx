"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { adjustPaymentEntry } from "@/app/actions/cards";
import { kpiFontClass, humanCardBalanceEntryType } from "@/lib/format";

interface BalanceEntry {
  id: string;
  type: "OPENING_BALANCE" | "LIMIT_INCREASE" | "BANK_REPAYMENT" | "PAYMENT";
  amount: number;
  originalAmount: number | null;
  originalCurrency: string | null;
  exchangeRate: number | null;
  adjustedAmount: number | null;
  adjustedBy: string | null;
  adjustedAt: Date | null;
  note: string | null;
  createdAt: Date;
  // enriched from PaymentRequest (for PAYMENT rows)
  requestNumber?: string | null;
  description?: string | null;
  vendor?: string | null;
}

interface StatementRow {
  label: string;
  date: Date | null;
  debit: number | null;      // effective amount (adjusted if set, else original)
  rawDebit: number | null;   // original pre-adjustment amount (only set when adjusted)
  credit: number | null;
  running: number;
  meta?: string | null;
  type: string;
  entryId?: string;
  // Cross-currency reference (PAYMENT rows only)
  originalAmount?: number | null;
  originalCurrency?: string | null;
  exchangeRate?: number | null; // null when adjusted (replaced by true value)
  // Adjustment audit
  adjustedAmount?: number | null;
  adjustedBy?: string | null;
  adjustedAt?: Date | null;
}

interface CardStatementProps {
  card: {
    id: string;
    last4: string;
    cardHolder: string;
    expiryMonth?: number;
    expiryYear?: number;
    colorScheme: string;
    currency: string;
    bankName?: string;
    isActive: boolean;
  };
  entries: BalanceEntry[];
  month: number;
  year: number;
  openingBalance: number;
  limitIncreases: number;
  totalLimit: number;
  bankRepayments: number;
  totalSpent: number;
  remainingBalance: number;
  userRole: string;
}

const MONTH_NAMES = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

function buildRows(entries: BalanceEntry[]): StatementRow[] {
  const rows: StatementRow[] = [];
  let running = 0;

  const sorted = [...entries].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  for (const e of sorted) {
    if (e.type === "OPENING_BALANCE") {
      running += e.amount;
      const isCarryForward = e.note?.startsWith("Carried forward from");
      const label = isCarryForward
        ? `Opening Balance (${e.note})`
        : "Opening Balance";
      rows.push({ label, date: new Date(e.createdAt), debit: null, rawDebit: null, credit: e.amount, running, meta: isCarryForward ? null : e.note, type: "OPENING_BALANCE" });
    } else if (e.type === "LIMIT_INCREASE") {
      running += e.amount;
      rows.push({ label: "Limit Increase", date: new Date(e.createdAt), debit: null, rawDebit: null, credit: e.amount, running, meta: e.note, type: "LIMIT_INCREASE" });
    } else if (e.type === "BANK_REPAYMENT") {
      running += e.amount;
      rows.push({ label: humanCardBalanceEntryType("BANK_REPAYMENT"), date: new Date(e.createdAt), debit: null, rawDebit: null, credit: e.amount, running, meta: e.note, type: "BANK_REPAYMENT" });
    } else if (e.type === "PAYMENT") {
      // Use adjusted (true) amount if available, otherwise use the converted amount
      const effectiveAmount = e.adjustedAmount ?? e.amount;
      running -= effectiveAmount;

      const label = e.requestNumber
        ? `${e.requestNumber} - ${e.description ?? ""}`
        : (e.description ?? "Payment");

      rows.push({
        label,
        date: new Date(e.createdAt),
        debit: effectiveAmount,
        rawDebit: e.adjustedAmount != null ? e.amount : null, // original before adjustment
        credit: null,
        running,
        meta: e.vendor,
        type: "PAYMENT",
        entryId: e.id,
        originalAmount: e.originalAmount,
        originalCurrency: e.originalCurrency,
        // Hide exchange rate when adjusted (it's been replaced by the true value)
        exchangeRate: e.adjustedAmount != null ? null : e.exchangeRate,
        adjustedAmount: e.adjustedAmount,
        adjustedBy: e.adjustedBy,
        adjustedAt: e.adjustedAt ? new Date(e.adjustedAt) : null,
      });
    }
  }

  return rows;
}

function fmt(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d: Date | null) {
  if (!d) return "-";
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" }).format(new Date(d));
}

function rowBg(type: string) {
  if (type === "OPENING_BALANCE") return "bg-indigo-50/40";
  if (type === "LIMIT_INCREASE") return "bg-green-50/40";
  if (type === "BANK_REPAYMENT") return "bg-teal-50/40";
  return "bg-white hover:bg-gray-50";
}

// ── Pencil icon ───────────────────────────────────────────────────────────────

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
    </svg>
  );
}

// ── Adjust modal ──────────────────────────────────────────────────────────────

interface AdjustModalProps {
  entryId: string;
  currentAmount: number;
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}

function AdjustModal({ entryId, currentAmount, currency, onClose, onSaved }: AdjustModalProps) {
  const [amount, setAmount] = useState(currentAmount.toFixed(2));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const result = await adjustPaymentEntry(entryId, amount);
    setSaving(false);
    if (result.ok) {
      onSaved();
    } else {
      setError(result.error);
    }
  }

  return (
    // Backdrop
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-sm mx-4 p-5">
        <h3 className="text-sm font-semibold text-gray-900 mb-1">Set True Value</h3>
        <p className="text-xs text-gray-500 mb-4">
          Enter the exact amount shown on your bank statement to replace the estimated
          exchange-rate conversion.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              True value from bank statement
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                autoFocus
              />
              <span className="text-sm font-medium text-gray-500 shrink-0">{currency}</span>
            </div>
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
              disabled={saving}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save True Value"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function CardStatement({
  card, entries, month, year,
  totalLimit, bankRepayments, totalSpent, remainingBalance,
  userRole,
}: CardStatementProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [exporting, setExporting] = useState<"pdf" | null>(null);
  const [editingEntry, setEditingEntry] = useState<{ id: string; amount: number } | null>(null);

  const rows = buildRows(entries);
  const monthName = MONTH_NAMES[month - 1];
  const canEdit = userRole === "FINANCE_DIRECTOR" || userRole === "FINANCE_TEAM";

  // Month/Year selector - from January 2026 up to the current month
  const options: { label: string; month: number; year: number }[] = [];
  const now = new Date();
  let selY = now.getFullYear();
  let selM = now.getMonth() + 1;
  const START_YEAR = 2026;
  const START_MONTH = 1;
  while (selY > START_YEAR || (selY === START_YEAR && selM >= START_MONTH)) {
    options.push({ label: `${MONTH_NAMES[selM - 1]} ${selY}`, month: selM, year: selY });
    selM--;
    if (selM === 0) { selM = 12; selY--; }
  }

  function handleMonthChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const [m, y] = e.target.value.split("-").map(Number);
    router.push(`${pathname}?month=${m}&year=${y}`);
  }

  // ── PDF Export ────────────────────────────────────────────────────────────

  async function exportPDF() {
    setExporting("pdf");
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

    // Title
    doc.setFontSize(16);
    doc.setTextColor(40, 40, 40);
    doc.text(`Card Statement - **** ${card.last4}`, 14, 20);
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(`${monthName} ${year}  |  Cardholder: ${card.cardHolder}`, 14, 28);

    // Summary box
    doc.setFontSize(10);
    doc.setTextColor(60);
    const summaryY = 36;
    doc.text(`Total Limit: ${card.currency} ${fmt(totalLimit)}`, 14, summaryY);
    doc.text(`Spent: ${card.currency} ${fmt(totalSpent)}`, 80, summaryY);
    doc.text(`Remaining: ${card.currency} ${fmt(remainingBalance)}`, 146, summaryY);

    // Collect adjustment footnotes as we build the table
    const adjustmentFootnotes: string[] = [];

    autoTable(doc, {
      startY: summaryY + 8,
      head: [["Date", "Description", "Vendor", "Credit", "Debit", "Balance"]],
      body: [
        ...rows.map((r) => {
          let debitCell = "";
          if (r.debit != null) {
            const isAdjusted = r.adjustedAmount != null && r.rawDebit != null;
            debitCell = `${card.currency} ${fmt(r.debit)}`;
            if (isAdjusted) {
              debitCell += "*";
              adjustmentFootnotes.push(
                `* ${r.label}: Adjusted from ${card.currency} ${fmt(r.rawDebit!)} - verified against bank statement by ${r.adjustedBy ?? "unknown"}`
              );
            }
            // Original currency reference without rate (if adjusted)
            if (r.originalCurrency && r.originalAmount != null) {
              debitCell += `\n(${r.originalCurrency} ${fmt(r.originalAmount)}${r.exchangeRate != null ? ` @ ${r.exchangeRate.toFixed(6)}` : ""})`;
            }
          }
          return [
            fmtDate(r.date),
            r.label,
            r.meta ?? "",
            r.credit != null ? `${card.currency} ${fmt(r.credit)}` : "",
            debitCell,
            `${card.currency} ${fmt(r.running)}`,
          ];
        }),
        ["", "CLOSING BALANCE", "", "", "", `${card.currency} ${fmt(remainingBalance)}`],
      ],
      styles: { fontSize: 9 },
      headStyles: { fillColor: [79, 70, 229] },
      columnStyles: {
        3: { halign: "right" },
        4: { halign: "right" },
        5: { halign: "right" },
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index === 3 && data.cell.raw && String(data.cell.raw).startsWith("$")) {
          data.cell.styles.textColor = [22, 163, 74];
        }
        if (data.section === "body" && data.column.index === 4 && data.cell.raw && String(data.cell.raw).startsWith("$")) {
          data.cell.styles.textColor = [220, 38, 38];
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? summaryY + 8;
    let currentY = finalY + 8;

    // Adjustment footnotes
    if (adjustmentFootnotes.length > 0) {
      doc.setFontSize(7.5);
      doc.setTextColor(80);
      doc.setFont("helvetica", "normal");
      for (const footnote of adjustmentFootnotes) {
        const lines = doc.splitTextToSize(footnote, 180);
        doc.text(lines, 14, currentY);
        currentY += lines.length * 4 + 1;
      }
      currentY += 3;
    }

    // Exchange rate disclaimer
    doc.setFontSize(7);
    doc.setTextColor(150);
    doc.setFont("helvetica", "italic");
    doc.text(
      "Exchange rates are indicative and sourced from exchangerate-api.com. Refer to your bank statement for exact rates.",
      14,
      currentY
    );

    doc.save(`card-${card.last4}-${monthName}-${year}.pdf`);
    setExporting(null);
  }

  return (
    <div className="space-y-6">
      {/* Adjust modal */}
      {editingEntry && (
        <AdjustModal
          entryId={editingEntry.id}
          currentAmount={editingEntry.amount}
          currency={card.currency}
          onClose={() => setEditingEntry(null)}
          onSaved={() => {
            setEditingEntry(null);
            router.refresh();
          }}
        />
      )}

      {/* Virtual card + KPI summary */}
      <div className="flex flex-wrap gap-6 items-start">
        <CreditCardDisplay
          last4={card.last4}
          cardHolder={card.cardHolder}
          expiryMonth={card.expiryMonth}
          expiryYear={card.expiryYear}
          colorScheme={card.colorScheme}
          isActive={card.isActive}
          currency={card.currency}
          bankName={card.bankName}
        />
        {/* KPI cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1 min-w-0">
          {[
            { label: "Total Limit", value: `${card.currency} ${fmt(totalLimit)}`, color: "text-indigo-700 bg-indigo-50" },
            { label: "Total Spent", value: `${card.currency} ${fmt(totalSpent)}`, color: "text-red-700 bg-red-50" },
            { label: "Top Ups", value: `${card.currency} ${fmt(bankRepayments)}`, color: "text-teal-700 bg-teal-50" },
            {
              label: "Remaining Balance",
              value: `${card.currency} ${fmt(remainingBalance)}`,
              color: remainingBalance < 0 ? "text-red-700 bg-red-50" : "text-green-700 bg-green-50",
            },
          ].map(({ label, value, color }) => (
            <div key={label} className={`rounded-xl px-4 py-3 ${color}`}>
              <p className="text-xs font-medium opacity-70 uppercase tracking-wide">{label}</p>
              <p className={`mt-1 ${kpiFontClass(value)}`}>{value}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Statement controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-sm font-medium text-gray-700">Statement for:</label>
          <select
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            value={`${month}-${year}`}
            onChange={handleMonthChange}
          >
            {options.map((o) => (
              <option key={`${o.month}-${o.year}`} value={`${o.month}-${o.year}`}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <button
            onClick={exportPDF}
            disabled={!!exporting}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {exporting === "pdf" ? "Generating…" : "Export PDF"}
          </button>
        </div>
      </div>

      {/* Statement table */}
      <div className="rounded-xl border border-gray-300 shadow-sm overflow-hidden">
        <table className="w-full text-sm" id="statement-table">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200">
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Date</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Description</th>
              <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide hidden md:table-cell">Vendor / Note</th>
              <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Credit</th>
              <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Debit</th>
              <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Balance</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="text-center py-10 text-sm text-gray-400">
                  No entries for {monthName} {year}.
                </td>
              </tr>
            )}
            {rows.map((row, i) => (
              <tr key={i} className={rowBg(row.type)}>
                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{fmtDate(row.date)}</td>
                <td className="px-4 py-3 font-medium text-gray-900">{row.label}</td>
                <td className="px-4 py-3 text-gray-500 hidden md:table-cell">{row.meta ?? "-"}</td>
                <td className="px-4 py-3 text-right font-medium text-green-700">
                  {row.credit != null ? `${card.currency} ${fmt(row.credit)}` : ""}
                </td>

                {/* Debit cell */}
                <td className="px-4 py-3 text-right font-medium text-red-600">
                  {row.debit != null && (
                    row.type === "PAYMENT" ? (
                      <div className="flex items-start justify-end gap-1.5">
                        <div className="text-right">
                          {/* Effective amount (adjusted or original) */}
                          <span>{card.currency} {fmt(row.debit)}</span>

                          {/* Strikethrough original + audit note when adjusted */}
                          {row.adjustedAmount != null && row.rawDebit != null && (
                            <>
                              <span className="block text-xs text-gray-400 line-through font-normal">
                                {card.currency} {fmt(row.rawDebit)}
                              </span>
                              <span className="block text-xs text-gray-400 font-normal">
                                Adjusted by {row.adjustedBy} · {fmtDate(row.adjustedAt ?? null)}
                              </span>
                            </>
                          )}

                          {/* Original currency reference - no rate shown when adjusted */}
                          {row.originalCurrency && row.originalAmount != null && (
                            <span className="block text-xs text-gray-400 font-normal">
                              ({row.originalCurrency} {fmt(row.originalAmount)}
                              {row.exchangeRate != null ? ` @ ${row.exchangeRate.toFixed(6)}` : ""})
                            </span>
                          )}
                        </div>

                        {/* Edit button - FD and Finance Team only */}
                        {canEdit && row.entryId && (
                          <button
                            onClick={() => setEditingEntry({ id: row.entryId!, amount: row.debit! })}
                            className="mt-0.5 shrink-0 text-gray-300 hover:text-indigo-600 transition-colors"
                            title="Set true value from bank statement"
                          >
                            <PencilIcon className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <span>{card.currency} {fmt(row.debit)}</span>
                    )
                  )}
                </td>

                <td className="px-4 py-3 text-right font-medium text-gray-900">
                  {card.currency} {fmt(row.running)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 border-t-2 border-gray-300 font-bold">
              <td colSpan={5} className="px-4 py-3 text-sm text-gray-700">Closing Balance</td>
              <td className={`px-4 py-3 text-right text-sm ${remainingBalance < 0 ? "text-red-600" : "text-gray-900"}`}>
                {card.currency} {fmt(remainingBalance)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Exchange rate disclaimer */}
      <p className="text-xs text-gray-400 italic">
        Exchange rates are indicative and sourced from exchangerate-api.com. Refer to your bank statement for exact rates.
      </p>
    </div>
  );
}
