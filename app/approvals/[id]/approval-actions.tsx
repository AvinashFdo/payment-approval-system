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
    if (decision === "CHANGES_REQUESTED" && !comment.trim()) {
      setError("Please provide a reason before requesting changes.");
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
  const approveDisabled = busy;

  return (
    <div className="space-y-4">

      {/* ── Comment ─────────────────────────────────────────────────────── */}
      <div className="space-y-1.5">
        <Label htmlFor="approval-comment">
          Comment
          <span className="ml-1 text-xs font-normal text-gray-400">
            — required when requesting changes
          </span>
        </Label>
        <Textarea
          id="approval-comment"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Add context for your decision. Required if requesting changes…"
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
