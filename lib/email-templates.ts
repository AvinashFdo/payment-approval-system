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
                <td style="width:36px;height:36px;background:rgba(255,255,255,0.2);border-radius:8px;text-align:center;vertical-align:middle;">
                  <span style="color:#fff;font-size:18px;font-weight:bold;">₿</span>
                </td>
                <td style="padding-left:12px;">
                  <span style="color:#ffffff;font-size:15px;font-weight:600;letter-spacing:0.3px;">PMS - Payment Management</span>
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
              This is an automated notification from Payment Management System.<br>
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("New Payment Request — Your Approval Required")}
    ${para(`<strong>${requesterName}</strong> has submitted a payment request that requires your approval.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("New Payment Request — Finance Director Approval Required")}
    ${para(`<strong>${requesterName}</strong> has submitted a payment request (Line Manager stage bypassed — requester is a Line Manager).`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
      ["Description", description],
      ["Amount", amount],
    ])}
    ${ctaButton("Review Request →", requestUrl)}
  `);
}

export function lmApprovedToFD(
  requesterName: string,
  lmName: string,
  description: string,
  amount: string,
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Payment Request Approved by Line Manager")}
    ${para(`A payment request from <strong>${requesterName}</strong> has been approved by <strong>${lmName}</strong> and is now awaiting your review.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
      ["Description", description],
      ["Amount", amount],
      ["Approved by", lmName],
    ])}
    ${ctaButton("Review & Approve →", requestUrl)}
  `);
}

export function lmRejectedToRequester(
  description: string,
  lmName: string,
  comment: string | null,
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Your Payment Request Was Rejected")}
    ${para(`Your payment request has been rejected by your Line Manager, <strong>${lmName}</strong>.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Payment Request Assigned to You")}
    ${para(`A payment request from <strong>${requesterName}</strong> has been approved by the Finance Director and assigned to you for processing.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
      ["Description", description],
      ["Amount", amount],
      ["Assigned to", assigneeName],
    ])}
    ${ctaButton("Process Payment →", requestUrl)}
  `);
}

export function fdRejectedToRequester(
  description: string,
  fdName: string,
  comment: string | null,
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Your Payment Request Was Rejected")}
    ${para(`Your payment request has been rejected by the Finance Director, <strong>${fdName}</strong>.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  requestId: string,
  requestUrl: string
): string {
  const fullReceiptUrl = receiptUrl.startsWith("http")
    ? receiptUrl
    : `${process.env.NEXT_PUBLIC_APP_URL ?? ""}${receiptUrl}`;

  return layout(`
    ${heading("Your Payment Has Been Processed")}
    ${para("Great news — your payment request has been processed and marked as complete.")}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
      ["Description", description],
      ["Amount", amount],
    ])}
    <p style="margin:0 0 16px;font-size:14px;color:#475569;">
      <a href="${fullReceiptUrl}" style="color:${BRAND_COLOR};font-weight:500;">Download Receipt →</a>
    </p>
    ${ctaButton("View Request →", requestUrl)}
  `);
}

export function paymentCompletedToFD(
  requesterName: string,
  description: string,
  amount: string,
  financeTeamName: string,
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Payment Completed")}
    ${para(`A payment request from <strong>${requesterName}</strong> has been completed by <strong>${financeTeamName}</strong>.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Payment Request — Your Executive Approval Required")}
    ${para(`A payment request from <strong>${requesterName}</strong> has been approved by the Line Manager and is now awaiting your executive sign-off.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Payment Request Approved by Executive — Your Review Required")}
    ${para(`A payment request from <strong>${requesterName}</strong> has been approved by <strong>${execName}</strong> and is now awaiting your review.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Your Payment Request Was Rejected")}
    ${para(`Your payment request has been rejected by <strong>${execName}</strong>.`)}
    ${detailBox([
      ["Request ID", `#${requestId.slice(-8).toUpperCase()}`],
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
  const roleLabel = role.replace(/_/g, " ");
  return layout(`
    ${heading("Your Account Has Been Activated")}
    ${para("Your Payment Management System account has been activated. You can now sign in and start using the system.")}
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
  requestId: string,
  requestUrl: string
): string {
  const roleLabel = approverRole.replace(/_/g, " ");
  return layout(`
    ${heading("Changes Requested on Your Payment Request")}
    ${para(`<strong>${approverName}</strong> (${roleLabel}) has reviewed your payment request and is requesting changes before it can proceed.`)}
    ${detailBox([
      ["Request ID",    `#${requestId.slice(-8).toUpperCase()}`],
      ["Description",   description],
      ["Reviewed by",   `${approverName} — ${roleLabel}`],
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
  requestId: string,
  requestUrl: string
): string {
  return layout(`
    ${heading("Payment Request Resubmitted — Your Review Required")}
    ${para(`<strong>${requesterName}</strong> has updated and resubmitted their payment request following your change request. It is now ready for your review.`)}
    ${detailBox([
      ["Request ID",   `#${requestId.slice(-8).toUpperCase()}`],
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
