import { cn } from "@/lib/utils";
import { LocalTimestamp } from "@/components/local-timestamp";
import { skipsExecReviewForDepartment } from "@/lib/constants/departments";
import type { RequestStatus, ApprovalDecision } from "@prisma/client";

interface Approval {
  stage: string;
  decision: ApprovalDecision;
  comment: string | null;
  createdAt: Date;
  approver: { name: string };
}

interface ApprovalTimelineProps {
  status: RequestStatus;
  requesterRole: string;
  approvals: Approval[];
  requesterName: string;
  createdAt: Date;
  assignedFinanceMember?: { name: string } | null;
  assignedExec?: { name: string } | null;
  changesRequestedByStage?: string | null;
  department?: string | null;
  requestType?: string;
}

const DECISION_LABEL: Record<ApprovalDecision, string> = {
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CHANGES_REQUESTED: "Changes Requested",
};

const DECISION_COLOR: Record<ApprovalDecision, string> = {
  APPROVED: "text-green-600",
  REJECTED: "text-red-600",
  CHANGES_REQUESTED: "text-amber-600",
};

const EXEC_ROLES = ["CHAIRMAN", "CEO", "COO"];

type StageStatus = "done" | "active" | "skipped" | "pending";

interface TimelineStep {
  label: string;
  sublabel?: string;
  stageStatus: StageStatus;
  approvalEntry?: Approval;
  timestamp?: Date;
}

function buildSteps(props: ApprovalTimelineProps): TimelineStep[] {
  const { status, requesterRole, approvals, requesterName, createdAt, assignedFinanceMember, assignedExec, changesRequestedByStage, department, requestType } = props;
  const isLMRequester = requesterRole === "LINE_MANAGER";
  const isExecRequester = EXEC_ROLES.includes(requesterRole);
  const deptSkipsExec = skipsExecReviewForDepartment(department ?? "", requestType ?? "");

  const lmApproval = approvals.find((a) => a.stage === "LINE_MANAGER");
  const execApproval = approvals.find((a) => a.stage === "EXEC");
  const fdApproval = approvals.find((a) => a.stage === "FINANCE_DIRECTOR");

  function stepStatus(
    doneStatuses: RequestStatus[],
    activeStatuses: RequestStatus[],
    skipped: boolean
  ): StageStatus {
    if (skipped) return "skipped";
    if (doneStatuses.includes(status)) return "done";
    if (activeStatuses.includes(status)) return "active";
    return "pending";
  }

  const steps: TimelineStep[] = [
    {
      label: "Request Submitted",
      sublabel: requesterName,
      stageStatus: "done",
      timestamp: createdAt,
    },
    {
      label: "Line Manager Review",
      sublabel: isLMRequester || isExecRequester
        ? "Skipped - requester is a manager"
        : lmApproval?.approver.name,
      stageStatus: isLMRequester || isExecRequester
        ? "skipped"
        : lmApproval
        ? "done"
        : stepStatus(
            ["EXEC_REVIEW", "FD_REVIEW", "PENDING_PAYMENT", "COMPLETED", "REJECTED"],
            changesRequestedByStage === "LINE_MANAGER"
              ? ["LM_REVIEW", "CHANGES_REQUESTED"]
              : ["LM_REVIEW"],
            false
          ),
      approvalEntry: lmApproval,
      timestamp: lmApproval?.createdAt,
    },
    {
      label: "Executive Review",
      sublabel: isExecRequester
        ? "Skipped - requester is an executive"
        : deptSkipsExec
        ? "Skipped - this department skips Executive Review"
        : execApproval?.approver.name ?? assignedExec?.name,
      stageStatus: isExecRequester || deptSkipsExec
        ? "skipped"
        : execApproval
        ? "done"
        : stepStatus(
            ["FD_REVIEW", "PENDING_PAYMENT", "COMPLETED", "REJECTED"],
            changesRequestedByStage === "EXEC"
              ? ["EXEC_REVIEW", "CHANGES_REQUESTED"]
              : ["EXEC_REVIEW"],
            false
          ),
      approvalEntry: execApproval,
      timestamp: execApproval?.createdAt,
    },
    {
      label: "Finance Director Review",
      sublabel: fdApproval?.approver.name,
      stageStatus: fdApproval
        ? "done"
        : stepStatus(
            ["PENDING_PAYMENT", "COMPLETED", "REJECTED"],
            changesRequestedByStage === "FINANCE_DIRECTOR"
              ? ["FD_REVIEW", "CHANGES_REQUESTED"]
              : ["FD_REVIEW"],
            false
          ),
      approvalEntry: fdApproval,
      timestamp: fdApproval?.createdAt,
    },
    {
      label: "Finance Team Processing",
      sublabel: assignedFinanceMember?.name ?? (status === "PENDING_PAYMENT" ? "Unassigned" : undefined),
      stageStatus: stepStatus(["COMPLETED"], ["PENDING_PAYMENT"], false),
    },
    {
      label: "Completed",
      stageStatus: status === "COMPLETED" ? "done" : "pending",
    },
  ];

  return steps;
}

export function ApprovalTimeline(props: ApprovalTimelineProps) {
  const steps = buildSteps(props);
  const isChangesRequestedStatus = props.status === "CHANGES_REQUESTED";

  return (
    <ol className="relative space-y-0">
      {steps.map((step, i) => {
        const isLast = i === steps.length - 1;
        const isDone = step.stageStatus === "done";
        const isActive = step.stageStatus === "active";
        const isSkipped = step.stageStatus === "skipped";
        const isAmberActive = isActive && isChangesRequestedStatus;

        return (
          <li key={step.label} className="flex gap-3">
            {/* Connector column */}
            <div className="flex flex-col items-center">
              <div
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold z-10",
                  isDone && !isSkipped
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : isAmberActive
                    ? "border-amber-500 bg-white text-amber-600"
                    : isActive
                    ? "border-indigo-600 bg-white text-indigo-600"
                    : isSkipped
                    ? "border-gray-200 bg-gray-100 text-gray-400"
                    : "border-gray-200 bg-white text-gray-400"
                )}
              >
                {isDone && !isSkipped ? (
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                ) : isAmberActive ? (
                  "↩"
                ) : isSkipped ? (
                  "-"
                ) : (
                  i + 1
                )}
              </div>
              {!isLast && (
                <div className={cn("w-0.5 flex-1 my-1", isDone ? "bg-indigo-200" : "bg-gray-200")} />
              )}
            </div>

            {/* Content */}
            <div className={cn("pb-6 min-w-0", isLast && "pb-0")}>
              <p
                className={cn(
                  "text-sm font-medium",
                  isDone && !isSkipped
                    ? "text-gray-900"
                    : isAmberActive
                    ? "text-amber-700"
                    : isActive
                    ? "text-indigo-700"
                    : "text-gray-400"
                )}
              >
                {step.label}
              </p>
              {step.sublabel && (
                <p className="text-xs text-gray-500 mt-0.5 truncate">{step.sublabel}</p>
              )}
              {step.approvalEntry && (
                <div className="mt-1.5 space-y-0.5">
                  <span
                    className={cn(
                      "text-xs font-medium",
                      DECISION_COLOR[step.approvalEntry.decision]
                    )}
                  >
                    {DECISION_LABEL[step.approvalEntry.decision]}
                  </span>
                  {step.approvalEntry.comment && (
                    <p className="text-xs text-gray-500 italic">
                      &ldquo;{step.approvalEntry.comment}&rdquo;
                    </p>
                  )}
                </div>
              )}
              {step.timestamp && (
                <p className="text-xs text-gray-400 mt-0.5"><LocalTimestamp date={step.timestamp} /></p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
