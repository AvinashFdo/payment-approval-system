import { notFound } from "next/navigation";
import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { getRequestById } from "@/lib/data/requests";
import { db } from "@/lib/db";
import { shortId, formatDate } from "@/lib/format";
import { isS3Configured } from "@/lib/upload";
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

  // ── Supplier Payment Voucher: dedicated edit form ───────────────────────────
  // Two windows share this form via the same isResubmit-flag pattern used below for
  // PAYMENT/REIMBURSEMENT: a voluntary edit while SPV_AWAITING_VERIFICATION (before
  // Finance Team verifies - status does not change on save), or the changes-requested
  // resubmit flow (status restarts the chain at SPV_AWAITING_VERIFICATION). SPV has its
  // own status set entirely separate from LM_REVIEW, so it needs its own gate here rather
  // than sharing the PAYMENT/REIMBURSEMENT check below.
  if (request.requestType === "SUPPLIER_PAYMENT") {
    const isVoluntaryEdit = request.status === "SPV_AWAITING_VERIFICATION";
    const isChangesRequested = request.status === "CHANGES_REQUESTED";
    if (request.requesterId !== user.id || (!isVoluntaryEdit && !isChangesRequested)) notFound();

    const [me, changesApproval] = [
      await db.user.findUnique({
        where: { id: user.id },
        select: { lastTypedSignature: true, lastUploadedSignature: true },
      }),
      // Only relevant for the changes-requested window - a voluntary edit must never show a
      // stale reason banner left over from an earlier changes-requested/resubmit cycle.
      isChangesRequested
        ? [...request.approvals].reverse().find((a) => a.decision === "CHANGES_REQUESTED")
        : undefined,
    ];

    // Whether the LM Approved By block should appear at all in this edit/resubmit session -
    // NOT the same "spvExecRoute === FACULTY" check used elsewhere, because the edit form only
    // ever shows future blocks as pending placeholders (see spv-edit-form.tsx), and the LM
    // stage may or may not still be part of the remaining chain depending on which window this
    // is: a voluntary edit (isVoluntaryEdit) happens only once the LM stage has already
    // resolved (signed, if hasLmSignature - or skipped, if not - status can't still be
    // SPV_AWAITING_LM_APPROVAL at this point), so hasLmSignature alone tells us whether it
    // ever applied. A changes-requested resubmit instead cares about what happens NEXT: only
    // routing back to SPV_AWAITING_LM_APPROVAL (changesRequestedByStage === "LINE_MANAGER")
    // means the Line Manager will need to act again; every other changes-requested case is a
    // full restart that bypasses the LM stage for this cycle regardless of signature history.
    const hasLmSignature = request.voucherSignatures.some((s) => s.role === "LM_APPROVED_BY");
    const showLmApprovalBlock = isVoluntaryEdit
      ? hasLmSignature
      : request.changesRequestedByStage === "LINE_MANAGER";

    const today = new Date().toISOString().split("T")[0];
    const storedVoucherDate = new Date(request.neededByDate).toISOString().split("T")[0];

    const spvDefaults = {
      voucherDate: storedVoucherDate >= today ? storedVoucherDate : today,
      paymentTypeMethod: (request.paymentTypeMethod ?? "Bank Transfer") as "Cash" | "Bank Transfer" | "Cheque" | "Petty Cash",
      payeeName: request.payeeName ?? "",
      vendorCode: request.vendorCode ?? "",
      payeeAddress: request.payeeAddress ?? "",
      payeeEmail: request.payeeEmail ?? "",
      invoiceNo: request.invoiceNo ?? "",
      invoiceDate: request.invoiceDate ? new Date(request.invoiceDate).toISOString().split("T")[0] : today,
      description: request.description,
      currency: request.currency,
      amount: Number(request.amount).toFixed(2),
      amountInWords: request.amountInWords ?? "",
      glAccount: request.glAccount ?? "",
      costCentre: request.costCentre ?? "",
      accountingDept: request.accountingDept ?? "",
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
            <h1 className="text-2xl font-bold text-gray-900">
              {isChangesRequested ? "Edit & Resubmit Voucher" : "Edit Voucher"}
            </h1>
            <p className="text-sm text-gray-500 mt-0.5">
              Editing <span className="font-medium">{request.requestNumber || `#${shortId(id)}`}</span>.{" "}
              {isChangesRequested
                ? request.changesRequestedByStage === "LINE_MANAGER"
                  ? "Resubmitting sends the voucher back to your Line Manager for approval."
                  : "Resubmitting restarts the voucher from Finance verification."
                : "Changes are only allowed while the voucher is awaiting Finance Team verification."}
            </p>
          </div>

          <SpvEditForm
            requestId={id}
            userName={user.name ?? user.email ?? ""}
            isResubmit={isChangesRequested}
            defaultValues={spvDefaults}
            existingAttachments={request.attachments.map((a) => ({
              id: a.id, fileName: a.fileName, docType: a.docType, fileUrl: a.fileUrl, fileSize: a.fileSize,
            }))}
            changeReason={changesApproval
              ? { by: changesApproval.approver.name ?? "", date: formatDate(changesApproval.createdAt), comment: changesApproval.comment }
              : null}
            previousTypedSignature={me?.lastTypedSignature ?? null}
            previousUploadedSignature={me?.lastUploadedSignature ?? null}
            spvExecRoute={request.spvExecRoute}
            restartsAtLmApproval={request.changesRequestedByStage === "LINE_MANAGER"}
            showLmApprovalBlock={showLmApprovalBlock}
            useDirectUpload={isS3Configured()}
          />
        </main>
      </AppShell>
    );
  }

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

  const currentAttachments = request.attachments.length > 0
    ? request.attachments.map(a => ({ id: a.id, url: a.fileUrl, name: a.fileName, size: a.fileSize }))
    : undefined;
  // currentReceiptUrl is only set for legacy reimbursements (receipt stored in reimbursementReceipt, no Attachment rows yet)
  const currentReceiptUrl = isReimbursement && request.attachments.length === 0
    ? (request.reimbursementReceipt ?? undefined)
    : undefined;

  return (
    <AppShell user={user}>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">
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
          useDirectUpload={isS3Configured()}
        />
      </main>
    </AppShell>
  );
}
