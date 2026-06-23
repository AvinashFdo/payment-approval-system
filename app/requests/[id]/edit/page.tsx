import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { getRequestById } from "@/lib/data/requests";
import { db } from "@/lib/db";
import { shortId } from "@/lib/format";
import { EditRequestForm } from "./edit-request-form";

interface Props { params: Promise<{ id: string }> }

const STAGE_LABEL: Record<string, string> = {
  LINE_MANAGER:     "Line Manager Review",
  EXEC:             "Executive Review",
  FINANCE_DIRECTOR: "Finance Director Review",
};

export default async function EditRequestPage({ params }: Props) {
  const session = await requireActiveUser();
  const { user } = session;
  const { id } = await params;

  const request = await getRequestById(id, user.id, user.role);
  if (!request) notFound();

  const isLMReview         = request.status === "LM_REVIEW";
  const isChangesRequested = request.status === "CHANGES_REQUESTED";

  if (request.requesterId !== user.id || (!isLMReview && !isChangesRequested)) notFound();

  const isReimbursement = request.requestType === "REIMBURSEMENT";

  // Budget sources only needed for payment requests
  const budgetSources = isReimbursement
    ? []
    : await db.budgetSource.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true },
      });

  // Derive the pre-selected budget source value for payment requests
  const defaultBudgetSourceId = isReimbursement
    ? undefined
    : request.budgetSourceId
    ? request.budgetSourceId
    : request.budgetJustification
    ? "NOT_BUDGETED"
    : "";

  const stageLabel = isChangesRequested && request.changesRequestedByStage
    ? (STAGE_LABEL[request.changesRequestedByStage] ?? "the previous review stage")
    : null;

  const defaultValues = isReimbursement
    ? {
        description: request.description,
        amount:      Number(request.amount).toFixed(2),
        currency:    request.currency,
        expenseDate: request.expenseDate
          ? new Date(request.expenseDate).toISOString().split("T")[0]
          : new Date(request.neededByDate).toISOString().split("T")[0],
      }
    : {
        description:           request.description,
        vendor:                request.vendor ?? "",
        amount:                Number(request.amount).toFixed(2),
        currency:              request.currency,
        billingCycle:          request.billingCycle,
        duration:              request.totalCycles && request.totalCycles > 1 ? String(request.totalCycles) : "",
        businessJustification: request.businessJustification,
        neededByDate:          new Date(request.neededByDate).toISOString().split("T")[0],
        budgetSourceId:        defaultBudgetSourceId ?? "",
        budgetJustification:   request.budgetJustification ?? "",
      };

  const currentAttachment = !isReimbursement && request.attachments?.[0]
    ? { url: request.attachments[0].fileUrl, name: request.attachments[0].fileName }
    : undefined;
  const currentReceiptUrl = isReimbursement ? (request.reimbursementReceipt ?? undefined) : undefined;

  return (
    <AppShell user={user}>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link href={`/requests/${id}`} className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Back to Request {request.requestNumber || `#${shortId(id)}`}
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-gray-900">
            {isChangesRequested
              ? `Edit & Resubmit ${isReimbursement ? "Reimbursement" : "Request"}`
              : `Edit ${isReimbursement ? "Reimbursement" : "Request"}`}
          </h1>
          {isChangesRequested ? (
            <p className="text-sm text-gray-500 mt-0.5">
              You are editing <span className="font-medium">{request.requestNumber || `#${shortId(id)}`}</span>.
              After resubmission the request will return to{" "}
              <span className="font-medium">{stageLabel ?? "the stage where changes were requested"}</span>.
            </p>
          ) : (
            <p className="text-sm text-gray-500 mt-0.5">
              {isReimbursement
                ? "Changes are only allowed while the request is awaiting Line Manager review."
                : "Changes are only allowed while the request is awaiting Line Manager review."}
            </p>
          )}
        </div>

        <EditRequestForm
          requestId={id}
          isResubmit={isChangesRequested}
          isReimbursement={isReimbursement}
          budgetSources={budgetSources}
          defaultValues={defaultValues}
          currentAttachment={currentAttachment}
          currentReceiptUrl={currentReceiptUrl}
          assignedExecName={user.role === "LINE_MANAGER" ? (request.assignedExec?.name ?? null) : null}
        />
      </main>
    </AppShell>
  );
}
