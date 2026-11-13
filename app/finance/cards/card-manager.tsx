"use client";

import { useState, useTransition } from "react";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  addCard,
  updateCard,
  setOpeningBalance,
  addLimitIncrease,
  addBankRepayment,
} from "@/app/actions/cards";
import Link from "next/link";

interface CardData {
  id: string;
  last4: string;
  cardHolder: string;
  expiryMonth: number | null;
  expiryYear: number | null;
  colorScheme: string;
  currency: string;
  bankName: string | null;
  isActive: boolean;
  remainingBalance: number;
  totalAvailable: number;
  totalSpent: number;
  hasOpeningBalance: boolean;
  // Finance Director only: statement changes waiting for approval (null for everyone else)
  pendingChanges: { count: number; month: number; year: number } | null;
}

interface Props {
  cards: CardData[];
  currentMonth: number;
  currentYear: number;
  userRole: string;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: String(i + 1).padStart(2, "0"),
}));

const currentYear = new Date().getFullYear();
const YEARS = Array.from({ length: 11 }, (_, i) => currentYear + i);

// ── Field wrapper ─────────────────────────────────────────────────────────────

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

// ── Credit Limit Modal (set or edit opening balance) ──────────────────────────

function CreditLimitModal({
  card,
  month,
  year,
  isEdit,
  onClose,
}: {
  card: CardData;
  month: number;
  year: number;
  isEdit: boolean;
  onClose: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await setOpeningBalance(card.id, month, year, fd);
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">
            {isEdit ? "Edit Credit Limit" : "Set Credit Limit"}
          </h2>
          <p className="text-sm text-gray-500 mt-0.5">
            {isEdit
              ? "Update the opening credit limit for this card for the current month."
              : "Set the opening credit limit for this card for the current month."}
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={`Amount (${card.currency})`}>
            <Input
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              placeholder="0.00"
              disabled={isPending}
              autoFocus
            />
          </Field>
          <Field label="Note (optional)">
            <Textarea name="note" rows={2} placeholder="e.g. Monthly credit limit" disabled={isPending} />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending ? "Saving…" : isEdit ? "Update Limit" : "Set Limit"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Limit Increase Modal ──────────────────────────────────────────────────────

function LimitIncreaseModal({
  card,
  month,
  year,
  onClose,
}: {
  card: CardData;
  month: number;
  year: number;
  onClose: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await addLimitIncrease(card.id, month, year, fd);
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Add Limit Increase</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Add an additional credit limit increase to the existing balance for this month.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={`Amount (${card.currency})`}>
            <Input name="amount" type="number" step="0.01" min="0.01" placeholder="0.00" disabled={isPending} autoFocus />
          </Field>
          <Field label="Note (optional)">
            <Textarea name="note" rows={2} placeholder="e.g. Additional limit approved" disabled={isPending} />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending ? "Saving…" : "Add Increase"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Bank Repayment Modal ──────────────────────────────────────────────────────

function BankRepaymentModal({
  card,
  month,
  year,
  onClose,
}: {
  card: CardData;
  month: number;
  year: number;
  onClose: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await addBankRepayment(card.id, month, year, fd);
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Add Top Up</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Record a top up that restores available credit on this card.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label={`Amount (${card.currency})`}>
            <Input name="amount" type="number" step="0.01" min="0.01" placeholder="0.00" disabled={isPending} autoFocus />
          </Field>
          <Field label="Note (optional)">
            <Textarea name="note" rows={2} placeholder="e.g. Bank settlement 20 May" disabled={isPending} />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="flex-1 bg-teal-600 hover:bg-teal-700 text-white">
              {isPending ? "Saving…" : "Add Top Up"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Add Card Modal ────────────────────────────────────────────────────────────

function AddCardModal({ onClose }: { onClose: () => void }) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await addCard(fd);
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Add New Card</h2>
          <p className="text-sm text-gray-500 mt-0.5">Register a corporate credit card for payment tracking.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Bank Name (optional)">
            <Input name="bankName" disabled={isPending} autoFocus />
          </Field>
          <Field label="Last 4 Digits">
            <Input name="last4" maxLength={4} pattern="\d{4}" disabled={isPending} />
          </Field>
          <Field label="Cardholder Name">
            <Input name="cardHolder" disabled={isPending} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Expiry Month (optional)">
              <Select name="expiryMonth" disabled={isPending}>
                <option value="">-</option>
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Expiry Year (optional)">
              <Select name="expiryYear" disabled={isPending}>
                <option value="">-</option>
                {YEARS.map((y) => (
                  <option key={y} value={y % 100}>{String(y % 100).padStart(2, "0")}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Card Currency">
            <Select name="currency" defaultValue="USD" disabled={isPending}>
              <option value="USD">USD - US Dollar</option>
              <option value="LKR">LKR - Sri Lankan Rupee</option>
              <option value="AED">AED - UAE Dirham</option>
            </Select>
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending ? "Adding…" : "Add Card"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Edit Card Modal ───────────────────────────────────────────────────────────

// Range of years (2 back through 10 forward, to allow editing already-expired cards),
// rendered as 2-digit values - expiryYear is always stored as 2 digits (matches Add
// Card and the real card industry MM/YY convention).
const EDIT_YEARS = Array.from({ length: 13 }, (_, i) => currentYear - 2 + i);

function EditCardModal({
  card,
  onClose,
}: {
  card: CardData;
  onClose: (saved: boolean) => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Defensive modulo in case any row still holds a pre-migration 4-digit year
  const initialYear = card.expiryYear != null ? card.expiryYear % 100 : undefined;

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await updateCard(card.id, fd);
      if (result.ok) onClose(true);
      else setError(result.error);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Edit Card</h2>
          <p className="text-sm text-gray-500 mt-0.5">Update card details. Currency and colour cannot be changed.</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Bank Name">
            <Input name="bankName" defaultValue={card.bankName ?? ""} disabled={isPending} autoFocus />
          </Field>
          <Field label="Last 4 Digits">
            <Input name="last4" defaultValue={card.last4} maxLength={4} pattern="\d{4}" disabled={isPending} />
          </Field>
          <Field label="Cardholder Name">
            <Input name="cardHolder" defaultValue={card.cardHolder} disabled={isPending} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Expiry Month (optional)">
              <Select name="expiryMonth" defaultValue={card.expiryMonth?.toString() ?? ""} disabled={isPending}>
                <option value="">-</option>
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Expiry Year (optional)">
              <Select name="expiryYear" defaultValue={initialYear?.toString() ?? ""} disabled={isPending}>
                <option value="">-</option>
                {EDIT_YEARS.map((y) => (
                  <option key={y} value={y % 100}>{String(y % 100).padStart(2, "0")}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Card Status">
            <Select name="isActive" defaultValue={card.isActive ? "true" : "false"} disabled={isPending}>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-3 pt-1">
            <Button type="button" variant="outline" onClick={() => onClose(false)} disabled={isPending} className="flex-1">
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white">
              {isPending ? "Saving…" : "Save Changes"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Modal type ────────────────────────────────────────────────────────────────

type ActiveModal =
  | { type: "credit-limit"; cardId: string; isEdit: boolean }
  | { type: "limit-increase"; cardId: string }
  | { type: "bank-repayment"; cardId: string }
  | { type: "edit-card"; cardId: string }
  | null;

// ── Main Manager ──────────────────────────────────────────────────────────────

export function CardManager({ cards, currentMonth, currentYear, userRole }: Props) {
  const [showAddModal, setShowAddModal] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const canMutate = userRole === "FINANCE_DIRECTOR" || userRole === "FINANCE_TEAM" || userRole === "ADMIN";

  const modalCardId = activeModal?.cardId ?? null;
  const modalCard = modalCardId ? (cards.find((c) => c.id === modalCardId) ?? null) : null;

  function handleEditClose(saved: boolean) {
    setActiveModal(null);
    if (saved) {
      setSuccessMsg("Card updated successfully.");
      setTimeout(() => setSuccessMsg(null), 3000);
    }
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Credit Cards</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Manage corporate credit cards and track monthly balances.
          </p>
        </div>
        {canMutate && (
          <Button
            onClick={() => setShowAddModal(true)}
            className="bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            + Add New Card
          </Button>
        )}
      </div>

      {/* Success banner */}
      {successMsg && (
        <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
          {successMsg}
        </div>
      )}

      {/* Cards grid */}
      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 py-16 text-center">
          <p className="text-gray-500 text-sm">No credit cards yet. Add your first card to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {cards.map((card) => (
            <div
              key={card.id}
              className="bg-white rounded-2xl border border-gray-300 shadow-sm p-6 space-y-4 min-w-0"
            >
              {/* Virtual card - links to statement */}
              <Link href={`/finance/cards/${card.id}`} className="block hover:opacity-90 transition-opacity">
                <CreditCardDisplay
                  last4={card.last4}
                  cardHolder={card.cardHolder}
                  expiryMonth={card.expiryMonth ?? undefined}
                  expiryYear={card.expiryYear ?? undefined}
                  colorScheme={card.colorScheme}
                  currency={card.currency}
                  bankName={card.bankName ?? undefined}
                  isActive={card.isActive}
                  remainingBalance={card.remainingBalance}
                  totalAvailable={card.totalAvailable}
                  totalSpent={card.totalSpent}
                />
              </Link>

              {/* Pending statement changes: only ever present for the Finance Director */}
              {card.pendingChanges && (
                <Link
                  href={`/finance/cards/${card.id}?month=${card.pendingChanges.month}&year=${card.pendingChanges.year}`}
                  className="flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
                >
                  <span>{card.pendingChanges.count} pending statement change{card.pendingChanges.count === 1 ? "" : "s"}</span>
                  <span className="text-xs">Review →</span>
                </Link>
              )}

              {/* Actions */}
              <div className="flex flex-col gap-2 pt-1 border-t border-gray-200">
                {/* Balance management row — finance roles only */}
                {canMutate && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {!card.hasOpeningBalance ? (
                      <Button
                        variant="outline"
                        className="text-sm border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                        onClick={() => setActiveModal({ type: "credit-limit", cardId: card.id, isEdit: false })}
                      >
                        Set Credit Limit
                      </Button>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          className="text-sm border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                          onClick={() => setActiveModal({ type: "credit-limit", cardId: card.id, isEdit: true })}
                        >
                          Edit Credit Limit
                        </Button>
                        <Button
                          variant="outline"
                          className="text-sm border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                          onClick={() => setActiveModal({ type: "limit-increase", cardId: card.id })}
                        >
                          + Limit Increase
                        </Button>
                      </>
                    )}
                    <Button
                      variant="outline"
                      className="text-sm border-teal-200 text-teal-700 hover:bg-teal-50"
                      onClick={() => setActiveModal({ type: "bank-repayment", cardId: card.id })}
                    >
                      + Top Up
                    </Button>
                  </div>
                )}
                {/* Statement + edit row */}
                <div className="flex items-center gap-2 flex-wrap">
                  <Link href={`/finance/cards/${card.id}`}>
                    <Button variant="outline" className="text-sm">
                      View Statement →
                    </Button>
                  </Link>
                  {canMutate && (
                    <Button
                      variant="outline"
                      className="text-sm"
                      onClick={() => setActiveModal({ type: "edit-card", cardId: card.id })}
                    >
                      Edit Card
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      {showAddModal && <AddCardModal onClose={() => setShowAddModal(false)} />}
      {activeModal?.type === "credit-limit" && modalCard && (
        <CreditLimitModal
          card={modalCard}
          month={currentMonth}
          year={currentYear}
          isEdit={activeModal.isEdit}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal?.type === "limit-increase" && modalCard && (
        <LimitIncreaseModal
          card={modalCard}
          month={currentMonth}
          year={currentYear}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal?.type === "bank-repayment" && modalCard && (
        <BankRepaymentModal
          card={modalCard}
          month={currentMonth}
          year={currentYear}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal?.type === "edit-card" && modalCard && (
        <EditCardModal
          card={modalCard}
          onClose={handleEditClose}
        />
      )}
    </div>
  );
}
