"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitApproval } from "@/app/actions/approvals";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Label } from "@/components/ui/label";

type ApprovalStage = "LINE_MANAGER" | "EXEC" | "FINANCE_DIRECTOR";
type ApprovalDecision = "APPROVED" | "REJECTED" | "CHANGES_REQUESTED";
type BudgetStatus = "BUDGETED" | "NOT_BUDGETED";

interface FinanceTeamMember { id: string; name: string }
interface ExecUser { id: string; name: string }

interface Props {
  requestId: string;
  stage: ApprovalStage;
  isFinanceDirector: boolean;
  isLineManager: boolean;
  financeTeamMembers: FinanceTeamMember[];
  execUsers: ExecUser[];
}

export function ApprovalActions({
  requestId, stage, isFinanceDirector, isLineManager,
  financeTeamMembers, execUsers,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [comment, setComment] = useState("");
  const [assignedId, setAssignedId] = useState("");
  const [assignedExecId, setAssignedExecId] = useState("");
  const [budgetStatus, setBudgetStatus] = useState<BudgetStatus | "">("");
  const [budgetJustification, setBudgetJustification] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<ApprovalDecision | null>(null);

  function handle(decision: ApprovalDecision) {
    if (isFinanceDirector && decision === "APPROVED" && !assignedId) {
      setError("Please assign a Finance Team member before approving.");
      return;
    }
    if (isLineManager && decision === "APPROVED" && !assignedExecId) {
      setError("Please select an executive approver before approving.");
      return;
    }
    if (isFinanceDirector && decision === "APPROVED" && !budgetStatus) {
      setError("Please complete the budget assessment before approving.");
      return;
    }
    if (isFinanceDirector && decision === "APPROVED" && budgetStatus === "NOT_BUDGETED" && !budgetJustification.trim()) {
      setError("Please provide a budget justification for unbudgeted expenses.");
      return;
    }
    setError(null);
    setPendingDecision(decision);
    startTransition(async () => {
      const result = await submitApproval(
        requestId,
        decision,
        stage,
        comment,
        decision === "APPROVED" && isFinanceDirector ? assignedId : undefined,
        decision === "APPROVED" && isLineManager ? assignedExecId : undefined,
        isFinanceDirector ? (budgetStatus || undefined) : undefined,
        isFinanceDirector && budgetStatus === "NOT_BUDGETED" ? budgetJustification.trim() : undefined,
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

  // FD approve button disabled until budget assessment is selected
  const approveDisabled = busy || (isFinanceDirector && !budgetStatus);

  return (
    <div className="space-y-4">

      {/* ── Budget Assessment (FD only) ─────────────────────────────────── */}
      {isFinanceDirector && (
        <div className="space-y-3 rounded-lg border border-indigo-100 bg-indigo-50/50 p-4">
          <Label className="text-sm font-semibold text-gray-700">
            Budget Assessment <span className="text-red-500">*</span>
          </Label>

          <div className="space-y-2">
            <label className="flex items-start gap-3 cursor-pointer group">
              <input
                type="radio"
                name="budgetStatus"
                value="BUDGETED"
                checked={budgetStatus === "BUDGETED"}
                onChange={() => { setBudgetStatus("BUDGETED"); setBudgetJustification(""); }}
                disabled={busy}
                className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
              />
              <span className="text-sm">
                <span className="font-medium text-gray-800">Budgeted</span>
                <span className="text-gray-500"> — this expense is within approved budget</span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer group">
              <input
                type="radio"
                name="budgetStatus"
                value="NOT_BUDGETED"
                checked={budgetStatus === "NOT_BUDGETED"}
                onChange={() => setBudgetStatus("NOT_BUDGETED")}
                disabled={busy}
                className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
              />
              <span className="text-sm">
                <span className="font-medium text-gray-800">Not Budgeted</span>
                <span className="text-gray-500"> — this expense is outside approved budget</span>
              </span>
            </label>
          </div>

          {budgetStatus === "NOT_BUDGETED" && (
            <div className="space-y-1.5 pt-1">
              <Label htmlFor="budget-justification" className="text-sm font-medium text-gray-700">
                Budget Justification <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="budget-justification"
                value={budgetJustification}
                onChange={(e) => setBudgetJustification(e.target.value)}
                placeholder="Explain why this unbudgeted expense should be approved…"
                rows={3}
                disabled={busy}
                className="bg-white"
              />
            </div>
          )}
        </div>
      )}

      {/* ── Comment ─────────────────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <Label htmlFor="approval-comment">Comment (optional)</Label>
        <Textarea
          id="approval-comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Add context for your decision…"
          rows={3}
          disabled={busy}
        />
      </div>

      {/* ── LM-only: executive approver ─────────────────────────────────── */}
      {isLineManager && (
        <div className="space-y-1.5">
          <Label htmlFor="exec-assignee">
            Executive Approver <span className="text-red-500">*</span>
          </Label>
          {execUsers.length === 0 ? (
            <p className="text-sm text-amber-600 bg-amber-50 rounded-md px-3 py-2">
              No active executive approvers found.
            </p>
          ) : (
            <Select
              id="exec-assignee"
              value={assignedExecId}
              onChange={(e) => setAssignedExecId(e.target.value)}
              disabled={busy}
            >
              <option value="">Select executive…</option>
              {execUsers.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </Select>
          )}
        </div>
      )}

      {/* ── FD-only: finance team assignment ────────────────────────────── */}
      {isFinanceDirector && (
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
        </div>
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
          disabled={approveDisabled}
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
    </div>
  );
}
