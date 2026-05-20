"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { CreditCardDisplay } from "@/components/credit-card-display";

interface BalanceEntry {
  id: string;
  type: "OPENING_BALANCE" | "LIMIT_INCREASE" | "BANK_REPAYMENT" | "PAYMENT";
  amount: number;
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
  debit: number | null;
  credit: number | null;
  running: number;
  meta?: string | null;
  type: string;
}

interface CardStatementProps {
  card: {
    id: string;
    last4: string;
    cardHolder: string;
    expiryMonth: number;
    expiryYear: number;
    colorScheme: string;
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
      rows.push({ label: "Opening Balance", date: new Date(e.createdAt), debit: null, credit: e.amount, running, meta: e.note, type: "OPENING_BALANCE" });
    } else if (e.type === "LIMIT_INCREASE") {
      running += e.amount;
      rows.push({ label: "Limit Increase", date: new Date(e.createdAt), debit: null, credit: e.amount, running, meta: e.note, type: "LIMIT_INCREASE" });
    } else if (e.type === "BANK_REPAYMENT") {
      running += e.amount;
      rows.push({ label: "Bank Repayment", date: new Date(e.createdAt), debit: null, credit: e.amount, running, meta: e.note, type: "BANK_REPAYMENT" });
    } else if (e.type === "PAYMENT") {
      running -= e.amount;
      const label = e.requestNumber
        ? `${e.requestNumber} — ${e.description ?? ""}`
        : (e.description ?? "Payment");
      rows.push({ label, date: new Date(e.createdAt), debit: e.amount, credit: null, running, meta: e.vendor, type: "PAYMENT" });
    }
  }

  return rows;
}

function fmt(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d: Date | null) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric" }).format(d);
}

function rowBg(type: string) {
  if (type === "OPENING_BALANCE") return "bg-indigo-50/40";
  if (type === "LIMIT_INCREASE") return "bg-green-50/40";
  if (type === "BANK_REPAYMENT") return "bg-teal-50/40";
  return "bg-white hover:bg-gray-50";
}

export function CardStatement({
  card, entries, month, year,
  openingBalance, limitIncreases, totalLimit, bankRepayments, totalSpent, remainingBalance,
}: CardStatementProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [exporting, setExporting] = useState<"csv" | "pdf" | null>(null);

  const rows = buildRows(entries);
  const monthName = MONTH_NAMES[month - 1];

  // Month/Year selector — go back 12 months
  const options: { label: string; month: number; year: number }[] = [];
  const now = new Date();
  for (let i = 0; i < 13; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    options.push({ label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, month: d.getMonth() + 1, year: d.getFullYear() });
  }

  function handleMonthChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const [m, y] = e.target.value.split("-").map(Number);
    router.push(`${pathname}?month=${m}&year=${y}`);
  }

  // ── CSV Export ────────────────────────────────────────────────────────────

  function exportCSV() {
    setExporting("csv");
    const headers = ["Date", "Description", "Vendor", "Credit (USD)", "Debit (USD)", "Balance (USD)"];
    const csvRows = rows.map((r) => [
      fmtDate(r.date),
      r.label,
      r.meta ?? "",
      r.credit != null ? fmt(r.credit) : "",
      r.debit != null ? fmt(r.debit) : "",
      fmt(r.running),
    ]);
    csvRows.push(["", "CLOSING BALANCE", "", "", "", fmt(remainingBalance)]);

    const csv = [headers, ...csvRows]
      .map((row) => row.map((v) => `"${v.replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `card-${card.last4}-${monthName}-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExporting(null);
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
    doc.text(`Card Statement — **** ${card.last4}`, 14, 20);
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(`${monthName} ${year}  |  Cardholder: ${card.cardHolder}`, 14, 28);

    // Summary box
    doc.setFontSize(10);
    doc.setTextColor(60);
    const summaryY = 36;
    doc.text(`Total Limit: $${fmt(totalLimit)}`, 14, summaryY);
    doc.text(`Spent: $${fmt(totalSpent)}`, 80, summaryY);
    doc.text(`Remaining: $${fmt(remainingBalance)}`, 146, summaryY);

    // Table
    autoTable(doc, {
      startY: summaryY + 8,
      head: [["Date", "Description", "Vendor", "Credit", "Debit", "Balance"]],
      body: [
        ...rows.map((r) => [
          fmtDate(r.date),
          r.label,
          r.meta ?? "",
          r.credit != null ? `$${fmt(r.credit)}` : "",
          r.debit != null ? `$${fmt(r.debit)}` : "",
          `$${fmt(r.running)}`,
        ]),
        ["", "CLOSING BALANCE", "", "", "", `$${fmt(remainingBalance)}`],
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

    doc.save(`card-${card.last4}-${monthName}-${year}.pdf`);
    setExporting(null);
  }

  return (
    <div className="space-y-6">
      {/* Virtual card + KPI summary */}
      <div className="flex flex-wrap gap-6 items-start">
        <CreditCardDisplay
          last4={card.last4}
          cardHolder={card.cardHolder}
          expiryMonth={card.expiryMonth}
          expiryYear={card.expiryYear}
          colorScheme={card.colorScheme}
          isActive={card.isActive}
          remainingBalance={remainingBalance}
          totalAvailable={totalLimit}
          totalSpent={totalSpent}
        />
        {/* KPI cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1 min-w-0">
          {[
            { label: "Total Limit", value: `$${fmt(totalLimit)}`, color: "text-indigo-700 bg-indigo-50" },
            { label: "Total Spent", value: `$${fmt(totalSpent)}`, color: "text-red-700 bg-red-50" },
            { label: "Bank Repayments", value: `$${fmt(bankRepayments)}`, color: "text-teal-700 bg-teal-50" },
            {
              label: "Remaining Balance",
              value: `$${fmt(remainingBalance)}`,
              color: remainingBalance < 0 ? "text-red-700 bg-red-50" : "text-green-700 bg-green-50",
            },
          ].map(({ label, value, color }) => (
            <div key={label} className={`rounded-xl px-4 py-3 ${color}`}>
              <p className="text-xs font-medium opacity-70 uppercase tracking-wide">{label}</p>
              <p className="text-xl font-bold mt-1">{value}</p>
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
            onClick={exportCSV}
            disabled={!!exporting}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
          >
            {exporting === "csv" ? "Exporting…" : "Export CSV"}
          </button>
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
      <div className="rounded-xl border border-gray-200 overflow-hidden">
        <table className="w-full text-sm">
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
                <td className="px-4 py-3 text-gray-500 hidden md:table-cell">{row.meta ?? "—"}</td>
                <td className="px-4 py-3 text-right font-medium text-green-700">
                  {row.credit != null ? `$${fmt(row.credit)}` : ""}
                </td>
                <td className="px-4 py-3 text-right font-medium text-red-600">
                  {row.debit != null ? `$${fmt(row.debit)}` : ""}
                </td>
                <td className="px-4 py-3 text-right font-medium text-gray-900">${fmt(row.running)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="bg-gray-50 border-t-2 border-gray-300 font-bold">
              <td colSpan={5} className="px-4 py-3 text-sm text-gray-700">Closing Balance</td>
              <td className={`px-4 py-3 text-right text-sm ${remainingBalance < 0 ? "text-red-600" : "text-gray-900"}`}>
                ${fmt(remainingBalance)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
