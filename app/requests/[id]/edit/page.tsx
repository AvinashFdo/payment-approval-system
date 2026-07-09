import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { getRequestById } from "@/lib/data/requests";
import { db } from "@/lib/db";
import { shortId, formatDate } from "@/lib/format";
import { EditRequestForm } from "./edit-request-form";
import { SpvEditForm } from "./spv-edit-form";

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

  // ── Supplier Payment Voucher: dedicated edit form (CHANGES_REQUESTED only) ─────
  if (request.requestType === "SUPPLIER_PAYMENT") {
    if (!isChangesRequested) notFound();

    const [me, changesApproval] = [
      await db.user.findUnique({
        where: { id: user.id },
        select: { lastTypedSignature: true, lastUploadedSignature: true },
      }),
      [...request.approvals].reverse().find((a) => a.decision === "CHANGES_REQUESTED"),
    ];

    const today = new Date().toISOString().split("T")[0];
    const storedVoucherDate = new Date(request.neededByDate).toISOString().split("T")[0];

    const spvDefaults = {
      voucherDate: storedVoucherDate >= today ? storedVoucherDate : today,
      paymentTypeMethod: (request.paymentTypeMethod ?? "Bank Transfer") as "Cash" | "Bank Transfer" | "Cheque" | "Petty Cash",
      payeeName: request.payeeName ?? "",
      vendorCode: request.vendorCode ?? "",
      payeeAddress: request.payeeAddress ?? "",
      invoiceNo: request.invoiceNo ?? "",
      invoiceDate: request.invoiceDate ? new Date(request.invoiceDate).toISOString().split("T")[0] : today,
      description: request.description,
      currency: request.currency,
      amount: Number(request.amount).toFixed(2),
      amountInWords: request.amountInWords ?? "",
      glAccount: request.glAccount ?? "",
      costCentre: request.costCentre ?? "",
      accountingDept: request.accountingDept ?? request.department ?? "",
      projectCode: request.projectCode ?? "",
      payeeBankName: request.payeeBankName ?? "",
      bankAccountName: request.bankAccountName ?? "",
      bankAccountNumber: request.bankAccountNumber ?? "",
      bankReferenceNumber: request.bankReferenceNumber ?? "",
    };

    return (
      <AppShell user={user}>
        <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <div className="mb-6">
            <Link href={`/requests/${id}`} className="text-sm text-indigo-600 hover:text-indigo-800">
              ← Back to Voucher {request.requestNumber || `#${shortId(id)}`}
            </Link>
            <h1 className="mt-3 text-2xl font-bold text-gray-900">Edit &amp; Resubmit Voucher</h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Editing <span className="font-medium">{request.requestNumber || `#${shortId(id)}`}</span>.
              Resubmitting restarts the voucher from Finance verification.
            </p>
          </div>

          <SpvEditForm
            requestId={id}
            userName={user.name ?? user.email ?? ""}
            userDepartment={request.department ?? null}
            defaultValues={spvDefaults}
            existingAttachments={request.attachments.map((a) => ({
              id: a.id, fileName: a.fileName, docType: a.docType, fileUrl: a.fileUrl,
            }))}
            changeReason={changesApproval
              ? { by: changesApproval.approver.name ?? "", date: formatDate(changesApproval.createdAt), comment: changesApproval.comment }
              : null}
            previousTypedSignature={me?.lastTypedSignature ?? null}
            previousUploadedSignature={me?.lastUploadedSignature ?? null}
          />
        </main>
      </AppShell>
    );
  }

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

  const currentAttachments = request.attachments.length > 0
    ? request.attachments.map(a => ({ id: a.id, url: a.fileUrl, name: a.fileName }))
    : undefined;
  // currentReceiptUrl is only set for legacy reimbursements (receipt stored in reimbursementReceipt, no Attachment rows yet)
  const currentReceiptUrl = isReimbursement && request.attachments.length === 0
    ? (request.reimbursementReceipt ?? undefined)
    : undefined;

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
          currentAttachments={currentAttachments}
          currentReceiptUrl={currentReceiptUrl}
          assignedExecName={user.role === "LINE_MANAGER" ? (request.assignedExec?.name ?? null) : null}
        />
      </main>
    </AppShell>
  );
}
