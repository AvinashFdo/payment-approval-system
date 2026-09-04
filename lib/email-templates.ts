import { humanRole } from "@/lib/format";

const BRAND_COLOR = "#4f46e5";

function layout(body: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 0;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
        <!-- Header -->
        <tr>
          <td style="background:${BRAND_COLOR};padding:24px 32px;">
            <table cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:middle;">
                  <span style="color:#ffffff;font-size:15px;font-weight:600;letter-spacing:0.3px;">Payment Approvals</span>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- Body -->
        <tr><td style="padding:32px;">${body}</td></tr>
        <!-- Footer -->
        <tr>
          <td style="background:#f8fafc;padding:16px 32px;border-top:1px solid #e2e8f0;">
            <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;">
              This is an automated notification from Payment Approvals.<br>
              NEXT Education Group &amp; NEXT Campus
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function detailBox(rows: [string, string][]): string {
  const cells = rows
    .map(
      ([label, value]) => `
      <tr>
        <td style="padding:8px 12px;font-size:12px;color:#64748b;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;width:40%;">${label}</td>
        <td style="padding:8px 12px;font-size:14px;color:#1e293b;font-weight:500;">${value}</td>
      </tr>`
    )
    .join("");
  return `<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;margin:20px 0;">${cells}</table>`;
}

function ctaButton(label: string, url: string): string {
  return `<div style="text-align:center;margin:24px 0;">
    <a href="${url}" style="display:inline-block;background:${BRAND_COLOR};color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:8px;font-size:14px;font-weight:600;">${label}</a>
  </div>`;
}

function heading(text: string): string {
  return `<h2 style="margin:0 0 8px;font-size:18px;color:#1e293b;font-weight:700;">${text}</h2>`;
}

function para(text: string): string {
  return `<p style="margin:0 0 16px;font-size:14px;color:#475569;line-height:1.6;">${text}</p>`;
}

// ── Templates ──────────────────────────────────────────────────────────────────

export function requestSubmittedToLM(
  requesterName: string,
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`New ${label} - Your Approval Required`)}
    ${para(`<strong>${requesterName}</strong> has submitted ${isReimbursement ? "an expense reimbursement" : "a payment request"} that requires your approval.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
    ])}
    ${ctaButton("Review Request →", requestUrl)}
  `);
}

export function requestSubmittedToFD(
  requesterName: string,
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`New ${label} - Finance Director Approval Required`)}
    ${para(`<strong>${requesterName}</strong> has submitted ${isReimbursement ? "an expense reimbursement" : "a payment request"} (Line Manager stage bypassed - requester is a Line Manager).`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
    ])}
    ${ctaButton("Review Request →", requestUrl)}
  `);
}

export function lmRejectedToRequester(
  description: string,
  lmName: string,
  comment: string | null,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`Your ${label} Was Rejected`)}
    ${para(`Your ${isReimbursement ? "expense reimbursement" : "payment request"} has been rejected by your Line Manager, <strong>${lmName}</strong>.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Rejected by", lmName],
      ["Comment", comment ?? "No comment provided"],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function fdApprovedToFinanceTeam(
  requesterName: string,
  description: string,
  amount: string,
  assigneeName: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  const ctaLabel = isReimbursement ? "Process Reimbursement →" : "Process Payment →";
  return layout(`
    ${heading(`${label} Assigned to You`)}
    ${para(`${isReimbursement ? "An expense reimbursement" : "A payment request"} from <strong>${requesterName}</strong> has been approved by the Finance Director and assigned to you for processing.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
      ["Assigned to", assigneeName],
    ])}
    ${ctaButton(ctaLabel, requestUrl)}
  `);
}

export function fdRejectedToRequester(
  description: string,
  fdName: string,
  comment: string | null,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`Your ${label} Was Rejected`)}
    ${para(`Your ${isReimbursement ? "expense reimbursement" : "payment request"} has been rejected by the Finance Director, <strong>${fdName}</strong>.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Rejected by", fdName],
      ["Comment", comment ?? "No comment provided"],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function paymentCompletedToRequester(
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  return layout(`
    ${heading(isReimbursement ? "Your Expense Has Been Reimbursed" : "Your Payment Has Been Processed")}
    ${para(isReimbursement
      ? "Great news - your expense reimbursement has been processed and the funds have been transferred."
      : "Great news - your payment request has been processed and marked as complete."
    )}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function paymentCompletedToFD(
  requesterName: string,
  description: string,
  amount: string,
  financeTeamName: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  return layout(`
    ${heading(isReimbursement ? "Reimbursement Processed" : "Payment Completed")}
    ${para(`${isReimbursement ? "An expense reimbursement" : "A payment request"} from <strong>${requesterName}</strong> has been ${isReimbursement ? "processed" : "completed"} by <strong>${financeTeamName}</strong>.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
      ["Processed by", financeTeamName],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function execApprovalRequired(
  requesterName: string,
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`${label} - Your Executive Approval Required`)}
    ${para(`${isReimbursement ? "An expense reimbursement" : "A payment request"} from <strong>${requesterName}</strong> has been approved by the Line Manager and is now awaiting your executive sign-off.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
    ])}
    ${ctaButton("Review Request →", requestUrl)}
  `);
}

export function execApprovedToFD(
  requesterName: string,
  execName: string,
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`${label} Approved by Executive - Your Review Required`)}
    ${para(`${isReimbursement ? "An expense reimbursement" : "A payment request"} from <strong>${requesterName}</strong> has been approved by <strong>${execName}</strong> and is now awaiting your review.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
      ["Approved by", execName],
    ])}
    ${ctaButton("Review & Approve →", requestUrl)}
  `);
}

export function lmApprovedSkipExecToFD(
  requesterName: string,
  lmName: string,
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`${label} - Your Review Required`)}
    ${para(`${isReimbursement ? "An expense reimbursement" : "A payment request"} from <strong>${requesterName}</strong> has been approved by the Line Manager, <strong>${lmName}</strong>. This department's requests skip Executive Review, so it is now awaiting your review.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
      ["Approved by", lmName],
    ])}
    ${ctaButton("Review & Approve →", requestUrl)}
  `);
}

export function execRejectedToRequester(
  description: string,
  execName: string,
  comment: string | null,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request";
  return layout(`
    ${heading(`Your ${label} Was Rejected`)}
    ${para(`Your ${isReimbursement ? "expense reimbursement" : "payment request"} has been rejected by <strong>${execName}</strong>.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Rejected by", execName],
      ["Comment", comment ?? "No comment provided"],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}


export function changesRequestedToRequester(
  description: string,
  approverName: string,
  approverRole: string,
  reason: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const roleLabel = humanRole(approverRole);
  const label = isReimbursement ? "expense reimbursement" : "payment request";
  return layout(`
    ${heading(`Changes Requested on Your ${isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request"}`)}
    ${para(`<strong>${approverName}</strong> (${roleLabel}) has reviewed your ${label} and is requesting changes before it can proceed.`)}
    ${detailBox([
      ["Request ID",    requestNumber],
      ["Description",   description],
      ["Reviewed by",   `${approverName} - ${roleLabel}`],
      ["Reason",        reason],
    ])}
    ${para("Please edit your request to address the feedback and resubmit.")}
    ${ctaButton("Edit & Resubmit →", requestUrl)}
  `);
}

export function requestResubmittedToApprover(
  requesterName: string,
  description: string,
  amount: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const label = isReimbursement ? "expense reimbursement" : "payment request";
  return layout(`
    ${heading(`${isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request"} Resubmitted - Your Review Required`)}
    ${para(`<strong>${requesterName}</strong> has updated and resubmitted their ${label} following your change request. It is now ready for your review.`)}
    ${detailBox([
      ["Request ID",   requestNumber],
      ["Description",  description],
      ["Amount",       amount],
      ["Resubmitted by", requesterName],
    ])}
    ${ctaButton("Review Request →", requestUrl)}
  `);
}


export function recurringPaymentSetupToRequester(
  description: string,
  amount: string,
  totalCycles: number,
  billingCycle: string,
  requestNumber: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Recurring Payment Set Up")}
    ${para(`Cycle 1 of your recurring payment has been processed. The remaining ${totalCycles - 1} cycle${totalCycles - 1 !== 1 ? "s" : ""} will be automatically tracked on the card statement.`)}
    ${detailBox([
      ["Request ID",       requestNumber],
      ["Description",      description],
      ["Amount per cycle", amount],
      ["Frequency",        billingCycle],
      ["Total cycles",     String(totalCycles)],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function recurringPaymentSetupToFD(
  requesterName: string,
  description: string,
  amount: string,
  totalCycles: number,
  billingCycle: string,
  financeTeamName: string,
  requestNumber: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Recurring Payment Set Up")}
    ${para(`<strong>${financeTeamName}</strong> completed Cycle 1 of ${totalCycles} for <strong>${requesterName}</strong>'s recurring payment. ${totalCycles - 1} remaining cycle${totalCycles - 1 !== 1 ? "s" : ""} have been automatically scheduled on the card statement.`)}
    ${detailBox([
      ["Request ID",       requestNumber],
      ["Requester",        requesterName],
      ["Description",      description],
      ["Amount per cycle", amount],
      ["Frequency",        billingCycle],
      ["Total cycles",     String(totalCycles)],
      ["Processed by",     financeTeamName],
    ])}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function recurringPaymentCancelledToFinanceTeam(
  description: string,
  completedCycles: number,
  totalCycles: number,
  reason: string,
  requestNumber: string,
  requestUrl: string
): string {
  const remaining = totalCycles - completedCycles;
  return layout(`
    ${heading("Recurring Payment Cancelled")}
    ${para(`The recurring payment below has been cancelled. No further payments should be processed.`)}
    ${detailBox([
      ["Request ID",         requestNumber],
      ["Description",        description],
      ["Cycles completed",   `${completedCycles} of ${totalCycles}`],
      ["Cycles cancelled",   String(remaining)],
      ["Reason",             reason],
    ])}
    ${para("The auto-scheduled balance entries for the remaining cycles have been removed from the card statement.")}
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function recurringCycleReminderEmail(
  financeTeamName: string,
  requesterName: string,
  description: string,
  amountStr: string,
  cycleNumber: number,
  totalCycles: number,
  billingCycle: string,
  requestNumber: string,
  requestUrl: string
): string {
  return layout(`
    ${heading(`Recurring Payment Due - Cycle ${cycleNumber} of ${totalCycles}`)}
    ${para(`This is a reminder that cycle ${cycleNumber} of ${totalCycles} is due for the recurring payment below.`)}
    ${detailBox([
      ["Request", requestNumber],
      ["Requester", requesterName],
      ["Description", description],
      ["Amount per cycle", amountStr],
      ["Frequency", billingCycle],
      ["Current cycle", `${cycleNumber} of ${totalCycles}`],
    ])}
    ${para(`Please process this payment and upload the receipt to advance to cycle ${cycleNumber + 1}.`)}
    ${ctaButton("Process Payment →", requestUrl)}
  `);
}

// ── Supplier Payment Voucher (SPV) templates ───────────────────────────────────

export function spvCreatedToFinanceTeam(
  requesterName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("New Supplier Payment Voucher - Verification Required")}
    ${para(`<strong>${requesterName}</strong> has submitted a new supplier payment voucher that requires your verification.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${ctaButton("Verify Voucher →", viewUrl)}
  `);
}

export function spvVerifiedToExec(
  execName: string,
  requesterName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Your Approval Required")}
    ${para(`Hi <strong>${execName}</strong>, a supplier payment voucher from <strong>${requesterName}</strong> has been verified by the Finance Team and is now awaiting your signature.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${ctaButton("Review and Sign →", viewUrl)}
  `);
}

export function spvApprovedToFD(
  requesterName: string,
  execName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Finance Director Signature Required")}
    ${para(`A supplier payment voucher from <strong>${requesterName}</strong> has been approved by <strong>${execName}</strong> and is now awaiting your signature.`)}
    ${detailBox([
      ["Voucher No.",  voucherNumber],
      ["Payee",        payeeName],
      ["Amount",       amount],
      ["Approved by",  execName],
    ])}
    ${ctaButton("Review and Sign →", viewUrl)}
  `);
}

// Sent to Finance Directors when a voucher's department routing skips Exec Review
// entirely (spvExecRoute === "FD") - Finance Team verification goes straight to FD
// signature with no CEO/COO approval step, so there is no "approved by" name to show.
export function spvVerifiedSkippedToFD(
  requesterName: string,
  voucherNumber: string,
  department: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Finance Director Signature Required")}
    ${para(`A supplier payment voucher from <strong>${requesterName}</strong> has been verified by the Finance Team. Its department routes directly to the Finance Director, skipping Executive Review, and it is now awaiting your signature.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Department", department],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${ctaButton("Review and Sign →", viewUrl)}
  `);
}

// Faculty Payments (Stage 3): sent to the CEO when the Head of Academics approves a Faculty
// Payment. Purely informational - the CEO is not a gate in this chain and no action is
// expected or possible from them at this stage. Distinct heading/copy from spvVerifiedToExec
// (a real action-required email) so the two are never confused.
export function spvFacultyHoaApprovedToCeo(
  ceoName: string,
  requesterName: string,
  hoaName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Faculty Payment Approved by Head of Academics")}
    ${para(`Hi <strong>${ceoName}</strong>, this is an informational update. A Faculty Payment from <strong>${requesterName}</strong> has been approved by the Head of Academics, <strong>${hoaName}</strong>, and is now proceeding to the Finance Director for final signature.`)}
    ${detailBox([
      ["Voucher No.",  voucherNumber],
      ["Payee",        payeeName],
      ["Amount",       amount],
      ["Approved by",  hoaName],
    ])}
    ${para(`No action is needed from you. This notification is for your awareness only.`)}
    ${ctaButton("View Voucher →", viewUrl)}
  `);
}

export function spvFDSignedToRequester(
  requesterName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Fully Authorised")}
    ${para(`Hi <strong>${requesterName}</strong>, your supplier payment voucher has been signed by all parties and is now pending payment processing.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${ctaButton("View Voucher →", viewUrl)}
  `);
}

export function spvFDSignedToFinanceTeam(
  requesterName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Ready for Payment")}
    ${para(`Supplier payment voucher from <strong>${requesterName}</strong> has been fully signed off and is ready for payment processing.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${para("The signed voucher PDF is attached to this email.")}
    ${ctaButton("Process Payment →", viewUrl)}
  `);
}

export function spvCompletedToRequester(
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Payment Completed")}
    ${para("Your supplier payment voucher has been processed and the payment is complete.")}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${ctaButton("View Voucher →", viewUrl)}
  `);
}

export function spvCompletedToFD(
  requesterName: string,
  ftName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Payment Completed")}
    ${para(`Supplier payment voucher from <strong>${requesterName}</strong> has been processed and completed by <strong>${ftName}</strong>.`)}
    ${detailBox([
      ["Voucher No.",  voucherNumber],
      ["Payee",        payeeName],
      ["Amount",       amount],
      ["Processed by", ftName],
    ])}
    ${ctaButton("View Voucher →", viewUrl)}
  `);
}

// Sent to the payee of any completed Supplier Payment Voucher (not just Faculty Payments -
// widened in a later stage; the name is historical), directly, not to any internal user.
// Deliberately plain and standalone: no link back into the app (the payee has no account
// here) and no CTA button - just the payment facts, with the proof-of-payment receipt
// attached by the caller. Only sent when the request has a payeeEmail on file - see the
// guard at the completeVoucherPayment call site.
export function spvFacultyPaymentCompletedToPayee(
  payeeName: string,
  description: string,
  amount: string,
): string {
  return layout(`
    ${heading("Payment Completed")}
    ${para("Your payment has been processed and completed. Please find the payment receipt attached.")}
    ${detailBox([
      ["Payee",       payeeName],
      ["Description", description],
      ["Amount",      amount],
    ])}
  `);
}

export function spvRejectedToRequester(
  voucherNumber: string,
  payeeName: string,
  rejectorName: string,
  reason: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher - Rejected")}
    ${para(`Your supplier payment voucher has been rejected by <strong>${rejectorName}</strong>.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Rejected by", rejectorName],
      ["Reason",      reason],
    ])}
    ${ctaButton("View Voucher →", viewUrl)}
  `);
}

export function spvChangesRequestedToRequester(
  voucherNumber: string,
  payeeName: string,
  approverName: string,
  approverRole: string,
  reason: string,
  viewUrl: string,
): string {
  const roleLabel = humanRole(approverRole);
  return layout(`
    ${heading("Changes Requested on Your Supplier Payment Voucher")}
    ${para(`<strong>${approverName}</strong> (${roleLabel}) has reviewed your supplier payment voucher and is requesting changes before it can proceed.`)}
    ${detailBox([
      ["Voucher No.",  voucherNumber],
      ["Payee",        payeeName],
      ["Reviewed by",  `${approverName} - ${roleLabel}`],
      ["Reason",       reason],
    ])}
    ${para("Please edit your voucher to address the feedback and resubmit.")}
    ${ctaButton("Edit and Resubmit →", viewUrl)}
  `);
}

export function spvResubmittedToFinanceTeam(
  requesterName: string,
  voucherNumber: string,
  payeeName: string,
  amount: string,
  viewUrl: string,
): string {
  return layout(`
    ${heading("Supplier Payment Voucher Resubmitted - Verification Required")}
    ${para(`<strong>${requesterName}</strong> has updated and resubmitted a supplier payment voucher. It is now ready for re-verification.`)}
    ${detailBox([
      ["Voucher No.", voucherNumber],
      ["Payee",      payeeName],
      ["Amount",     amount],
    ])}
    ${ctaButton("Verify Voucher →", viewUrl)}
  `);
}
