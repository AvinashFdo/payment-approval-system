// Unit test for the carry-forward cascade, synthetic data only (no database).
// Run: npm run test:card-cascade
import assert from "node:assert/strict";
import { runCarryForwardCascade, type CascadeEntry, type MonthRef } from "./card-cascade";

type Store = Map<string, CascadeEntry[]>;
const key = (m: MonthRef) => `${m.year}-${m.month}`;
let seq = 0;
const e = (o: Partial<CascadeEntry> & Pick<CascadeEntry, "type" | "amount">): CascadeEntry => ({
  id: `e${++seq}`, status: "ACTIVE", createdAt: new Date("2026-01-01T00:00:00Z"), ...o,
});

function harness(store: Store) {
  const updated: { id: string; amount: string }[] = [];
  const load = async (m: MonthRef) => (store.get(key(m)) ?? []).filter((x) => x.status == null || x.status === "ACTIVE");
  const set = async (id: string, amount: string) => {
    updated.push({ id, amount });
    for (const list of Array.from(store.values())) for (const x of list) if (x.id === id) x.amount = amount;
  };
  return { updated, load, set };
}

async function main() {
  // Jan: manual opening 1000, payment 100 (closing 900)
  // Feb: carry-forward 900, payment 50 (closing 850)
  // Mar: carry-forward 850, top-up 10 (closing 860)
  // Apr: MANUAL opening 5000 (not flagged)  -> the cascade must stop here
  // May: carry-forward 5000 (must be left alone)
  const jan = [e({ type: "OPENING_BALANCE", amount: "1000" }), e({ type: "PAYMENT", amount: "100" })];
  const feb = [e({ type: "OPENING_BALANCE", amount: "900", isCarriedForward: true }), e({ type: "PAYMENT", amount: "50" })];
  const mar = [e({ type: "OPENING_BALANCE", amount: "850", isCarriedForward: true }), e({ type: "BANK_REPAYMENT", amount: "10" })];
  const apr = [e({ type: "OPENING_BALANCE", amount: "5000" })];
  const may = [e({ type: "OPENING_BALANCE", amount: "5000", isCarriedForward: true })];
  const store: Store = new Map([["2026-1", jan], ["2026-2", feb], ["2026-3", mar], ["2026-4", apr], ["2026-5", may]]);
  const febOpen = feb[0].id, marOpen = mar[0].id;
  const before = JSON.stringify(Array.from(store.entries()).filter(([k]) => k === "2026-4" || k === "2026-5"));

  // A direct ACTIVE credit adjustment of 200 in January, and a PENDING_ADD of 999 that must not count.
  jan.push(e({ type: "ADJUSTMENT", direction: "CREDIT", amount: "200", entryDate: "2026-01-10" }));
  jan.push(e({ type: "ADJUSTMENT", direction: "CREDIT", amount: "999", status: "PENDING_ADD", entryDate: "2026-01-11" }));

  let h = harness(store);
  let r = await runCarryForwardCascade({ month: 1, year: 2026 }, h.load, h.set);
  assert.deepEqual(r.steps.map((s) => `${s.month}:${s.from}->${s.to}`), ["2:900.00->1100.00", "3:850.00->1050.00"], "multi-month cascade values");
  assert.deepEqual(h.updated.map((u) => u.id), [febOpen, marOpen], "only the two flagged openings were written");
  assert.equal(r.reason, "manual-opening");
  assert.deepEqual(r.stoppedAt, { month: 4, year: 2026 }, "stops at the manual opening");
  assert.equal(JSON.stringify(Array.from(store.entries()).filter(([k]) => k === "2026-4" || k === "2026-5")), before, "April manual opening and May left untouched");
  assert.equal(feb[1].amount, "50", "non-opening data untouched");

  // Re-running with nothing changed rewrites nothing
  h = harness(store);
  r = await runCarryForwardCascade({ month: 1, year: 2026 }, h.load, h.set);
  assert.equal(h.updated.length, 0, "idempotent");

  // Pending changes never cascade: only the PENDING_ADD changes, so nothing is rewritten
  jan.splice(2, 1); // remove the ACTIVE adjustment, leaving the PENDING_ADD in place
  jan.pop(); jan.push(e({ type: "ADJUSTMENT", direction: "DEBIT", amount: "40", status: "PENDING_ADD", entryDate: "2026-01-12" }));
  feb[0].amount = "900"; mar[0].amount = "850"; // back to the original consistent state
  h = harness(store);
  r = await runCarryForwardCascade({ month: 1, year: 2026 }, h.load, h.set);
  assert.equal(h.updated.length, 0, "a pending change does not cascade");

  // Stops at a month with no carry-forward row at all
  const store2: Store = new Map([["2026-1", [e({ type: "OPENING_BALANCE", amount: "10" })]], ["2026-2", [e({ type: "PAYMENT", amount: "1" })]]]);
  h = harness(store2);
  r = await runCarryForwardCascade({ month: 1, year: 2026 }, h.load, h.set);
  assert.equal(r.reason, "no-carry-forward-row");
  assert.equal(h.updated.length, 0);

  // Crosses a year boundary (Dec -> Jan)
  const store3: Store = new Map([
    ["2026-12", [e({ type: "OPENING_BALANCE", amount: "100" }), e({ type: "ADJUSTMENT", direction: "DEBIT", amount: "30" })]],
    ["2027-1", [e({ type: "OPENING_BALANCE", amount: "100", isCarriedForward: true })]],
  ]);
  h = harness(store3);
  r = await runCarryForwardCascade({ month: 12, year: 2026 }, h.load, h.set);
  assert.deepEqual(r.steps.map((s) => `${s.year}-${s.month}:${s.to}`), ["2027-1:70.00"], "year boundary");

  // Decimal exactness: 0.1 + 0.2 must be 0.30
  const store4: Store = new Map([
    ["2026-1", [e({ type: "OPENING_BALANCE", amount: "0.1" }), e({ type: "LIMIT_INCREASE", amount: "0.2" })]],
    ["2026-2", [e({ type: "OPENING_BALANCE", amount: "0", isCarriedForward: true })]],
  ]);
  h = harness(store4);
  r = await runCarryForwardCascade({ month: 1, year: 2026 }, h.load, h.set);
  assert.equal(r.steps[0].to, "0.30");

  console.log("card-cascade: all assertions passed");
}

main().catch((err) => { console.error(err); process.exit(1); });
