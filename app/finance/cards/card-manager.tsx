"use client";

import { useState, useTransition } from "react";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addCard, toggleCard, setOpeningBalance, addLimitIncrease, addBankRepayment } from "@/app/actions/cards";
import Link from "next/link";

interface CardData {
  id: string;
  last4: string;
  cardHolder: string;
  expiryMonth: number;
  expiryYear: number;
  colorScheme: string;
  isActive: boolean;
  remainingBalance: number;
  totalAvailable: number;
  totalSpent: number;
  hasOpeningBalance: boolean;
}

interface Props {
  cards: CardData[];
  currentMonth: number;
  currentYear: number;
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

// ── Opening Balance Modal ─────────────────────────────────────────────────────

function OpeningBalanceModal({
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
      const result = await setOpeningBalance(card.id, month, year, fd);
      if (result.ok) onClose();
      else setError(result.error);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Set Opening Balance</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Set the opening credit limit for this card for the current month.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Amount (USD)">
            <Input name="amount" type="number" step="0.01" min="0.01" placeholder="0.00" disabled={isPending} autoFocus />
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
              {isPending ? "Saving…" : "Set Balance"}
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
          <Field label="Amount (USD)">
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
          <h2 className="text-lg font-semibold text-gray-900">Add Bank Repayment</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Record a bank repayment that restores available credit on this card.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <Field label="Amount (USD)">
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
              {isPending ? "Saving…" : "Add Repayment"}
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
          <Field label="Last 4 Digits">
            <Input name="last4" maxLength={4} pattern="\d{4}" placeholder="1234" disabled={isPending} autoFocus />
          </Field>
          <Field label="Cardholder Name">
            <Input name="cardHolder" placeholder="e.g. Corporate Card" disabled={isPending} />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Expiry Month">
              <Select name="expiryMonth" disabled={isPending}>
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Expiry Year (YY)">
              <Select name="expiryYear" disabled={isPending}>
                {YEARS.map((y) => (
                  <option key={y} value={y % 100}>{String(y % 100).padStart(2, "0")}</option>
                ))}
              </Select>
            </Field>
          </div>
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

// ── Modal type ────────────────────────────────────────────────────────────────

type ActiveModal =
  | { type: "opening"; cardId: string }
  | { type: "limit"; cardId: string }
  | { type: "repayment"; cardId: string }
  | null;

// ── Main Manager ──────────────────────────────────────────────────────────────

export function CardManager({ cards, currentMonth, currentYear }: Props) {
  const [showAddModal, setShowAddModal] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [isPending, startTransition] = useTransition();

  const modalCard = activeModal
    ? (cards.find((c) => c.id === activeModal.cardId) ?? null)
    : null;

  function handleToggle(cardId: string) {
    startTransition(async () => {
      await toggleCard(cardId);
    });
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
        <Button
          onClick={() => setShowAddModal(true)}
          className="bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          + Add New Card
        </Button>
      </div>

      {/* Cards grid */}
      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 py-16 text-center">
          <p className="text-gray-500 text-sm">No credit cards yet. Add your first card to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {cards.map((card) => (
            <div
              key={card.id}
              className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 space-y-4"
            >
              {/* Virtual card */}
              <Link href={`/finance/cards/${card.id}`} className="block hover:opacity-90 transition-opacity">
                <CreditCardDisplay
                  last4={card.last4}
                  cardHolder={card.cardHolder}
                  expiryMonth={card.expiryMonth}
                  expiryYear={card.expiryYear}
                  colorScheme={card.colorScheme}
                  isActive={card.isActive}
                  remainingBalance={card.remainingBalance}
                  totalAvailable={card.totalAvailable}
                  totalSpent={card.totalSpent}
                />
              </Link>

              {/* Actions */}
              <div className="flex flex-col gap-2 pt-1 border-t border-gray-100">
                {/* Balance management row */}
                <div className="flex items-center gap-2 flex-wrap">
                  {!card.hasOpeningBalance && (
                    <Button
                      variant="outline"
                      className="text-sm border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                      onClick={() => setActiveModal({ type: "opening", cardId: card.id })}
                    >
                      Set Balance
                    </Button>
                  )}
                  {card.hasOpeningBalance && (
                    <Button
                      variant="outline"
                      className="text-sm border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                      onClick={() => setActiveModal({ type: "limit", cardId: card.id })}
                    >
                      + Limit Increase
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    className="text-sm border-teal-200 text-teal-700 hover:bg-teal-50"
                    onClick={() => setActiveModal({ type: "repayment", cardId: card.id })}
                  >
                    + Bank Repayment
                  </Button>
                </div>
                {/* Statement + toggle row */}
                <div className="flex items-center gap-2 flex-wrap">
                  <Link href={`/finance/cards/${card.id}`}>
                    <Button variant="outline" className="text-sm">
                      View Statement →
                    </Button>
                  </Link>
                  <Button
                    variant="outline"
                    disabled={isPending}
                    onClick={() => handleToggle(card.id)}
                    className={
                      card.isActive
                        ? "text-sm border-red-200 text-red-600 hover:bg-red-50"
                        : "text-sm border-green-200 text-green-700 hover:bg-green-50"
                    }
                  >
                    {card.isActive ? "Deactivate" : "Reactivate"}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modals */}
      {showAddModal && <AddCardModal onClose={() => setShowAddModal(false)} />}
      {activeModal?.type === "opening" && modalCard && (
        <OpeningBalanceModal
          card={modalCard}
          month={currentMonth}
          year={currentYear}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal?.type === "limit" && modalCard && (
        <LimitIncreaseModal
          card={modalCard}
          month={currentMonth}
          year={currentYear}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal?.type === "repayment" && modalCard && (
        <BankRepaymentModal
          card={modalCard}
          month={currentMonth}
          year={currentYear}
          onClose={() => setActiveModal(null)}
        />
      )}
    </div>
  );
}
