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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
  return layout(`
    ${heading(`New ${label} - Your Approval Required`)}
    ${para(`<strong>${requesterName}</strong> has submitted an expense ${isReimbursement ? "reimbursement" : "payment request"} that requires your approval.`)}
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
  return layout(`
    ${heading(`New ${label} - Finance Director Approval Required`)}
    ${para(`<strong>${requesterName}</strong> has submitted an expense ${isReimbursement ? "reimbursement" : "payment request"} (Line Manager stage bypassed - requester is a Line Manager).`)}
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
  const ctaLabel = isReimbursement ? "Process Reimbursement →" : "Process Payment →";
  return layout(`
    ${heading(`${label} Assigned to You`)}
    ${para(`An expense ${isReimbursement ? "reimbursement" : "payment request"} from <strong>${requesterName}</strong> has been approved by the Finance Director and assigned to you for processing.`)}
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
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
  receiptUrl: string,
  requestNumber: string,
  requestUrl: string,
  isReimbursement?: boolean
): string {
  const fullReceiptUrl = receiptUrl && (receiptUrl.startsWith("http")
    ? receiptUrl
    : `${process.env.NEXT_PUBLIC_APP_URL ?? ""}${receiptUrl}`);

  const receiptLink = fullReceiptUrl
    ? `<p style="margin:0 0 16px;font-size:14px;color:#475569;">
        <a href="${fullReceiptUrl}" style="color:${BRAND_COLOR};font-weight:500;">Download Receipt →</a>
      </p>`
    : "";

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
    ${receiptLink}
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
    ${para(`An expense ${isReimbursement ? "reimbursement" : "payment request"} from <strong>${requesterName}</strong> has been ${isReimbursement ? "processed" : "completed"} by <strong>${financeTeamName}</strong>.`)}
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
  return layout(`
    ${heading(`${label} - Your Executive Approval Required`)}
    ${para(`An expense ${isReimbursement ? "reimbursement" : "payment request"} from <strong>${requesterName}</strong> has been approved by the Line Manager and is now awaiting your executive sign-off.`)}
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
  return layout(`
    ${heading(`${label} Approved by Executive - Your Review Required`)}
    ${para(`An expense ${isReimbursement ? "reimbursement" : "payment request"} from <strong>${requesterName}</strong> has been approved by <strong>${execName}</strong> and is now awaiting your review.`)}
    ${detailBox([
      ["Request ID", requestNumber],
      ["Description", description],
      ["Amount", amount],
      ["Approved by", execName],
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
  const label = isReimbursement ? "Expense Reimbursement" : "Payment Request";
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

export function accountActivated(
  userName: string,
  userEmail: string,
  loginUrl: string,
  role: string
): string {
  const roleLabel = humanRole(role);
  return layout(`
    ${heading("Your Account Has Been Activated")}
    ${para("Your Payment Approvals account has been activated. You can now sign in and start using the system.")}
    ${detailBox([
      ["Name",  userName],
      ["Email", userEmail],
      ["Role",  roleLabel],
    ])}
    ${para("If you have any questions, please contact your system administrator.")}
    ${ctaButton("Sign In Now →", loginUrl)}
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
    ${heading(`Changes Requested on Your ${isReimbursement ? "Expense Reimbursement" : "Payment Request"}`)}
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
    ${heading(`${isReimbursement ? "Expense Reimbursement" : "Payment Request"} Resubmitted - Your Review Required`)}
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

export function newUserPendingToAdmin(
  userName: string,
  userEmail: string,
  activationUrl: string
): string {
  return layout(`
    ${heading("New User Pending Activation")}
    ${para("A new user has signed in for the first time and is awaiting account activation.")}
    ${detailBox([
      ["Name", userName],
      ["Email", userEmail],
    ])}
    ${para("Please review and activate this account in the User Management panel.")}
    ${ctaButton("Activate User →", activationUrl)}
  `);
}

export function recurringPaymentSetupToRequester(
  description: string,
  amount: string,
  totalCycles: number,
  billingCycle: string,
  receiptUrl: string,
  requestNumber: string,
  requestUrl: string
): string {
  const fullReceiptUrl = receiptUrl && (receiptUrl.startsWith("http")
    ? receiptUrl
    : `${process.env.NEXT_PUBLIC_APP_URL ?? ""}${receiptUrl}`);
  const receiptLink = fullReceiptUrl
    ? `<p style="margin:0 0 16px;font-size:14px;color:#475569;">
        <a href="${fullReceiptUrl}" style="color:${BRAND_COLOR};font-weight:500;">Download Cycle 1 Receipt →</a>
      </p>`
    : "";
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
    ${receiptLink}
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
    ${para(`The recurring payment below has been cancelled by the Finance Director. No further payments should be processed.`)}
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
