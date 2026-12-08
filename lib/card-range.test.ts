// Unit test for the date-range statement maths, synthetic data only (no database).
// Run: npm run test:card-range
import assert from "node:assert/strict";
import { buildStatementRange, colomboDay, entryDay, validateRange, formatMoney, type RangeEntryInput } from "./card-range";

let seq = 0;
const e = (o: Partial<RangeEntryInput> & Pick<RangeEntryInput, "type" | "amount" | "createdAt">): RangeEntryInput => {
  const d = new Date(o.createdAt as string);
  return { id: `e${++seq}`, status: "ACTIVE", month: d.getUTCMonth() + 1, year: d.getUTCFullYear(), createdBy: "user", ...o };
};
const rowsOf = (r: ReturnType<typeof buildStatementRange>) => r.months.flatMap((m) => m.rows);

function main() {
  // Jan: manual opening 1000 (set on the 2nd), payment 100 on Jan 10 and 40 on Jan 25
  // Feb: STALE flagged carry-forward 5000 (the true closing of Jan is 860), payment 50 on Feb 12
  // Mar: UNFLAGGED legacy carry-forward 7777 (system + note), payment 30 on Mar 5
  const janOpen = e({ type: "OPENING_BALANCE", amount: "1000", createdAt: "2026-01-02T05:00:00Z" });
  const janPay1 = e({ type: "PAYMENT", amount: "100", createdAt: "2026-01-10T05:00:00Z" });
  const janPay2 = e({ type: "PAYMENT", amount: "40", createdAt: "2026-01-25T05:00:00Z" });
  const febCf = e({ type: "OPENING_BALANCE", amount: "5000", isCarriedForward: true, createdBy: "system", note: "Carried forward from January 2026", createdAt: "2026-02-03T05:00:00Z" });
  const febPay = e({ type: "PAYMENT", amount: "50", createdAt: "2026-02-12T05:00:00Z" });
  const marLegacy = e({ type: "OPENING_BALANCE", amount: "7777", isCarriedForward: false, createdBy: "system", note: "Carried forward from February 2026", createdAt: "2026-03-02T05:00:00Z" });
  const marPay = e({ type: "PAYMENT", amount: "30", createdAt: "2026-03-05T05:00:00Z" });
  const base = [janOpen, janPay1, janPay2, febCf, febPay, marLegacy, marPay];

  // 1. Stale carry-forward and unflagged legacy opening are never summed.
  let r = buildStatementRange(base, "2026-02-01", "2026-02-28");
  assert.equal(r.broughtForward, "860.00", "brought forward ignores the stale Feb carry-forward");
  assert.equal(r.closing, "810.00");
  assert.equal(r.rowCount, 1, "carry-forward rows are not listed");
  r = buildStatementRange(base, "2026-03-01", "2026-03-31");
  assert.equal(r.broughtForward, "810.00", "unflagged legacy opening (7777) is ignored too");
  assert.equal(r.closing, "780.00");

  // 2. Mid-month start and end: Jan 15 to Jan 20 holds no row, brought forward is after Jan 10 only.
  r = buildStatementRange(base, "2026-01-15", "2026-01-20");
  assert.equal(r.broughtForward, "900.00");
  assert.equal(r.closing, "900.00");
  assert.equal(r.rowCount, 0);
  r = buildStatementRange(base, "2026-01-11", "2026-01-25");
  assert.equal(r.broughtForward, "900.00");
  assert.deepEqual(rowsOf(r).map((x) => [x.date, x.running]), [["2026-01-25", "860.00"]]);
  assert.equal(r.totals.spent, "40.00");

  // 3. A manual opening inside the range resets the running balance (and is its own row), even though
  //    it was created AFTER the month's first payment: it is positioned at the start of its month.
  const marOpen = e({ type: "OPENING_BALANCE", amount: "2000", month: 3, year: 2026, createdAt: "2026-03-20T05:00:00Z" });
  const withReset = [...base, marOpen];
  r = buildStatementRange(withReset, "2026-02-01", "2026-03-31");
  assert.equal(r.hasManualOpeningInRange, true);
  const march = r.months[1].rows;
  assert.equal(march[0].description, "Opening balance (set manually)");
  assert.equal(march[0].running, "2000.00", "reset to the manual opening");
  assert.equal(march[0].date, "2026-03-01");
  assert.equal(march[1].running, "1970.00", "the March 5 payment follows the opening");
  assert.equal(r.closing, "1970.00");
  assert.equal(r.months[0].closing, "810.00");
  // Brought forward at a start after the opening uses it as the base
  r = buildStatementRange(withReset, "2026-03-10", "2026-03-31");
  assert.equal(r.broughtForward, "1970.00");

  // 4. Year boundary, per-month closings
  const dec = e({ type: "PAYMENT", amount: "25", createdAt: "2026-12-20T05:00:00Z" });
  const jan27 = e({ type: "BANK_REPAYMENT", amount: "100", createdAt: "2027-01-05T05:00:00Z" });
  const yb = [e({ type: "OPENING_BALANCE", amount: "500", createdAt: "2026-12-01T05:00:00Z" }), dec, jan27];
  r = buildStatementRange(yb, "2026-12-15", "2027-01-31");
  assert.deepEqual(r.months.map((m) => `${m.key}:${m.closing}`), ["2026-12:475.00", "2027-01:575.00"]);
  assert.equal(r.broughtForward, "500.00");
  assert.equal(r.totals.topUps, "100.00");
  assert.equal(r.totals.spent, "25.00");

  // 5. A future recurring entry beyond the end date is not in the range or the closing balance
  const cycle = e({ type: "PAYMENT", amount: "200", note: "Auto-deducted - Cycle 3 of 3 - REQ-1", createdAt: "2027-02-04T11:00:00Z" });
  r = buildStatementRange([...yb, cycle], "2026-12-01", "2027-01-31");
  assert.equal(r.closing, "575.00", "cycle 3 on 4 Feb is not counted in a range ending 31 Jan");
  r = buildStatementRange([...yb, cycle], "2026-12-01", "2027-02-28");
  assert.equal(r.closing, "375.00", "it is counted once the range reaches it");

  // 6. A range with no entries still reconciles
  r = buildStatementRange(base, "2025-05-01", "2025-05-31");
  assert.equal(r.rowCount, 0);
  assert.equal(r.broughtForward, "0.00");
  assert.equal(r.closing, "0.00");
  assert.equal(r.months.length, 1);
  r = buildStatementRange(base, "2026-04-01", "2026-04-30");
  assert.equal(r.rowCount, 0);
  assert.equal(r.broughtForward, "780.00");
  assert.equal(r.closing, "780.00", "brought forward carries into an empty month");

  // 7. Colombo date rule: created 00:00-05:30 Colombo time (previous UTC day) falls on the Colombo day
  const late = e({ type: "PAYMENT", amount: "10", createdAt: "2026-03-09T20:00:00Z" }); // 10 Mar 01:30 Colombo
  assert.equal(colomboDay("2026-03-09T20:00:00Z"), "2026-03-10");
  assert.equal(colomboDay("2026-03-10T18:29:59Z"), "2026-03-10");
  assert.equal(colomboDay("2026-03-10T18:30:00Z"), "2026-03-11");
  assert.equal(entryDay(late), "2026-03-10", "not the UTC date");
  const op = e({ type: "OPENING_BALANCE", amount: "100", createdAt: "2026-03-01T05:00:00Z" });
  r = buildStatementRange([op, late], "2026-03-09", "2026-03-09");
  assert.equal(r.rowCount, 0, "not on 9 March");
  assert.equal(r.closing, "100.00");
  r = buildStatementRange([op, late], "2026-03-10", "2026-03-10");
  assert.equal(r.rowCount, 1, "on 10 March");
  assert.equal(r.closing, "90.00");
  // An adjustment uses its entryDate, not its createdAt
  const adj = e({ type: "ADJUSTMENT", direction: "CREDIT", amount: "5", entryDate: new Date("2026-03-20T00:00:00Z"), createdAt: "2026-03-25T03:00:00Z" });
  assert.equal(entryDay(adj), "2026-03-20");
  assert.equal(entryDay({ ...adj, entryDate: "2026-03-20" }), "2026-03-20");

  // 8. Non-active rows are ignored; a Decimal sum stays exact; adjustments and true values
  const pend = e({ type: "ADJUSTMENT", direction: "DEBIT", amount: "999", status: "PENDING_ADD", entryDate: "2026-03-12", createdAt: "2026-03-12T05:00:00Z" });
  const exact = [
    e({ type: "OPENING_BALANCE", amount: "0.1", createdAt: "2026-03-01T05:00:00Z" }),
    e({ type: "LIMIT_INCREASE", amount: "0.2", createdAt: "2026-03-02T05:00:00Z" }),
    pend,
  ];
  r = buildStatementRange(exact, "2026-03-01", "2026-03-31");
  assert.equal(r.closing, "0.30");
  const pay = e({ type: "PAYMENT", amount: "100", adjustedAmount: "98.50", adjustedBy: "Sam", originalAmount: "30", originalCurrency: "USD", exchangeRate: "3.33", createdAt: "2026-03-15T05:00:00Z" });
  const fx = e({ type: "ADJUSTMENT", direction: "DEBIT", amount: "306", originalAmount: "1", originalCurrency: "USD", exchangeRate: "306", entryDate: "2026-03-16", createdAt: "2026-03-16T05:00:00Z" });
  r = buildStatementRange([op, pay, fx], "2026-03-01", "2026-03-31");
  const [pr, fr] = rowsOf(r).slice(1);
  assert.equal(pr.debit, "98.50");
  assert.equal(pr.asterisk, true);
  assert.equal(pr.originalLine, "(USD 30.00)", "rate hidden when a true value replaced it");
  assert.equal(r.footnotes.length, 1);
  assert.equal(fr.conversionLine, "USD 1.00 at 306.00");
  assert.equal(r.closing, "-304.50", "100 - 98.50 - 306");
  assert.equal(r.totals.adjustmentsNet, "-306.00");

  // 8b. Openings: one on the From date, two in one month, and exact Colombo day edges
  r = buildStatementRange(withReset, "2026-03-01", "2026-03-31");
  assert.equal(r.broughtForward, "810.00", "an opening on the From day is in the range, brought forward is the day before");
  assert.equal(r.months[0].rows[0].manualOpening, true);
  assert.equal(r.closing, "1970.00");
  const marOpen2 = e({ type: "OPENING_BALANCE", amount: "3000", month: 3, year: 2026, createdAt: "2026-03-22T05:00:00Z" });
  r = buildStatementRange([...withReset, marOpen2], "2026-03-01", "2026-03-31");
  assert.equal(r.closing, "2970.00", "with two openings in a month the later one wins (30 paid after it)");
  r = buildStatementRange([...withReset, marOpen2], "2026-03-10", "2026-03-31");
  assert.equal(r.broughtForward, "2970.00", "brought forward also uses the later opening");
  const edge1 = e({ type: "PAYMENT", amount: "1", createdAt: "2026-04-10T18:29:59.999Z" }); // 23:59:59.999 on 10 Apr Colombo
  const edge2 = e({ type: "PAYMENT", amount: "2", createdAt: "2026-04-10T18:30:00.000Z" }); // 00:00:00.000 on 11 Apr Colombo
  assert.equal(entryDay(edge1), "2026-04-10");
  assert.equal(entryDay(edge2), "2026-04-11");
  r = buildStatementRange([op, edge1, edge2], "2026-04-10", "2026-04-10");
  assert.equal(r.rowCount, 1, "end day is inclusive to the last millisecond");
  r = buildStatementRange([op, edge1, edge2], "2026-04-11", "2026-04-11");
  assert.equal(r.rowCount, 1, "start day is inclusive from 00:00");

  // 9. Validation and formatting
  const today = "2026-12-08";
  assert.equal(validateRange("2026-12-01", "2026-12-31", today), null);
  assert.ok(validateRange("2026-12-10", "2026-12-01", today));
  assert.ok(validateRange("2026-12-01", "2027-01-01", today), "past the end of the current month");
  assert.equal(validateRange("2025-12-08", "2026-12-08", today), null, "366 days inclusive is allowed");
  assert.ok(validateRange("2025-12-07", "2026-12-08", today), "367 days is not");
  assert.ok(validateRange("2026-02-30", "2026-03-01", today), "impossible date");
  assert.equal(formatMoney("-1234567.80"), "-1,234,567.80");

  console.log("card-range: all assertions passed");
}

main();
