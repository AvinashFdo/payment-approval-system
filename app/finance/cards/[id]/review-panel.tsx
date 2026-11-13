"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { decideStatementChanges } from "@/app/actions/card-review";
import { LocalTimestamp } from "@/components/local-timestamp";

export interface ChangeSnap {
  entryDate?: string;
  description?: string;
  direction?: "DEBIT" | "CREDIT";
  amount?: string; // in the card's currency
  originalCurrency?: string;
  originalAmount?: string;
  exchangeRate?: string;
}

export interface PendingChangeView {
  id: string;
  action: "ADD" | "EDIT" | "DELETE";
  entryId: string;
  proposedByName: string;
  proposedAt: string; // ISO
  before: ChangeSnap | null;
  after: ChangeSnap | null;
}

export interface DecisionView {
  id: string;
  action: "ADD" | "EDIT" | "DELETE";
  status: "APPROVED" | "REJECTED" | "APPLIED_DIRECT";
  description: string;
  direction: "DEBIT" | "CREDIT" | null;
  amount: string | null;
  originalCurrency: string | null;
  originalAmount: string | null;
  exchangeRate: string | null;
  monthLabel: string;
  proposedByName: string;
  decidedByName: string;
  decidedAt: string | null; // ISO
  reason: string | null;
}

const ACTION_LABEL = { ADD: "Add", EDIT: "Edit", DELETE: "Delete" } as const;
// Who did it, worded as the action: "Added by", "Edited by", "Deleted by"
export const ACTION_BY = { ADD: "Added by", EDIT: "Edited by", DELETE: "Deleted by" } as const;
const ACTION_TONE = {
  ADD: "bg-green-100 text-green-800",
  EDIT: "bg-amber-100 text-amber-800",
  DELETE: "bg-red-100 text-red-700",
} as const;

function fmt(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtIso(iso?: string) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso));
}

// A rate shown with at least 2 and at most 6 decimals ("306.00", "306.123456")
export function fmtRate(r: string | number) {
  return Number(r).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

// "USD 50.00 at 306.00" for an amount that was entered in another currency
export function conversionNote(orig?: string | null, origAmount?: string | number | null, rate?: string | number | null): string | null {
  if (!orig || origAmount == null || rate == null) return null;
  return `${orig} ${fmt(Number(origAmount))} at ${fmtRate(rate)}`;
}

function describe(s: ChangeSnap | null, currency: string): string {
  if (!s) return "-";
  const conv = conversionNote(s.originalCurrency, s.originalAmount, s.exchangeRate);
  return `${s.direction === "CREDIT" ? "Credit" : "Debit"} ${currency} ${fmt(Number(s.amount ?? 0))}${conv ? ` (${conv})` : ""} on ${fmtIso(s.entryDate)}, "${s.description ?? ""}"`;
}

// ── Reject modal (same look as the other statement modals) ─────────────────────────────────────

function RejectModal({ count, busy, onClose, onConfirm }: { count: number; busy: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div className="bg-white rounded-xl shadow-xl border border-gray-200 w-full max-w-sm mx-4 p-5">
        <h3 className="text-sm font-semibold text-gray-900 mb-1">Reject {count} change{count === 1 ? "" : "s"}</h3>
        <p className="text-xs text-gray-500 mb-4">
          A rejected addition stays visible, marked Rejected. A rejected edit or delete leaves the entry as it was.
          The reason is shown to the person who proposed the change.
        </p>
        <form onSubmit={(e) => { e.preventDefault(); onConfirm(reason.trim()); }} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Reason (optional)</label>
            <textarea
              name="reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              autoFocus
            />
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose} disabled={busy} className="rounded-md border border-gray-200 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50">
              {busy ? "Rejecting…" : "Reject"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Pending changes panel (Finance Director only) ──────────────────────────────────────────────

export function PendingReviewPanel({ cardId, currency, changes }: { cardId: string; currency: string; changes: PendingChangeView[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<string[] | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; lines: string[] } | null>(null);

  if (changes.length === 0 && !message) return null;

  const ids = changes.map((c) => c.id);
  const allSelected = ids.length > 0 && ids.every((i) => selected.has(i));
  const chosen = ids.filter((i) => selected.has(i));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function decide(changeIds: string[], decision: "approve" | "reject", reason?: string) {
    setBusy(true);
    setMessage(null);
    const result = await decideStatementChanges(cardId, changeIds, decision, reason);
    setBusy(false);
    setRejecting(null);
    if (!result.ok) {
      setMessage({ tone: "error", lines: [result.error] });
      return;
    }
    const verb = decision === "approve" ? "Approved" : "Rejected";
    const lines = [`${verb} ${result.decided} change${result.decided === 1 ? "" : "s"}.`];
    if (result.cascadedMonths > 0) lines.push(`${result.cascadedMonths} later month opening balance${result.cascadedMonths === 1 ? " was" : "s were"} updated.`);
    for (const s of result.skipped) lines.push(`Skipped: ${s.label} ${s.reason}.`);
    setMessage({ tone: result.skipped.length > 0 && result.decided === 0 ? "error" : "ok", lines });
    setSelected(new Set());
    router.refresh();
  }

  return (
    <div className="rounded-xl border-2 border-amber-300 bg-amber-50/40 shadow-sm">
      {rejecting && (
        <RejectModal
          count={rejecting.length}
          busy={busy}
          onClose={() => setRejecting(null)}
          onConfirm={(reason) => decide(rejecting, "reject", reason)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-amber-200">
        <div>
          <h2 className="text-sm font-semibold text-gray-900">Pending changes ({changes.length})</h2>
          <p className="text-xs text-gray-500">Changes made by Finance Team. Nothing here affects the balance until you approve it.</p>
        </div>
        {changes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => decide(chosen, "approve")}
              disabled={busy || chosen.length === 0}
              className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-700 disabled:opacity-50"
            >
              Approve selected{chosen.length ? ` (${chosen.length})` : ""}
            </button>
            <button
              onClick={() => setRejecting(chosen)}
              disabled={busy || chosen.length === 0}
              className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
            >
              Reject selected{chosen.length ? ` (${chosen.length})` : ""}
            </button>
            <button
              onClick={() => { if (window.confirm(`Approve all ${changes.length} pending change${changes.length === 1 ? "" : "s"} shown here?`)) decide(ids, "approve"); }}
              disabled={busy}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              Approve all
            </button>
          </div>
        )}
      </div>

      {message && (
        <div className={`mx-4 mt-3 rounded-lg border px-3 py-2 text-sm ${message.tone === "ok" ? "border-green-100 bg-green-50 text-green-700" : "border-red-100 bg-red-50 text-red-700"}`}>
          {message.lines.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      )}

      {changes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" id="pending-table">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                <th className="px-4 py-2 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all pending changes"
                    checked={allSelected}
                    onChange={() => setSelected(allSelected ? new Set() : new Set(ids))}
                    className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                  />
                </th>
                <th className="px-2 py-2">Change</th>
                <th className="px-2 py-2">Details</th>
                <th className="px-2 py-2">By</th>
                <th className="px-4 py-2 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-amber-100">
              {changes.map((c) => (
                <tr key={c.id} className="align-top">
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Select ${ACTION_LABEL[c.action]} by ${c.proposedByName}`}
                      checked={selected.has(c.id)}
                      onChange={() => toggle(c.id)}
                      className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                    />
                  </td>
                  <td className="px-2 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ACTION_TONE[c.action]}`}>{ACTION_LABEL[c.action]}</span>
                  </td>
                  <td className="px-2 py-3 text-gray-800">
                    {c.action === "ADD" && <p>{describe(c.after, currency)}</p>}
                    {c.action === "EDIT" && (
                      <>
                        <p className="text-gray-400 line-through">{describe(c.before, currency)}</p>
                        <p>{describe(c.after, currency)}</p>
                      </>
                    )}
                    {c.action === "DELETE" && <p className="line-through">{describe(c.before, currency)}</p>}
                  </td>
                  <td className="px-2 py-3 text-xs text-gray-500 whitespace-nowrap">
                    {ACTION_BY[c.action]} {c.proposedByName}
                    <span className="block"><LocalTimestamp date={c.proposedAt} /></span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button onClick={() => decide([c.id], "approve")} disabled={busy} className="mr-3 text-xs font-medium text-green-700 hover:text-green-900 disabled:opacity-50">Approve</button>
                    <button onClick={() => setRejecting([c.id])} disabled={busy} className="text-xs font-medium text-red-600 hover:text-red-800 disabled:opacity-50">Reject</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Recent decisions (Finance Director, Admin and Finance Team) ────────────────────────────────

export function RecentDecisions({ currency, decisions }: { currency: string; decisions: DecisionView[] }) {
  if (decisions.length === 0) return null;
  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="px-4 py-3 border-b border-gray-100">
        <h2 className="text-sm font-semibold text-gray-900">Recent decisions</h2>
      </div>
      <ul className="divide-y divide-gray-100 text-sm" id="recent-decisions">
        {decisions.map((d) => (
          <li key={d.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5">
            <div className="min-w-0">
              <p className="text-gray-800">
                <span className={`mr-2 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${d.status === "REJECTED" ? "bg-red-100 text-red-700" : d.status === "APPROVED" ? "bg-green-100 text-green-800" : "bg-sky-100 text-sky-800"}`}>
                  {d.status === "APPROVED" ? "Approved" : d.status === "REJECTED" ? "Rejected" : "Applied"}
                </span>
                {ACTION_LABEL[d.action]} of &quot;{d.description}&quot;
                {d.amount ? (
                  <span className="text-gray-500">
                    {" "}({d.direction === "CREDIT" ? "Credit" : "Debit"} {currency} {fmt(Number(d.amount))}
                    {conversionNote(d.originalCurrency, d.originalAmount, d.exchangeRate) ? `, ${conversionNote(d.originalCurrency, d.originalAmount, d.exchangeRate)}` : ""}, {d.monthLabel})
                  </span>
                ) : null}
              </p>
              {d.status === "REJECTED" && (
                <p className="text-xs text-gray-500">{d.reason ? `Reason: ${d.reason}` : "No reason given"}</p>
              )}
            </div>
            <p className="text-xs text-gray-500 text-right">
              {ACTION_BY[d.action]} {d.proposedByName}
              <span className="block">
                {d.status === "APPLIED_DIRECT" ? "Applied directly" : `${d.status === "APPROVED" ? "Approved" : "Rejected"} by ${d.decidedByName}`}
                {d.decidedAt ? <> · <LocalTimestamp date={d.decidedAt} /></> : null}
              </span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
