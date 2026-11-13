"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { adjustPaymentEntry } from "@/app/actions/cards";
import { submitStatementChanges } from "@/app/actions/card-adjustments";
import { kpiFontClass, humanCardBalanceEntryType } from "@/lib/format";
import { computeLedger } from "@/lib/card-ledger";
import { AdjustmentModal, type AdjustmentFormValues } from "./adjustment-modal";
import { ACTION_BY, PendingReviewPanel, RecentDecisions, conversionNote, type DecisionView, type PendingChangeView } from "./review-panel";

interface ChangeAfter {
  entryDate?: string;
  description?: string;
  direction?: "DEBIT" | "CREDIT";
  amount?: string;
  originalCurrency?: string;
  originalAmount?: string;
  exchangeRate?: string;
}

interface OpenChange {
  id: string;
  action: "ADD" | "EDIT" | "DELETE";
  proposedById: string;
  proposedByName: string;
  after: ChangeAfter | null;
}

interface BalanceEntry {
  id: string;
  type: "OPENING_BALANCE" | "LIMIT_INCREASE" | "BANK_REPAYMENT" | "PAYMENT" | "ADJUSTMENT";
  amount: number;
  originalAmount: number | null;
  originalCurrency: string | null;
  exchangeRate: number | null;
  adjustedAmount: number | null;
  adjustedBy: string | null;
  adjustedAt: Date | null;
  note: string | null;
  createdAt: Date;
  // Ledger fields. A missing status is treated as ACTIVE.
  status?: string | null;
  direction?: string | null;
  entryDate?: string | null; // a plain calendar date, YYYY-MM-DD
  // enriched from PaymentRequest (for PAYMENT rows); the entry's own description for ADJUSTMENT rows
  requestNumber?: string | null;
  description?: string | null;
  vendor?: string | null;
  // Pending / rejected adjustment information (only sent to roles that may see it)
  openChange?: OpenChange | null;
  rejectionReason?: string | null;
  rejectedByName?: string | null;
  // The proposer's own rejected EDIT or DELETE: the row stayed ACTIVE and unchanged
  lastRejection?: { action: "EDIT" | "DELETE"; reason: string | null; byName: string } | null;
}

type RowState = "normal" | "pending-add" | "rejected";

interface StatementRow {
  label: string;
  date: Date | null;
  dateIsCalendar?: boolean;  // a plain calendar date: format in UTC so no time zone can shift it
  debit: number | null;      // effective amount (adjusted if set, else original)
  rawDebit: number | null;   // original pre-adjustment amount (only set when adjusted)
  credit: number | null;
  running: number;
  meta?: string | null;
  type: string;
  entryId?: string;
  // false for a row that does not count toward the balance (pending add, rejected)
  counted: boolean;
  state: RowState;
  entry?: BalanceEntry;
  // Cross-currency reference (PAYMENT rows only)
  originalAmount?: number | null;
  originalCurrency?: string | null;
  exchangeRate?: number | null; // null when adjusted (replaced by true value)
  // Adjustment audit
  adjustedAmount?: number | null;
  adjustedBy?: string | null;
  adjustedAt?: Date | null;
}

type EditorMode = "direct" | "pending" | null;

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
  adjustmentsNet: number;
  totalSpent: number;
  remainingBalance: number;
  userRole: string;
  editorMode: EditorMode;
  currentUserId: string;
  isFinanceDirector: boolean;
  pendingCount: number;
  projectedRemaining: number | null;
  // Finance Director review (all three are empty or false for every other role)
  canReview: boolean;
  pendingChanges: PendingChangeView[];
  recentDecisions: DecisionView[];
}

const MONTH_NAMES = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

function buildRows(entries: BalanceEntry[]): StatementRow[] {
  const rows: StatementRow[] = [];

  // Ordering and the running balance come from the shared ledger function (same arithmetic as the
  // server-side balances, sorted by entryDate ?? createdAt). A row that does not count toward the
  // balance (a pending add, a rejected row) is still listed, but leaves the running balance alone.
  const { lines } = computeLedger(entries);

  for (const { entry: e, counted, running: runningDec } of lines) {
    const running = runningDec.toNumber();
    const state: RowState = e.status === "PENDING_ADD" ? "pending-add" : e.status === "REJECTED" ? "rejected" : "normal";

    if (e.type === "OPENING_BALANCE") {
      const isCarryForward = e.note?.startsWith("Carried forward from");
      const label = isCarryForward
        ? `Opening Balance (${e.note})`
        : "Opening Balance";
      rows.push({ label, date: new Date(e.createdAt), debit: null, rawDebit: null, credit: e.amount, running, meta: isCarryForward ? null : e.note, type: "OPENING_BALANCE", counted, state });
    } else if (e.type === "LIMIT_INCREASE") {
      rows.push({ label: "Limit Increase", date: new Date(e.createdAt), debit: null, rawDebit: null, credit: e.amount, running, meta: e.note, type: "LIMIT_INCREASE", counted, state });
    } else if (e.type === "BANK_REPAYMENT") {
      rows.push({ label: humanCardBalanceEntryType("BANK_REPAYMENT"), date: new Date(e.createdAt), debit: null, rawDebit: null, credit: e.amount, running, meta: e.note, type: "BANK_REPAYMENT", counted, state });
    } else if (e.type === "ADJUSTMENT") {
      const isCredit = e.direction === "CREDIT";
      rows.push({
        label: e.description ?? "Adjustment",
        date: e.entryDate ? new Date(e.entryDate) : new Date(e.createdAt),
        dateIsCalendar: !!e.entryDate,
        debit: isCredit ? null : e.amount,
        rawDebit: null,
        credit: isCredit ? e.amount : null,
        running,
        meta: "Manual adjustment",
        type: "ADJUSTMENT",
        entryId: e.id,
        counted,
        state,
        entry: e,
        // Set when the amount was entered in another currency (shown as a small secondary line)
        originalAmount: e.originalAmount,
        originalCurrency: e.originalCurrency,
        exchangeRate: e.exchangeRate,
      });
    } else if (e.type === "PAYMENT") {
      // Use adjusted (true) amount if available, otherwise use the converted amount
      const effectiveAmount = e.adjustedAmount ?? e.amount;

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
        counted,
        state,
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

function fmtDate(d: Date | null, calendar = false) {
  if (!d) return "-";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric", month: "short", year: "numeric",
    ...(calendar ? { timeZone: "UTC" } : {}),
  }).format(new Date(d));
}

function fmtIsoDate(iso: string) {
  return fmtDate(new Date(iso), true);
}

function rowBg(row: StatementRow) {
  if (row.state === "pending-add") return "bg-gray-50 text-gray-400";
  if (row.state === "rejected") return "bg-red-50/30 text-gray-400";
  if (row.type === "OPENING_BALANCE") return "bg-indigo-50/40";
  if (row.type === "LIMIT_INCREASE") return "bg-green-50/40";
  if (row.type === "BANK_REPAYMENT") return "bg-teal-50/40";
  if (row.type === "ADJUSTMENT") return "bg-sky-50/40";
  return "bg-white hover:bg-gray-50";
}

function Tag({ tone, children }: { tone: "gray" | "amber" | "red" | "blue"; children: React.ReactNode }) {
  const cls = {
    gray: "bg-gray-200 text-gray-600",
    amber: "bg-amber-100 text-amber-800",
    red: "bg-red-100 text-red-700",
    blue: "bg-blue-100 text-blue-700",
  }[tone];
  return <span className={`ml-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${cls}`}>{children}</span>;
}

// ── Draft (edit mode) ─────────────────────────────────────────────────────────────────────────

type DraftItem =
  | { kind: "add"; tempId: string; values: AdjustmentFormValues }
  | { kind: "edit"; entryId: string; values: AdjustmentFormValues }
  | { kind: "delete"; entryId: string }
  | { kind: "withdraw"; entryId: string };

type ModalState =
  | null
  | { kind: "add" }
  | { kind: "edit-existing"; entryId: string; initial: AdjustmentFormValues }
  | { kind: "edit-draft"; tempId: string; initial: AdjustmentFormValues };

// A converted adjustment is edited in the currency it was entered in (shown with its original amount);
// anything else is edited in the card's own currency.
function entryToValues(e: BalanceEntry, cardCurrency: string): AdjustmentFormValues {
  const converted = !!e.originalCurrency && e.originalAmount != null;
  return {
    date: e.entryDate ?? "",
    description: e.description ?? "",
    direction: e.direction === "CREDIT" ? "CREDIT" : "DEBIT",
    amount: (converted ? e.originalAmount! : e.amount).toFixed(2),
    currency: converted ? e.originalCurrency! : cardCurrency,
  };
}

// Which controls an entry gets in edit mode. Only ADJUSTMENT rows are ever editable here: automatic
// entries, top ups, opening balances, limit increases and carried-forward rows get none.
function allowedActions(
  row: StatementRow,
  mode: Exclude<EditorMode, null>,
  currentUserId: string,
  isFinanceDirector: boolean
): ("edit" | "delete" | "withdraw")[] {
  const e = row.entry;
  if (row.type !== "ADJUSTMENT" || !e) return [];
  const open = e.openChange ?? null;
  const mine = open?.proposedById === currentUserId;

  if (mode === "direct") {
    if (e.status === "REJECTED") return ["edit", "delete"];
    const acts: ("edit" | "delete" | "withdraw")[] = ["edit", "delete"];
    if (open && (mine || isFinanceDirector)) acts.push("withdraw");
    return acts;
  }

  // pending (flagged Finance Team)
  if (e.status === "REJECTED") return ["edit"];
  if (e.status === "PENDING_ADD") return mine ? ["edit", "withdraw"] : [];
  if (!open) return ["edit", "delete"];
  if (!mine) return [];
  return open.action === "EDIT" ? ["edit", "withdraw"] : ["withdraw"];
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
  totalLimit, bankRepayments, adjustmentsNet, totalSpent, remainingBalance,
  userRole, editorMode, currentUserId, isFinanceDirector, pendingCount, projectedRemaining,
  canReview, pendingChanges, recentDecisions,
}: CardStatementProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [exporting, setExporting] = useState<"pdf" | null>(null);
  const [editingEntry, setEditingEntry] = useState<{ id: string; amount: number } | null>(null);

  // Edit-statement mode: changes are collected in a local draft and sent as one batch.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<DraftItem[]>([]);
  const [modal, setModal] = useState<ModalState>(null);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const rows = buildRows(entries);
  const monthName = MONTH_NAMES[month - 1];
  const canEdit = userRole === "FINANCE_DIRECTOR" || userRole === "FINANCE_TEAM" || userRole === "ADMIN";

  const draftOf = (id?: string) => draft.find((d) => d.kind !== "add" && d.entryId === id);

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
    if (draft.length > 0 && !window.confirm("You have unsaved draft changes. Discard them and change month?")) return;
    const [m, y] = e.target.value.split("-").map(Number);
    router.push(`${pathname}?month=${m}&year=${y}`);
  }

  function toggleEditing() {
    if (editing && draft.length > 0 && !window.confirm("Discard your draft changes and leave edit mode?")) return;
    setDraft([]);
    setMessage(null);
    setEditing(!editing);
  }

  function discardDraft() {
    if (draft.length === 0 || window.confirm("Discard all draft changes?")) {
      setDraft([]);
      setMessage(null);
    }
  }

  function stage(item: DraftItem) {
    setDraft((prev) => {
      // One staged change per existing entry: a new one replaces the old.
      const rest = item.kind === "add" ? prev : prev.filter((d) => d.kind === "add" || d.entryId !== item.entryId);
      return [...rest, item];
    });
    setMessage(null);
  }

  function handleModalSave(values: AdjustmentFormValues) {
    if (!modal) return;
    if (modal.kind === "add") stage({ kind: "add", tempId: `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`, values });
    else if (modal.kind === "edit-existing") stage({ kind: "edit", entryId: modal.entryId, values });
    else setDraft((prev) => prev.map((d) => (d.kind === "add" && d.tempId === modal.tempId ? { ...d, values } : d)));
    setModal(null);
  }

  async function submitDraft() {
    if (draft.length === 0 || submitting) return;
    setSubmitting(true);
    setMessage(null);
    const ops = draft.map((d) =>
      d.kind === "add" ? { kind: "add" as const, ...d.values }
      : d.kind === "edit" ? { kind: "edit" as const, entryId: d.entryId, ...d.values }
      : d.kind === "delete" ? { kind: "delete" as const, entryId: d.entryId }
      : { kind: "withdraw" as const, entryId: d.entryId }
    );
    const result = await submitStatementChanges(card.id, month, year, ops);
    setSubmitting(false);
    if (result.ok) {
      setDraft([]);
      setMessage({
        tone: "ok",
        text: result.mode === "direct"
          ? `${result.applied + result.withdrawn} change(s) applied.${result.superseded ? ` ${result.superseded} pending change(s) were superseded.` : ""}`
          : `${result.proposed + result.withdrawn} change(s) submitted. Proposed changes stay pending until the Finance Director approves them.`,
      });
      router.refresh();
    } else {
      setMessage({ tone: "error", text: result.error });
    }
  }

  // ── PDF Export ────────────────────────────────────────────────────────────

  async function exportPDF() {
    setExporting("pdf");
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;

    const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });

    // Confirmed rows only: a pending add or a rejected row is not part of the statement. A row with a
    // pending edit or delete is still active at its current values, so it stays.
    const pdfRows = rows.filter((r) => r.counted && r.state === "normal");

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
    doc.text(`Top Ups: ${card.currency} ${fmt(bankRepayments)}`, 14, summaryY + 6);
    doc.text(`Adjustments: ${card.currency} ${fmt(adjustmentsNet)}`, 80, summaryY + 6);

    // Collect adjustment footnotes as we build the table
    const adjustmentFootnotes: string[] = [];

    autoTable(doc, {
      startY: summaryY + 14,
      head: [["Date", "Description", "Vendor", "Credit", "Debit", "Balance"]],
      body: [
        ...pdfRows.map((r) => {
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
            if (r.type !== "ADJUSTMENT" && r.originalCurrency && r.originalAmount != null) {
              debitCell += `\n(${r.originalCurrency} ${fmt(r.originalAmount)}${r.exchangeRate != null ? ` @ ${r.exchangeRate.toFixed(6)}` : ""})`;
            }
          }
          // An adjustment entered in another currency carries a short secondary line, e.g. "USD 50.00 at 306.00"
          const convLine = r.type === "ADJUSTMENT" ? conversionNote(r.originalCurrency, r.originalAmount, r.exchangeRate) : null;
          if (convLine && r.debit != null) debitCell += `\n${convLine}`;
          return [
            fmtDate(r.date, r.dateIsCalendar),
            r.label,
            r.meta ?? "",
            r.credit != null ? `${card.currency} ${fmt(r.credit)}${convLine ? `\n${convLine}` : ""}` : "",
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
        // Colour any filled amount cell. (This used to test for a leading "$", so it never coloured
        // a card in any other currency.)
        const text = data.cell.raw == null ? "" : String(data.cell.raw);
        const filled = text.startsWith(`${card.currency} `);
        if (data.section === "body" && data.column.index === 3 && filled) {
          data.cell.styles.textColor = [22, 163, 74];
        }
        if (data.section === "body" && data.column.index === 4 && filled) {
          data.cell.styles.textColor = [220, 38, 38];
        }
      },
    });

    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? summaryY + 14;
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

    // Pending changes are not part of this statement
    if (pendingCount > 0) {
      doc.setFontSize(7.5);
      doc.setTextColor(80);
      doc.setFont("helvetica", "normal");
      doc.text(
        `${pendingCount} pending change(s) awaiting Finance Director approval are not included in this statement.`,
        14,
        currentY
      );
      currentY += 6;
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

  // Draft additions are shown beneath the real rows
  const draftAdds = draft.filter((d): d is Extract<DraftItem, { kind: "add" }> => d.kind === "add");
  const colCount = editing ? 7 : 6;

  return (
    <div className="space-y-6">
      {/* Adjust modal (true value) */}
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

      {/* Add / edit adjustment modal */}
      {modal && (
        <AdjustmentModal
          title={modal.kind === "add" ? "Add Adjustment" : "Edit Adjustment"}
          currency={card.currency}
          month={month}
          year={year}
          initial={modal.kind === "add" ? undefined : modal.initial}
          onClose={() => setModal(null)}
          onSave={handleModalSave}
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
        <div className="flex-1 min-w-0">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {[
              { label: "Total Limit", value: `${card.currency} ${fmt(totalLimit)}`, color: "text-indigo-700 bg-indigo-50" },
              { label: "Total Spent", value: `${card.currency} ${fmt(totalSpent)}`, color: "text-red-700 bg-red-50" },
              { label: "Top Ups", value: `${card.currency} ${fmt(bankRepayments)}`, color: "text-teal-700 bg-teal-50" },
              {
                label: "Adjustments",
                value: `${card.currency} ${fmt(adjustmentsNet)}`,
                color: adjustmentsNet < 0 ? "text-red-700 bg-red-50" : adjustmentsNet > 0 ? "text-sky-700 bg-sky-50" : "text-gray-600 bg-gray-50",
              },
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
          {/* Only when something is pending: a clearly separate, muted, unconfirmed figure */}
          {projectedRemaining != null && (
            <p className="mt-2 text-xs italic text-gray-400">
              If all pending changes are approved: {card.currency} {fmt(projectedRemaining)} (not yet confirmed)
            </p>
          )}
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
          {/* Shown only to users the permission helper allows (Finance Director, Admin, flagged Finance Team) */}
          {editorMode && (
            <button
              onClick={toggleEditing}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                editing
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              {editing ? "Done editing" : "Edit statement"}
            </button>
          )}
          <button
            onClick={exportPDF}
            disabled={!!exporting}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {exporting === "pdf" ? "Generating…" : "Export PDF"}
          </button>
        </div>
      </div>

      {/* Edit-mode bar: draft summary and the one Submit button */}
      {editing && editorMode && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-4 py-3 space-y-2">
          <p className="text-xs text-indigo-900">
            {editorMode === "direct"
              ? "Edit mode: your changes apply immediately when you press Submit changes."
              : "Edit mode: your changes stay pending, excluded from the balance, until the Finance Director approves them."}{" "}
            Only manual adjustments can be added, edited or deleted here. Balances below are confirmed figures only.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setModal({ kind: "add" })}
              disabled={submitting}
              className="rounded-md border border-indigo-300 bg-white px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
            >
              + Add adjustment
            </button>
            <button
              onClick={submitDraft}
              disabled={submitting || draft.length === 0}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Submitting…" : `Submit changes${draft.length ? ` (${draft.length})` : ""}`}
            </button>
            <button
              onClick={discardDraft}
              disabled={submitting || draft.length === 0}
              className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50"
            >
              Discard draft
            </button>
            <span className="text-xs text-gray-500">
              {draft.length === 0 ? "No draft changes" : `${draft.length} change(s) in draft, not yet submitted`}
            </span>
          </div>
        </div>
      )}

      {message && (
        <div className={`rounded-lg border px-3 py-2 text-sm ${message.tone === "ok" ? "border-green-100 bg-green-50 text-green-700" : "border-red-100 bg-red-50 text-red-700"}`}>
          {message.text}
        </div>
      )}

      {/* Finance Director only: review the pending changes. The server enforces this independently. */}
      {canReview && <PendingReviewPanel cardId={card.id} currency={card.currency} changes={pendingChanges} />}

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
              {editing && <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.length === 0 && draftAdds.length === 0 && (
              <tr>
                <td colSpan={colCount} className="text-center py-10 text-sm text-gray-400">
                  No entries for {monthName} {year}.
                </td>
              </tr>
            )}
            {rows.map((row, i) => {
              const d = draftOf(row.entryId);
              const staged = d?.kind === "edit" ? d.values : null;
              const deleteStaged = d?.kind === "delete";
              const withdrawStaged = d?.kind === "withdraw";
              const open = row.entry?.openChange ?? null;
              const actions = editing && editorMode ? allowedActions(row, editorMode, currentUserId, isFinanceDirector) : [];

              // Values shown: the staged draft edit overrides the stored values for display only
              const label = staged ? staged.description : row.label;
              const dateEl = staged ? fmtIsoDate(staged.date) : fmtDate(row.date, row.dateIsCalendar);
              const credit = staged ? (staged.direction === "CREDIT" ? Number(staged.amount) : null) : row.credit;
              const debit = staged ? (staged.direction === "DEBIT" ? Number(staged.amount) : null) : row.debit;
              const struck = open?.action === "DELETE" || deleteStaged;
              const strike = struck ? "line-through" : "";
              // A converted adjustment shows the converted amount with a small line such as "USD 50.00 at 306.00".
              // A staged (unsubmitted) edit shows what was typed, in the currency it was typed in.
              const convNote = !staged && row.type === "ADJUSTMENT" ? conversionNote(row.originalCurrency, row.originalAmount, row.exchangeRate) : null;
              const stagedForeign = !!staged && staged.currency !== card.currency;
              const shownCurrency = stagedForeign ? staged!.currency : card.currency;
              const amountExtra = (
                <>
                  {convNote && <span className="block text-xs font-normal text-gray-400">{convNote}</span>}
                  {stagedForeign && <span className="block text-xs font-normal text-gray-400">converted when submitted</span>}
                </>
              );

              return (
                <tr
                  key={row.entryId ?? i}
                  className={`${rowBg(row)}${canReview && (row.state === "pending-add" || open) ? " outline outline-2 -outline-offset-2 outline-amber-300" : ""}`}
                >
                  <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{dateEl}</td>
                  <td className={`px-4 py-3 font-medium ${row.state === "normal" ? "text-gray-900" : ""} ${strike}`}>
                    {label}
                    {row.state === "pending-add" && <Tag tone="gray">Pending approval</Tag>}
                    {row.state === "rejected" && <Tag tone="red">Rejected</Tag>}
                    {row.state === "normal" && open?.action === "EDIT" && <Tag tone="amber">Edit pending</Tag>}
                    {row.state === "normal" && open?.action === "DELETE" && <Tag tone="red">Delete pending</Tag>}
                    {staged && <Tag tone="blue">Edit staged</Tag>}
                    {deleteStaged && <Tag tone="blue">Delete staged</Tag>}
                    {withdrawStaged && <Tag tone="blue">Withdraw staged</Tag>}
                    {open && row.state !== "rejected" && (
                      <span className="block text-xs font-normal text-gray-400 no-underline">
                        {ACTION_BY[open.action]} {open.proposedByName}
                        {open.action === "EDIT" && open.after && (
                          <> : {open.after.direction === "CREDIT" ? "Credit" : "Debit"} {card.currency} {fmt(Number(open.after.amount ?? 0))}
                            {conversionNote(open.after.originalCurrency, open.after.originalAmount, open.after.exchangeRate) ? ` (${conversionNote(open.after.originalCurrency, open.after.originalAmount, open.after.exchangeRate)})` : ""}
                            {open.after.entryDate ? ` on ${fmtIsoDate(open.after.entryDate)}` : ""}
                            {open.after.description ? `, "${open.after.description}"` : ""}</>
                        )}
                      </span>
                    )}
                    {row.entry?.lastRejection && (
                      <span className="block text-xs font-normal text-red-600">
                        Your {row.entry.lastRejection.action === "EDIT" ? "edit" : "delete"} was rejected
                        {row.entry.lastRejection.reason ? `: ${row.entry.lastRejection.reason}` : " (no reason given)"}
                        {" "}({row.entry.lastRejection.byName})
                      </span>
                    )}
                    {row.state === "rejected" && (
                      <span className="block text-xs font-normal text-gray-500">
                        {row.entry?.rejectionReason ? `Reason: ${row.entry.rejectionReason}` : "No reason given"}
                        {row.entry?.rejectedByName ? ` (${row.entry.rejectedByName})` : ""}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-500 hidden md:table-cell">{row.meta ?? "-"}</td>
                  <td className={`px-4 py-3 text-right font-medium ${row.counted ? "text-green-700" : ""} ${strike}`}>
                    {credit != null && <><span>{shownCurrency} {fmt(credit)}</span>{amountExtra}</>}
                  </td>

                  {/* Debit cell */}
                  <td className={`px-4 py-3 text-right font-medium ${row.counted ? "text-red-600" : ""}`}>
                    {debit != null && (
                      row.type === "PAYMENT" ? (
                        <div className="flex items-start justify-end gap-1.5">
                          <div className="text-right">
                            {/* Effective amount (adjusted or original) */}
                            <span>{card.currency} {fmt(debit)}</span>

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

                          {/* Edit button - FD, Finance Team and Admin only */}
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
                        <>
                          <span className={strike}>{shownCurrency} {fmt(debit)}</span>
                          {amountExtra}
                        </>
                      )
                    )}
                  </td>

                  <td className="px-4 py-3 text-right font-medium text-gray-900">
                    {row.counted ? `${card.currency} ${fmt(row.running)}` : <span className="text-gray-300">-</span>}
                  </td>

                  {editing && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {d ? (
                        <button
                          onClick={() => setDraft((prev) => prev.filter((x) => x !== d))}
                          className="text-xs font-medium text-gray-500 hover:text-gray-800"
                        >
                          Undo
                        </button>
                      ) : (
                        <span className="inline-flex gap-3">
                          {actions.includes("edit") && (
                            <button
                              onClick={() => row.entry && setModal({ kind: "edit-existing", entryId: row.entry.id, initial: entryToValues(row.entry, card.currency) })}
                              className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                            >
                              Edit
                            </button>
                          )}
                          {actions.includes("delete") && (
                            <button
                              onClick={() => row.entry && stage({ kind: "delete", entryId: row.entry.id })}
                              className="text-xs font-medium text-red-600 hover:text-red-800"
                            >
                              Delete
                            </button>
                          )}
                          {actions.includes("withdraw") && (
                            <button
                              onClick={() => row.entry && stage({ kind: "withdraw", entryId: row.entry.id })}
                              className="text-xs font-medium text-amber-700 hover:text-amber-900"
                            >
                              Withdraw
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}

            {/* Draft additions, not yet submitted */}
            {draftAdds.map((a) => (
              <tr key={a.tempId} className="bg-blue-50/50">
                <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{fmtIsoDate(a.values.date)}</td>
                <td className="px-4 py-3 font-medium text-gray-900">
                  {a.values.description}
                  <Tag tone="blue">Draft</Tag>
                </td>
                <td className="px-4 py-3 text-gray-500 hidden md:table-cell">Manual adjustment</td>
                <td className="px-4 py-3 text-right font-medium text-gray-400">
                  {a.values.direction === "CREDIT" ? `${a.values.currency} ${fmt(Number(a.values.amount))}` : ""}
                </td>
                <td className="px-4 py-3 text-right font-medium text-gray-400">
                  {a.values.direction === "DEBIT" ? `${a.values.currency} ${fmt(Number(a.values.amount))}` : ""}
                </td>
                <td className="px-4 py-3 text-right text-gray-300">-</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <span className="inline-flex gap-3">
                    <button
                      onClick={() => setModal({ kind: "edit-draft", tempId: a.tempId, initial: a.values })}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => setDraft((prev) => prev.filter((x) => x !== a))}
                      className="text-xs font-medium text-red-600 hover:text-red-800"
                    >
                      Remove
                    </button>
                  </span>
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
              {editing && <td />}
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Last few approved or rejected changes: Finance Director, Admin and Finance Team */}
      <RecentDecisions currency={card.currency} decisions={recentDecisions} />

      {/* Exchange rate disclaimer */}
      <p className="text-xs text-gray-400 italic">
        Exchange rates are indicative and sourced from exchangerate-api.com. Refer to your bank statement for exact rates.
      </p>
    </div>
  );
}
