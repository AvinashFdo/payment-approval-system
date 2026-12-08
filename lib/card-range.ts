// Date-range statement maths for the credit card statement export. Pure and read-only: it takes rows
// in, returns ready-to-draw rows out, imports nothing from lib/db, and writes nothing. All arithmetic
// goes through computeLedger / closingBalance (lib/card-ledger.ts) with Prisma.Decimal.
//
// Rules (see CLAUDE.md section 24):
//  - Balances are RECOMPUTED FROM ENTRIES. Stored carry-forward openings (flagged or not) are never
//    summed, so a stale one cannot leak into a range.
//  - A MANUAL opening balance is a reset: it states the balance at the start of its statement month,
//    so it is positioned on the first day of that month (not on the day the row was created, which can
//    be after that month's payments). Brought forward starts from the latest manual opening at or
//    before the start day, then adds every active entry before it.
//  - One date rule for filtering, ordering and printing: an adjustment uses its entryDate (a plain
//    calendar date), every other row uses createdAt as a calendar day in Asia/Colombo.

import { Prisma } from "@prisma/client";
import { closingBalance, computeLedger, type LedgerEntryInput } from "./card-ledger";

type Dec = Prisma.Decimal;
type DecValue = string | number | Dec;

export const REPORT_TIME_ZONE = "Asia/Colombo";
export const MAX_RANGE_DAYS = 366;

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// ── Dates ───────────────────────────────────────────────────────────────────────────────────────

const dayFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: REPORT_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
});

// The calendar day (YYYY-MM-DD) of an instant in Asia/Colombo.
export function colomboDay(d: Date | string): string {
  const parts = dayFormatter.formatToParts(new Date(d));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDay(s: string): boolean {
  const m = DAY_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

const pad2 = (n: number) => String(n).padStart(2, "0");
const dayMs = (s: string) => { const m = DAY_RE.exec(s)!; return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])); };

export function lastDayOfMonth(day: string): string {
  const m = DAY_RE.exec(day)!;
  const y = Number(m[1]), mo = Number(m[2]);
  return `${y}-${pad2(mo)}-${pad2(new Date(Date.UTC(y, mo, 0)).getUTCDate())}`;
}

export function daysInclusive(from: string, to: string): number {
  return Math.round((dayMs(to) - dayMs(from)) / 86_400_000) + 1;
}

// Shared by the modal (client) and the server action, so both say the same thing. `today` is the
// current calendar day in Asia/Colombo.
export function validateRange(from: string, to: string, today: string): string | null {
  if (!isValidDay(from) || !isValidDay(to)) return "Enter a valid From and To date.";
  if (from > to) return "The From date must be on or before the To date.";
  if (to > lastDayOfMonth(today)) return "The To date cannot be after the end of the current month.";
  if (daysInclusive(from, to) > MAX_RANGE_DAYS) return "Choose a period of 366 days or less.";
  return null;
}

// ── Money formatting (strings only, so nothing passes through a JS number) ───────────────────────

const money = (d: Dec): string => (d.isZero() ? "0.00" : d.toFixed(2));

export function formatMoney(s: string): string {
  const neg = s.startsWith("-");
  const [i, f = "00"] = (neg ? s.slice(1) : s).split(".");
  return `${neg ? "-" : ""}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${f}`;
}

function rateText(r: DecValue): string {
  let s = new Prisma.Decimal(r).toFixed(6).replace(/0+$/, "");
  if (/\.\d$/.test(s)) s += "0";
  if (s.endsWith(".")) s += "00";
  return formatMoney(s);
}

// ── Types ───────────────────────────────────────────────────────────────────────────────────────

export interface RangeEntryInput extends LedgerEntryInput {
  id: string;
  month: number;
  year: number;
  note?: string | null;
  createdBy?: string | null;
  isCarriedForward?: boolean | null;
  description?: string | null;
  originalAmount?: DecValue | null;
  originalCurrency?: string | null;
  exchangeRate?: DecValue | null;
  adjustedBy?: string | null;
  requestNumber?: string | null; // PAYMENT enrichment from the PaymentRequest
  vendor?: string | null;
}

export interface RangeRow {
  id: string;
  date: string;               // YYYY-MM-DD, the report date rule
  type: string;
  description: string;
  vendor: string;
  credit: string | null;      // 2-decimal strings, no currency
  debit: string | null;
  running: string;
  manualOpening: boolean;
  asterisk: boolean;          // payment with a bank-statement true value
  originalLine: string | null;    // "(USD 50.00 @ 306.000000)" on a cross-currency payment
  conversionLine: string | null;  // "USD 50.00 at 306.00" on an adjustment entered in another currency
}

export interface RangeMonth {
  key: string;     // YYYY-MM
  label: string;   // "March 2026"
  rows: RangeRow[];
  closing: string;
}

export interface StatementRange {
  from: string;
  to: string;
  broughtForward: string;
  totals: { topUps: string; limitIncreases: string; spent: string; adjustmentsNet: string };
  closing: string;
  hasManualOpeningInRange: boolean;
  months: RangeMonth[];
  footnotes: string[]; // contain the placeholder {CUR}, replaced by the card currency when drawn
  rowCount: number;
}

// ── Classification ──────────────────────────────────────────────────────────────────────────────

// A system carry-forward opening, flagged or not. Rows created before the flag existed are found by
// the same rule as backfill-carry-forward.sql: created by "system" with a "Carried forward" note.
export function isCarryForwardRow(e: RangeEntryInput): boolean {
  if (e.type !== "OPENING_BALANCE") return false;
  if (e.isCarriedForward) return true;
  return e.createdBy === "system" && (e.note ?? "").startsWith("Carried forward");
}

export function isManualOpening(e: RangeEntryInput): boolean {
  return e.type === "OPENING_BALANCE" && !isCarryForwardRow(e);
}

// The report date of a row (see the header comment).
export function entryDay(e: RangeEntryInput): string {
  if (isManualOpening(e)) return `${e.year}-${pad2(e.month)}-01`;
  if (e.type === "ADJUSTMENT" && e.entryDate) {
    return (e.entryDate instanceof Date ? e.entryDate.toISOString() : String(e.entryDate)).slice(0, 10);
  }
  return colomboDay(e.createdAt);
}

interface Item { e: RangeEntryInput; day: string; manual: boolean; ts: number; idx: number }

const isActive = (e: RangeEntryInput) => e.status == null || e.status === "ACTIVE";

// Ledger input with the position forced by `seq`, so computeLedger keeps the order chosen here.
const ledgerInput = (e: RangeEntryInput, seq: number): LedgerEntryInput => ({
  type: e.type, amount: e.amount, adjustedAmount: e.adjustedAmount, status: "ACTIVE",
  direction: e.direction, entryDate: null, createdAt: new Date(seq),
});

// ── Main ────────────────────────────────────────────────────────────────────────────────────────

export function buildStatementRange(entries: readonly RangeEntryInput[], from: string, to: string): StatementRange {
  if (!isValidDay(from) || !isValidDay(to) || from > to) throw new Error("Invalid range");

  const items: Item[] = entries
    .filter((e) => isActive(e) && !isCarryForwardRow(e))
    .map((e, idx) => ({
      e, idx, day: entryDay(e), manual: isManualOpening(e),
      ts: new Date((e.entryDate ?? e.createdAt) as Date | string).getTime(),
    }));
  // Day first, a manual opening before anything else on its day, then the same timestamp order the
  // month view uses, then input order.
  items.sort((a, b) =>
    a.day < b.day ? -1 : a.day > b.day ? 1 :
    a.manual !== b.manual ? (a.manual ? -1 : 1) :
    a.ts - b.ts || a.idx - b.idx);

  const before = items.filter((i) => i.day < from);
  const inRange = items.filter((i) => i.day >= from && i.day <= to);

  // Brought forward: the latest manual opening before the start, plus everything after it.
  let startAt = 0;
  for (let i = before.length - 1; i >= 0; i--) if (before[i].manual) { startAt = i; break; }
  const bf = closingBalance(before.slice(startAt).map((i) => i.e));

  // Walk the range in segments; a manual opening in the range starts a new segment (a reset).
  const segments: { opening: Item | null; rest: Item[] }[] = [{ opening: null, rest: [] }];
  for (const it of inRange) {
    if (it.manual) segments.push({ opening: it, rest: [] });
    else segments[segments.length - 1].rest.push(it);
  }

  const rows: RangeRow[] = [];
  const footnotes: string[] = [];
  let prev: Dec = bf;
  let resetDeltas: Dec = new Prisma.Decimal(0);

  for (const seg of segments) {
    const baseAmount: DecValue = seg.opening ? seg.opening.e.amount : bf;
    const base: LedgerEntryInput = { type: "OPENING_BALANCE", amount: baseAmount, status: "ACTIVE", createdAt: new Date(0) };
    const { lines } = computeLedger([base, ...seg.rest.map((it, k) => ledgerInput(it.e, k + 1))]);
    if (seg.opening) {
      resetDeltas = resetDeltas.plus(lines[0].running.minus(prev));
      rows.push(toRow(seg.opening, lines[0].running, footnotes));
      prev = lines[0].running;
    }
    seg.rest.forEach((it, k) => {
      const running = lines[k + 1].running;
      rows.push(toRow(it, running, footnotes));
      prev = running;
    });
  }

  const closing = rows.length ? prev : bf;

  // Totals for the period come from the ledger as well (manual openings are resets, not movements).
  const t = computeLedger(inRange.filter((i) => !i.manual).map((i, k) => ledgerInput(i.e, k))).totals;

  // Check 1: an independent path. The closing balance at the end day, from the latest manual opening
  // at or before it plus every entry after, must equal the walk.
  const upToEnd = items.filter((i) => i.day <= to);
  let endStart = 0;
  for (let i = upToEnd.length - 1; i >= 0; i--) if (upToEnd[i].manual) { endStart = i; break; }
  const independent = closingBalance(upToEnd.slice(endStart).map((i) => i.e));
  if (!independent.equals(closing.toDecimalPlaces(2))) {
    throw new Error("Statement range check failed: closing balance does not match an independent recomputation.");
  }
  // Check 2: brought forward plus the net of the rows in the period (plus the reset adjustment of any
  // manual opening inside it) equals the closing balance.
  const net = t.bankRepayments.plus(t.limitIncreases).plus(t.adjustmentsNet).minus(t.totalSpent).plus(resetDeltas);
  if (!bf.plus(net).toDecimalPlaces(2).equals(closing.toDecimalPlaces(2))) {
    throw new Error("Statement range check failed: brought forward plus period movement does not equal the closing balance.");
  }

  // Months touched by the range, each with its rows and closing balance.
  const months: RangeMonth[] = [];
  let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  const lastKey = to.slice(0, 7);
  let last: Dec = bf;
  for (;;) {
    const key = `${y}-${pad2(m)}`;
    const monthRows = rows.filter((r) => r.date.startsWith(key));
    if (monthRows.length) last = new Prisma.Decimal(monthRows[monthRows.length - 1].running);
    months.push({ key, label: `${MONTH_NAMES[m - 1]} ${y}`, rows: monthRows, closing: money(last.toDecimalPlaces(2)) });
    if (key >= lastKey) break;
    if (++m > 12) { m = 1; y++; }
  }

  return {
    from, to,
    broughtForward: money(bf),
    totals: {
      topUps: money(t.bankRepayments), limitIncreases: money(t.limitIncreases),
      spent: money(t.totalSpent), adjustmentsNet: money(t.adjustmentsNet),
    },
    closing: money(closing.toDecimalPlaces(2)),
    hasManualOpeningInRange: segments.length > 1,
    months, footnotes, rowCount: rows.length,
  };
}

function toRow(it: Item, running: Dec, footnotes: string[]): RangeRow {
  const e = it.e;
  const amount = new Prisma.Decimal(e.amount);
  const base = {
    id: e.id, date: it.day, running: money(running.toDecimalPlaces(2)),
    manualOpening: false, asterisk: false,
    originalLine: null as string | null, conversionLine: null as string | null,
  };

  if (e.type === "OPENING_BALANCE") {
    return { ...base, type: e.type, description: "Opening balance (set manually)", vendor: e.note ?? "", credit: money(amount), debit: null, manualOpening: true };
  }
  if (e.type === "LIMIT_INCREASE") {
    return { ...base, type: e.type, description: "Limit Increase", vendor: e.note ?? "", credit: money(amount), debit: null };
  }
  if (e.type === "BANK_REPAYMENT") {
    return { ...base, type: e.type, description: "Top Up", vendor: e.note ?? "", credit: money(amount), debit: null };
  }
  if (e.type === "ADJUSTMENT") {
    const credit = e.direction === "CREDIT";
    const conv = e.originalCurrency && e.originalAmount != null && e.exchangeRate != null
      ? `${e.originalCurrency} ${formatMoney(money(new Prisma.Decimal(e.originalAmount)))} at ${rateText(e.exchangeRate)}` : null;
    return {
      ...base, type: e.type, description: e.description ?? "Adjustment", vendor: "Manual adjustment",
      credit: credit ? money(amount) : null, debit: credit ? null : money(amount), conversionLine: conv,
    };
  }
  // PAYMENT
  const adjusted = e.adjustedAmount != null;
  const effective = adjusted ? new Prisma.Decimal(e.adjustedAmount as DecValue) : amount;
  const label = e.requestNumber ? `${e.requestNumber} - ${e.description ?? ""}` : (e.description ?? "Payment");
  if (adjusted) {
    footnotes.push(`* ${label}: Adjusted from {CUR} ${formatMoney(money(amount))} - verified against bank statement by ${e.adjustedBy ?? "unknown"}`);
  }
  const orig = e.originalCurrency && e.originalAmount != null
    ? `(${e.originalCurrency} ${formatMoney(money(new Prisma.Decimal(e.originalAmount)))}${!adjusted && e.exchangeRate != null ? ` @ ${new Prisma.Decimal(e.exchangeRate).toFixed(6)}` : ""})`
    : null;
  return { ...base, type: e.type, description: label, vendor: e.vendor ?? "", credit: null, debit: money(effective), asterisk: adjusted, originalLine: orig };
}
