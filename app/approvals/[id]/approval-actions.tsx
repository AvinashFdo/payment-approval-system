"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitApproval } from "@/app/actions/approvals";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { CreditCardDisplay } from "@/components/credit-card-display";
import { formatCurrency, humanRole, humanDepartment } from "@/lib/format";
import { getExecApproverForDepartment, skipsExecReviewForDepartment } from "@/lib/constants/departments";

type ApprovalStage = "LINE_MANAGER" | "EXEC" | "FINANCE_DIRECTOR";
type ApprovalDecision = "APPROVED" | "REJECTED" | "CHANGES_REQUESTED";

interface FinanceTeamMember { id: string; name: string }
interface ExecUser { id: string; name: string; role: string }

interface CardOption {
  id: string;
  last4: string;
  cardHolder: string;
  expiryMonth?: number;
  expiryYear?: number;
  colorScheme: string;
  currency: string;
  bankName?: string;
  isActive: boolean;
  remainingBalance: number;
  totalAvailable: number;
  totalSpent: number;
}

interface Props {
  requestId: string;
  requesterId?: string;
  stage: ApprovalStage;
  isFinanceDirector: boolean;
  isLineManager: boolean;
  financeTeamMembers: FinanceTeamMember[];
  execUsers: ExecUser[];
  department?: string;
  requestType?: string;
  activeCards?: CardOption[];
  isReimbursement?: boolean;
  totalCycles?: number;
  amount?: number;
  currency?: string;
  billingCycle?: string;
}

// ── Card Picker Modal ─────────────────────────────────────────────────────────

function CardPickerModal({
  cards,
  selectedId,
  onSelect,
  onClose,
}: {
  cards: CardOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[80vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Select Payment Card</h2>
            <p className="text-sm text-gray-500 mt-0.5">Choose the credit card to use for this payment.</p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {cards.length === 0 ? (
            <div className="text-center py-10 text-gray-400">
              <p className="text-sm">No active credit cards found.</p>
              <p className="text-xs mt-1">Add a card in Finance → Credit Cards first.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => { onSelect(card.id); onClose(); }}
                  onMouseEnter={() => setHovered(card.id)}
                  onMouseLeave={() => setHovered(null)}
                  className={[
                    "rounded-xl p-3 text-left transition-all border-2",
                    selectedId === card.id
                      ? "border-indigo-500 bg-indigo-50"
                      : hovered === card.id
                      ? "border-indigo-300 bg-gray-50"
                      : "border-transparent bg-gray-50 hover:border-indigo-200",
                  ].join(" ")}
                >
                  <CreditCardDisplay
                    last4={card.last4}
                    cardHolder={card.cardHolder}
                    expiryMonth={card.expiryMonth}
                    expiryYear={card.expiryYear}
                    colorScheme={card.colorScheme}
                    currency={card.currency}
                    bankName={card.bankName}
                    isActive={card.isActive}
                    remainingBalance={card.remainingBalance}
                    totalAvailable={card.totalAvailable}
                    totalSpent={card.totalSpent}
                    compact
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Actions ──────────────────────────────────────────────────────────────

export function ApprovalActions({
  requestId, requesterId, stage, isFinanceDirector, isLineManager,
  financeTeamMembers, execUsers, department, requestType, activeCards = [],
  isReimbursement = false,
  totalCycles, amount, currency, billingCycle,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [comment, setComment] = useState("");
  const [assignedId, setAssignedId] = useState("");

  // This department's PAYMENT/REIMBURSEMENT chain skips Executive Review entirely -
  // approving as Line Manager goes straight to Finance Director, no exec involved
  const skipsExec = isLineManager && skipsExecReviewForDepartment(department ?? "", requestType ?? "");

  // Auto-determine exec from requester's department (not applicable when skipping Executive Review)
  const autoExecRole  = isLineManager && !skipsExec ? getExecApproverForDepartment(department ?? "") : null;
  const autoExec      = autoExecRole ? execUsers.find((m) => m.role === autoExecRole) : null;
  const assignedExecId = autoExec?.id ?? "";
  const [selectedCardId, setSelectedCardId] = useState("");
  const [showCardPicker, setShowCardPicker] = useState(false);
  const [reimbursementMethod, setReimbursementMethod] = useState<"BANK_TRANSFER" | "CREDIT_CARD">("BANK_TRANSFER");
  const [error, setError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<ApprovalDecision | null>(null);

  const selectedCard = activeCards.find((c) => c.id === selectedCardId) ?? null;
  const reimbursementNeedsCard = isReimbursement && reimbursementMethod === "CREDIT_CARD";

  function handle(decision: ApprovalDecision) {
    if (isFinanceDirector && decision === "APPROVED" && !assignedId) {
      setError("Please assign a Finance Team member before approving.");
      return;
    }
    if (isFinanceDirector && decision === "APPROVED" && !selectedCardId && !isReimbursement) {
      setError("Please select a payment card before approving.");
      return;
    }
    if (isFinanceDirector && decision === "APPROVED" && reimbursementNeedsCard && !selectedCardId) {
      setError("Please select a credit card for this reimbursement.");
      return;
    }
    if (isLineManager && decision === "APPROVED" && !assignedExecId && !skipsExec) {
      setError("Executive approver could not be determined for this department. Please contact Admin.");
      return;
    }
    if (decision === "CHANGES_REQUESTED" && !comment.trim()) {
      setError("Please provide a reason before requesting changes.");
      return;
    }
    setError(null);
    setPendingDecision(decision);
    startTransition(async () => {
      const cardId = decision === "APPROVED" && isFinanceDirector
        ? (!isReimbursement || reimbursementNeedsCard ? selectedCardId : undefined)
        : undefined;
      const result = await submitApproval(
        requestId,
        decision,
        stage,
        comment,
        decision === "APPROVED" && isFinanceDirector ? assignedId : undefined,
        decision === "APPROVED" && isLineManager && !skipsExec ? assignedExecId : undefined,
        cardId,
        isFinanceDirector && isReimbursement ? reimbursementMethod : undefined,
      );
      setPendingDecision(null);
      if (result.ok) {
        router.push(`/requests/${requestId}`);
      } else {
        setError(result.error);
      }
    });
  }

  const busy = isPending;

  return (
    <div className="space-y-4">

      {/* ── Comment ─────────────────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <Label htmlFor="approval-comment">
          Comment
        </Label>
        <Textarea
          id="approval-comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Add context for your decision. Required if requesting changes…"
          rows={3}
          disabled={busy}
        />
        {totalCycles != null && totalCycles > 1 && amount != null && currency && (
          <p className="text-xs text-gray-500 mt-1.5">
            Note: Approving this will commit to {totalCycles} payments of{" "}
            {formatCurrency(amount, currency)}
            {billingCycle ? ` (${billingCycle})` : ""}.
          </p>
        )}
      </div>

      {/* ── LM-only: executive approver (auto-determined) ───────────────── */}
      {isLineManager && (
        skipsExec ? (
          <div className="space-y-1.5">
            <Label>Approval Routing</Label>
            <p className="flex h-10 w-full items-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-sm text-indigo-700">
              Goes straight to Finance Director
            </p>
            <p className="text-xs text-gray-500">
              This department&apos;s requests skip Executive Review.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label>Executive Approver</Label>
            {!department ? (
              <p className="text-sm text-amber-600 bg-amber-50 rounded-md px-3 py-2">
                No department set on this request - cannot determine executive approver.
              </p>
            ) : autoExec ? (
              <p className="flex h-10 w-full items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-700">
                {autoExec.name}
              </p>
            ) : (
              <p className="text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
                {autoExecRole
                  ? `No active ${humanRole(autoExecRole)} found - cannot approve. Contact Admin.`
                  : `No executive mapping for department "${humanDepartment(department)}" - contact Admin.`}
              </p>
            )}
          </div>
        )
      )}

      {/* ── FD-only: payment card + finance team assignment ──────────────── */}
      {isFinanceDirector && (
        <>
          {/* Payment Card - standard payment requests */}
          {!isReimbursement && (
            <div className="space-y-1.5">
              <Label>
                Payment Card <span className="text-red-500">*</span>
              </Label>
              {selectedCard ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 space-y-2">
                  <CreditCardDisplay
                    last4={selectedCard.last4}
                    cardHolder={selectedCard.cardHolder}
                    expiryMonth={selectedCard.expiryMonth}
                    expiryYear={selectedCard.expiryYear}
                    colorScheme={selectedCard.colorScheme}
                    currency={selectedCard.currency}
                    bankName={selectedCard.bankName}
                    isActive={selectedCard.isActive}
                    remainingBalance={selectedCard.remainingBalance}
                    totalAvailable={selectedCard.totalAvailable}
                    totalSpent={selectedCard.totalSpent}
                    compact
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setShowCardPicker(true)}
                      className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                    >
                      Change card →
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowCardPicker(true)}
                  disabled={busy}
                  className="w-full flex items-center justify-between rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors disabled:opacity-50"
                >
                  <span>Select Card →</span>
                  <svg className="h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                      d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                  </svg>
                </button>
              )}
            </div>
          )}

          {/* Payment Method - reimbursement requests only */}
          {isReimbursement && (
            <div className="space-y-2">
              <Label>Payment Method <span className="text-red-500">*</span></Label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { setReimbursementMethod("BANK_TRANSFER"); setSelectedCardId(""); }}
                  disabled={busy}
                  className={[
                    "flex-1 rounded-lg border-2 px-4 py-2.5 text-sm font-medium transition-colors",
                    reimbursementMethod === "BANK_TRANSFER"
                      ? "border-teal-500 bg-teal-50 text-teal-800"
                      : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
                  ].join(" ")}
                >
                  🏦 Bank Transfer
                </button>
                <button
                  type="button"
                  onClick={() => setReimbursementMethod("CREDIT_CARD")}
                  disabled={busy}
                  className={[
                    "flex-1 rounded-lg border-2 px-4 py-2.5 text-sm font-medium transition-colors",
                    reimbursementMethod === "CREDIT_CARD"
                      ? "border-indigo-500 bg-indigo-50 text-indigo-800"
                      : "border-gray-200 bg-white text-gray-600 hover:border-gray-300",
                  ].join(" ")}
                >
                  💳 Credit Card
                </button>
              </div>
              {/* Credit card picker - shown only when Credit Card is selected */}
              {reimbursementMethod === "CREDIT_CARD" && (
                <div className="mt-2">
                  {selectedCard ? (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 space-y-2">
                      <CreditCardDisplay
                        last4={selectedCard.last4}
                        cardHolder={selectedCard.cardHolder}
                        expiryMonth={selectedCard.expiryMonth}
                        expiryYear={selectedCard.expiryYear}
                        colorScheme={selectedCard.colorScheme}
                        currency={selectedCard.currency}
                        bankName={selectedCard.bankName}
                        isActive={selectedCard.isActive}
                        remainingBalance={selectedCard.remainingBalance}
                        totalAvailable={selectedCard.totalAvailable}
                        totalSpent={selectedCard.totalSpent}
                        compact
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => setShowCardPicker(true)}
                          className="text-xs text-indigo-600 hover:text-indigo-800 font-medium"
                        >
                          Change card →
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCardPicker(true)}
                      disabled={busy}
                      className="w-full flex items-center justify-between rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-600 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors disabled:opacity-50"
                    >
                      <span>Select Card →</span>
                      <svg className="h-4 w-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                          d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                      </svg>
                    </button>
                  )}
                </div>
              )}
              {reimbursementMethod === "BANK_TRANSFER" && (
                <p className="text-xs text-teal-700 bg-teal-50 border border-teal-100 rounded-lg px-3 py-2">
                  Finance Team will process a bank transfer to the employee.
                </p>
              )}
            </div>
          )}

          {/* Finance Team Assignment */}
          <div className="space-y-1.5">
            <Label htmlFor="assignee">
              Assign to Finance Team <span className="text-red-500">*</span>
            </Label>
            {financeTeamMembers.length === 0 ? (
              <p className="text-sm text-amber-600 bg-amber-50 rounded-md px-3 py-2">
                No active Finance Team members found. Please activate a user first.
              </p>
            ) : (
              <Select
                id="assignee"
                value={assignedId}
                onChange={(e) => setAssignedId(e.target.value)}
                disabled={busy}
              >
                <option value="">Select team member…</option>
                {financeTeamMembers.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </Select>
            )}
            {assignedId && requesterId && assignedId === requesterId && (
              <div className="rounded-lg bg-yellow-50 border border-yellow-200 px-3 py-2">
                <p className="text-xs text-yellow-800">
                  ⚠️ This team member is the requester of this payment. They will be processing their own request.
                </p>
              </div>
            )}
          </div>
        </>
      )}

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2">
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {/* ── Action buttons ───────────────────────────────────────────────── */}
      <div className="flex flex-col gap-2 pt-2">
        <Button
          onClick={() => handle("APPROVED")}
          disabled={busy}
          className="w-full bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
        >
          {pendingDecision === "APPROVED" ? "Approving…" : "✓ Approve"}
        </Button>
        <Button
          onClick={() => handle("CHANGES_REQUESTED")}
          disabled={busy}
          variant="outline"
          className="w-full border-amber-300 text-amber-700 hover:bg-amber-50"
        >
          {pendingDecision === "CHANGES_REQUESTED" ? "Sending…" : "↩ Request Changes"}
        </Button>
        <Button
          onClick={() => handle("REJECTED")}
          disabled={busy}
          variant="outline"
          className="w-full border-red-200 text-red-600 hover:bg-red-50"
        >
          {pendingDecision === "REJECTED" ? "Rejecting…" : "✕ Reject"}
        </Button>
      </div>

      {/* Card Picker Modal */}
      {showCardPicker && (
        <CardPickerModal
          cards={activeCards}
          selectedId={selectedCardId}
          onSelect={setSelectedCardId}
          onClose={() => setShowCardPicker(false)}
        />
      )}
    </div>
  );
}
