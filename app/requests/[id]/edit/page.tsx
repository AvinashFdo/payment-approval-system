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

  const budgetSources = await db.budgetSource.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });

  // Derive the pre-selected budget source value for the form
  const defaultBudgetSourceId =
    request.budgetSourceId
      ? request.budgetSourceId
      : request.budgetJustification
      ? "NOT_BUDGETED"
      : "";

  const stageLabel = isChangesRequested && request.changesRequestedByStage
    ? (STAGE_LABEL[request.changesRequestedByStage] ?? "the previous review stage")
    : null;

  return (
    <AppShell user={user}>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <Link href={`/requests/${id}`} className="text-sm text-indigo-600 hover:text-indigo-800">
            ← Back to Request {request.requestNumber || `#${shortId(id)}`}
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-gray-900">
            {isChangesRequested ? "Edit & Resubmit Request" : "Edit Request"}
          </h1>
          {isChangesRequested ? (
            <p className="text-sm text-gray-500 mt-0.5">
              You are editing <span className="font-medium">{request.requestNumber || `#${shortId(id)}`}</span>.
              After resubmission the request will return to{" "}
              <span className="font-medium">{stageLabel ?? "the stage where changes were requested"}</span>.
            </p>
          ) : (
            <p className="text-sm text-gray-500 mt-0.5">
              Changes are only allowed while the request is awaiting Line Manager review.
            </p>
          )}
        </div>

        <EditRequestForm
          requestId={id}
          isResubmit={isChangesRequested}
          budgetSources={budgetSources}
          defaultValues={{
            description:           request.description,
            vendor:                request.vendor,
            amount:                String(request.amount),
            currency:              request.currency,
            billingCycle:          request.billingCycle,
            businessJustification: request.businessJustification,
            neededByDate:          new Date(request.neededByDate).toISOString().split("T")[0],
            budgetSourceId:        defaultBudgetSourceId,
            budgetJustification:   request.budgetJustification ?? "",
          }}
        />
      </main>
    </AppShell>
  );
}
