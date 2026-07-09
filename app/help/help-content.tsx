"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Info } from "lucide-react";
import type { Role } from "@prisma/client";
import { STATUS_COLOR, STATUS_LABEL } from "@/lib/format";
import { DEPARTMENTS } from "@/lib/constants/departments";

// ── Role label map ────────────────────────────────────────────────────────────

const ROLE_LABEL: Record<Role, string> = {
  EMPLOYEE:         "Employee",
  LINE_MANAGER:     "Line Manager",
  FINANCE_DIRECTOR: "Finance Director",
  FINANCE_TEAM:     "Finance Team",
  ADMIN:            "Admin",
  CHAIRMAN:         "Managing Director",
  CEO:              "CEO",
  COO:              "COO",
};

// ── Shared small components ───────────────────────────────────────────────────

function InfoBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3 flex gap-2 text-indigo-700 text-sm my-3">
      <Info className="h-4 w-4 shrink-0 mt-0.5" />
      <span>{children}</span>
    </div>
  );
}

function SectionHeader({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-base font-semibold text-indigo-700 mb-2 mt-6 first:mt-0">{children}</h3>
  );
}

function TabBody({ children }: { children: React.ReactNode }) {
  return <div className="text-sm text-gray-700 space-y-1 leading-relaxed">{children}</div>;
}

function StatusPill({ status }: { status: keyof typeof STATUS_LABEL }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

// ── Approval flow diagram ─────────────────────────────────────────────────────

function ApprovalFlow() {
  const stages = [
    { label: "You",            sub: "Requester",     color: "bg-slate-100 border-slate-300 text-slate-700" },
    { label: "Line Manager",   sub: "Reviews & approves", color: "bg-amber-50 border-amber-300 text-amber-800" },
    { label: "Executive",      sub: "CEO / COO / Managing Director", color: "bg-orange-50 border-orange-300 text-orange-800" },
    { label: "Finance Director", sub: "Final approval", color: "bg-purple-50 border-purple-300 text-purple-800" },
    { label: "Finance Team",   sub: "Processes payment", color: "bg-blue-50 border-blue-300 text-blue-800" },
    { label: "Completed",      sub: "Payment done",   color: "bg-green-50 border-green-300 text-green-800" },
  ];

  return (
    <div className="my-4 overflow-x-auto pb-2">
      <div className="flex items-center gap-1 min-w-max">
        {stages.map((s, i) => (
          <div key={s.label} className="flex items-center gap-1">
            <div className={`border rounded-lg px-3 py-2 text-center min-w-[96px] ${s.color}`}>
              <p className="text-xs font-semibold">{s.label}</p>
              <p className="text-[10px] opacity-70 mt-0.5 leading-tight">{s.sub}</p>
            </div>
            {i < stages.length - 1 && (
              <span className="text-gray-400 font-bold text-lg leading-none">→</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Reusable tab content blocks ───────────────────────────────────────────────

function StatusReferenceList() {
  const statuses: (keyof typeof STATUS_LABEL)[] = [
    "LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW",
    "PENDING_PAYMENT", "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED",
  ];
  const descriptions: Record<string, string> = {
    LM_REVIEW:         "Your Line Manager needs to review and approve your request.",
    EXEC_REVIEW:       "An Executive (CEO, COO, or Managing Director) is reviewing your request.",
    FD_REVIEW:         "The Finance Director is reviewing your request.",
    PENDING_PAYMENT:   "Approved -the Finance Team is processing your payment.",
    COMPLETED:         "Payment has been made. No further action needed.",
    REJECTED:          "Your request was rejected. Check the approval comments for the reason.",
    WITHDRAWN:         "You withdrew this request. It is now closed.",
    CHANGES_REQUESTED: "An approver has asked you to update the request before it can continue.",
  };
  return (
    <ul className="space-y-2 mt-2">
      {statuses.map((s) => (
        <li key={s} className="flex flex-wrap items-start gap-2">
          <StatusPill status={s} />
          <span className="text-gray-600 text-xs leading-5">{descriptions[s]}</span>
        </li>
      ))}
    </ul>
  );
}

function CreditCardsContent() {
  return (
    <TabBody>
      <SectionHeader>Adding a New Credit Card</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Go to <strong>Credit Cards</strong> in the sidebar.</li>
        <li>Click <strong>Add Card</strong>.</li>
        <li>Enter the last 4 digits, cardholder name, expiry month/year, and currency (e.g. USD, LKR, AED).</li>
        <li>Save -the card is now available for FD to select when approving requests.</li>
      </ol>

      <SectionHeader>Setting the Monthly Credit Limit (Opening Balance)</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Open the card&apos;s statement page.</li>
        <li>Click <strong>Set Credit Limit → Opening Balance</strong>.</li>
        <li>Enter the credit limit for the month and save.</li>
      </ol>
      <InfoBox>Set the opening balance at the start of each statement period. The remaining balance is calculated automatically as payments are processed.</InfoBox>

      <SectionHeader>Adding a Limit Increase Mid-Month</SectionHeader>
      <p>If the bank increases the card&apos;s limit during the month, add a <strong>Limit Increase</strong> entry. This adds to the available balance.</p>

      <SectionHeader>Recording a Bank Repayment</SectionHeader>
      <p>When a repayment is made to the bank, add a <strong>Bank Repayment</strong> entry. This reduces the outstanding balance shown on the statement.</p>

      <SectionHeader>Deactivating a Card</SectionHeader>
      <p>Open the card, go to card settings, and toggle it inactive. Inactive cards will not appear in the FD approval dropdown.</p>

      <SectionHeader>Viewing the Monthly Statement</SectionHeader>
      <p>Click on a card to open its statement. Use the month/year selector to navigate between periods. The statement shows each transaction with running balance.</p>

      <SectionHeader>Exporting as PDF</SectionHeader>
      <p>Click the <strong>Export PDF</strong> button on the statement page. The PDF includes all entries, running balance, and a footnote for any adjusted true values.</p>
    </TabBody>
  );
}

function BudgetSourcesContent() {
  return (
    <TabBody>
      <SectionHeader>Adding a New Budget Source</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Go to <strong>Budget Sources</strong> in the sidebar.</li>
        <li>Click <strong>Add Budget Source</strong>.</li>
        <li>Enter a name and optional description.</li>
        <li>Save -it immediately appears in the requester&apos;s form dropdown.</li>
      </ol>

      <SectionHeader>Deactivating / Reactivating</SectionHeader>
      <p>To remove a budget source from the dropdown without deleting its history, deactivate it. Deactivated sources no longer appear for new requests but remain linked to historical ones.</p>
      <InfoBox>Budget sources are global -they are visible to requesters from both NEXT Education Group and NEXT Campus.</InfoBox>
    </TabBody>
  );
}

// ── Employee tab content ──────────────────────────────────────────────────────

function EmployeeGettingStarted() {
  return (
    <TabBody>
      <SectionHeader>What is Payment Approvals?</SectionHeader>
      <p>Payment Approvals is an internal tool for submitting and tracking organisational payment requests. All credit card payments made on behalf of the organisation are processed through this system to ensure proper authorisation and an audit trail.</p>

      <SectionHeader>Your Account and Profile</SectionHeader>
      <p>You log in with your Microsoft 365 account. Your profile (name, department, company, and Line Manager) is set by the Admin team. If any of your profile details are incorrect, contact the IT Executive.</p>
      <InfoBox>You cannot edit your own department or Line Manager -these are controlled by the Admin team to ensure the correct approval chain is followed.</InfoBox>

      <SectionHeader>The Approval Process</SectionHeader>
      <p>Every payment request you submit goes through a structured approval chain before payment is made:</p>
      <ApprovalFlow />
      <p className="text-xs text-gray-500 mt-1">
        Note: If your Line Manager is also the Finance Director, the LM and Executive stages are skipped and your request goes directly to the Finance Director.
      </p>
    </TabBody>
  );
}

function EmployeeSubmitRequest() {
  return (
    <TabBody>
      <SectionHeader>How to Submit a Payment Request</SectionHeader>
      <ol className="list-decimal list-inside space-y-2 pl-1">
        <li>Click <strong>New Request</strong> in the sidebar.</li>
        <li>Your department and Line Manager are pre-filled from your profile (read-only).</li>
        <li>Fill in all required fields (see below).</li>
        <li>Attach any supporting documents (quotation, invoice, etc.) if available.</li>
        <li>Click <strong>Submit Request</strong>.</li>
      </ol>

      <SectionHeader>Required Fields Explained</SectionHeader>
      <ul className="space-y-2 pl-1">
        <li><strong>Vendor / Supplier</strong> -The name of the company or person you are paying.</li>
        <li><strong>Description</strong> -What the payment is for (e.g. &quot;Adobe Creative Cloud annual subscription&quot;).</li>
        <li><strong>Amount &amp; Currency</strong> -The exact amount and currency of the payment.</li>
        <li><strong>Billing Cycle</strong> -One-time, monthly, annually, etc.</li>
        <li><strong>Needed By Date</strong> -When the payment must be made by.</li>
        <li><strong>Business Justification</strong> -Why this payment is necessary for the organisation.</li>
        <li><strong>Budget Source</strong> -Select the budget this spend falls under. If none apply, select <em>Other</em> and fill in the justification field that appears.</li>
      </ul>

      <SectionHeader>Attaching Documents</SectionHeader>
      <p>You can attach a quotation or invoice to support your request. Attachments help approvers make faster decisions and are required for some payment types.</p>

      <SectionHeader>What Happens After You Submit</SectionHeader>
      <p>Your request moves to <StatusPill status="LM_REVIEW" /> and your Line Manager is notified by email. You will receive email and in-app notifications at each stage of the approval process.</p>
    </TabBody>
  );
}

function RequestTypesContent() {
  return (
    <TabBody>
      <SectionHeader>Two Types of Request</SectionHeader>
      <p>When creating a new request, you first select which type applies to your situation:</p>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3">
          <p className="font-semibold text-indigo-800 text-sm mb-1">💳 Payment Request</p>
          <p className="text-xs text-indigo-700 leading-relaxed">For future payments the organisation needs to make -software subscriptions, vendor invoices, supplier payments, etc. The Finance Team pays the vendor directly using the credit card.</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="font-semibold text-amber-800 text-sm mb-1">🧾 Expense Reimbursement</p>
          <p className="text-xs text-amber-700 leading-relaxed">For expenses you have already paid out of your own pocket and need to be reimbursed. You upload your receipt at submission time so approvers can verify the amount.</p>
        </div>
      </div>

      <SectionHeader>When to Use Each Type</SectionHeader>
      <ul className="space-y-2 pl-1">
        <li><strong>Payment Request</strong> - Use this when you want the Finance Team to make a payment to a vendor on behalf of the organisation. The payment has not yet been made.</li>
        <li><strong>Expense Reimbursement</strong> - Use this when you have already paid for something yourself (e.g. a taxi, office supplies, a business lunch) and need to be paid back. You must upload the receipt at the time of submission.</li>
      </ul>

      <SectionHeader>Fields for Expense Reimbursements</SectionHeader>
      <p>Reimbursement requests have a simplified form compared to payment requests:</p>
      <ul className="space-y-1.5 pl-1">
        <li><strong>Expense Description</strong> - What you paid for (e.g. &quot;Taxi to client meeting&quot;).</li>
        <li><strong>Expense Date</strong> - The date you incurred the expense (when you paid).</li>
        <li><strong>Amount &amp; Currency</strong> - The exact amount you paid.</li>
        <li><strong>Receipt</strong> - Upload the receipt or bank statement showing the payment. This is required and will be visible to all approvers.</li>
      </ul>
      <InfoBox>Reimbursement requests do not require a Vendor, Business Justification, or Budget Source. The credit card is not charged - Finance processes the reimbursement as a bank transfer to you.</InfoBox>

      <SectionHeader>Approval Process</SectionHeader>
      <p>Both request types go through the same approval chain (LM → Executive → Finance Director → Finance Team). The difference is at the final step: instead of uploading a vendor receipt, Finance confirms that the bank transfer to you has been made.</p>
    </TabBody>
  );
}

function EmployeeTrackRequests() {
  return (
    <TabBody>
      <SectionHeader>How to View Your Requests</SectionHeader>
      <p>Click <strong>My Requests</strong> in the sidebar. All requests you have submitted are listed here, sorted by most recent first. Use the search bar or status filter to find specific requests.</p>

      <SectionHeader>Understanding Status Badges</SectionHeader>
      <StatusReferenceList />

    </TabBody>
  );
}

function EmployeeChangesRequested() {
  return (
    <TabBody>
      <SectionHeader>What &quot;Changes Requested&quot; Means</SectionHeader>
      <p>An approver has reviewed your request and needs you to update it before they can approve it. This is not a rejection -your request can still be approved after you make the changes.</p>
      <InfoBox>Your request ID (REQ-YYYY-NNNN) stays the same after editing and resubmitting. The approval history is also preserved.</InfoBox>

      <SectionHeader>Finding the Approver&apos;s Comment</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Go to <strong>My Requests</strong> and open the request showing <StatusPill status="CHANGES_REQUESTED" />.</li>
        <li>Scroll down to the <strong>Approval Timeline</strong> section.</li>
        <li>The most recent entry will show the approver&apos;s name and their comment explaining what needs to be changed.</li>
      </ol>

      <SectionHeader>How to Edit and Resubmit</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>On the request detail page, click the <strong>Edit &amp; Resubmit</strong> button.</li>
        <li>Make the required changes to the form fields.</li>
        <li>Click <strong>Resubmit</strong>.</li>
      </ol>

      <SectionHeader>What Happens After Resubmission</SectionHeader>
      <p>Your request goes back to the approver who requested changes - it does not restart from the beginning. If the Line Manager requested changes, it returns to them. If the Finance Director requested changes, it goes directly back to the Finance Director.</p>
    </TabBody>
  );
}

function EmployeeWithdraw() {
  return (
    <TabBody>
      <SectionHeader>When You Can Withdraw</SectionHeader>
      <p>You can withdraw a request while it is in any of these stages:</p>
      <ul className="list-disc list-inside space-y-1 pl-1 mt-1">
        <li><StatusPill status="LM_REVIEW" /></li>
        <li><StatusPill status="EXEC_REVIEW" /></li>
        <li><StatusPill status="FD_REVIEW" /></li>
      </ul>
      <p className="mt-2">You <strong>cannot</strong> withdraw once the request reaches <StatusPill status="PENDING_PAYMENT" />, or is already <StatusPill status="COMPLETED" />, or <StatusPill status="REJECTED" /></p>
      <InfoBox>Withdrawn requests are permanently closed and cannot be reactivated. If you still need the payment, submit a new request.</InfoBox>

      <SectionHeader>How to Withdraw</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Open the request from <strong>My Requests</strong>.</li>
        <li>Click the <strong>Withdraw Request</strong> button at the bottom of the page.</li>
        <li>Confirm the withdrawal in the dialog that appears.</li>
      </ol>
      <p>The request status changes to <StatusPill status="WITHDRAWN" /> and no further action is possible.</p>
    </TabBody>
  );
}

// ── Line Manager tab content ──────────────────────────────────────────────────

function LMReviewRequests() {
  return (
    <TabBody>
      <SectionHeader>Finding Requests Waiting for Your Approval</SectionHeader>
      <p>Go to <strong>Approvals</strong> in the sidebar. All requests pending your review are listed here. You will also receive an email notification when a new request is ready for your approval.</p>

      <SectionHeader>Reviewing Request Details</SectionHeader>
      <p>Click on a request to open the full detail view. Review:</p>
      <ul className="list-disc list-inside space-y-1 pl-1">
        <li>The payment description, vendor, amount, and currency</li>
        <li>The business justification provided by the requester</li>
        <li>The budget source selected</li>
        <li>Any attachments (quotations or invoices)</li>
      </ul>

      <SectionHeader>How to Approve</SectionHeader>
      <p>The executive approver is <strong>automatically determined</strong> by the requester&apos;s department - you do not need to select one manually. Before approving, you will see the executive the request will be forwarded to displayed as a read-only field.</p>
      <p className="mt-2">Click <strong>Approve</strong>. The request moves to <StatusPill status="EXEC_REVIEW" /> and the assigned Executive is notified automatically.</p>
      <InfoBox>If the executive approver field shows an error (e.g. &quot;No active CEO found&quot;), contact the Admin to ensure the correct executive account is set up and active before approving.</InfoBox>

      <SectionHeader>How to Reject</SectionHeader>
      <p>Click <strong>Reject</strong>. A comment is required -explain clearly why the request cannot be approved. The requester will be notified with your comment.</p>

      <SectionHeader>How to Request Changes</SectionHeader>
      <p>Click <strong>Request Changes</strong>. Enter a comment explaining exactly what the requester needs to update. The request moves to <StatusPill status="CHANGES_REQUESTED" /> and the requester is notified. When they resubmit, the request comes back to you.</p>
      <InfoBox>Always write a clear, actionable comment when requesting changes so the requester knows exactly what to fix.</InfoBox>
    </TabBody>
  );
}

function LMTeamManagement() {
  return (
    <TabBody>
      <SectionHeader>Viewing Your Team&apos;s Requests</SectionHeader>
      <p>Go to <strong>Team Requests</strong> in the sidebar to see all requests submitted by members of your team, regardless of status. This gives you a full picture of your team&apos;s payment activity.</p>

      <SectionHeader>Your Responsibility in the Approval Chain</SectionHeader>
      <p>As Line Manager, you are the <strong>first checkpoint</strong> in the approval process. Your responsibilities are:</p>
      <ul className="list-disc list-inside space-y-1.5 pl-1">
        <li>Reviewing that requests are legitimate business expenses</li>
        <li>Verifying the business justification is adequate</li>
        <li>Checking that the correct budget source has been selected</li>
        <li>Responding promptly - delayed approvals hold up the payment process</li>
      </ul>
    </TabBody>
  );
}

// ── Finance Director tab content ─────────────────────────────────────────────

function FDApprovals() {
  return (
    <TabBody>
      <SectionHeader>Finding Requests Awaiting Your Approval</SectionHeader>
      <p>Go to <strong>Approvals</strong> in the sidebar. All requests in FD Review are listed. You will also receive an email when a request is ready for your review.</p>

      <SectionHeader>Reviewing the Request</SectionHeader>
      <p>Open a request to see the full detail including vendor, amount, business justification, budget source, attachments, and the full approval history (LM and Executive decisions with comments).</p>

      <SectionHeader>Selecting the Payment Credit Card</SectionHeader>
      <p>Before approving, you must select which credit card this payment will be charged to. This is <strong>required</strong> -you cannot approve without selecting a card. The selected card&apos;s balance will be updated automatically when you approve the request.</p>
      <InfoBox>Only active credit cards appear in the dropdown. If a card is missing, check that it is active on the Credit Cards page.</InfoBox>

      <SectionHeader>Assigning a Finance Team Member</SectionHeader>
      <p>You must also assign a Finance Team member who will process the payment. They will receive an email notification and the request will appear in their payment queue.</p>

      <SectionHeader>How to Approve</SectionHeader>
      <p>Select the credit card and Finance Team member, then click <strong>Approve</strong>. The request moves to <StatusPill status="PENDING_PAYMENT" /> and the assigned Finance Team member is notified.</p>

      <SectionHeader>How to Reject</SectionHeader>
      <p>Click <strong>Reject</strong>. A comment is required explaining the reason. The requester and their Line Manager are notified.</p>

      <SectionHeader>How to Request Changes</SectionHeader>
      <p>Click <strong>Request Changes</strong> and enter your comment. The request moves to <StatusPill status="CHANGES_REQUESTED" /> and the requester is notified. When they resubmit, it returns directly to FD Review.</p>

      <SectionHeader>Supplier Payment Vouchers - Your Role</SectionHeader>
      <p>Supplier Payment Vouchers also appear in your Approvals queue at the <StatusPill status="SPV_AWAITING_FD" /> stage. Instead of a standard approval form, you will see the full voucher with the Finance Team and Executive signatures already in place. Add your <strong>Authorised By</strong> signature to complete the authorisation chain.</p>
      <p className="mt-2">Once you sign, a PDF of the fully signed voucher is generated and emailed to the Finance Team for payment processing. The voucher moves to <StatusPill status="PENDING_PAYMENT" />.</p>
    </TabBody>
  );
}

function FDOwnRequests() {
  return (
    <TabBody>
      <SectionHeader>Finance Director Requests Skip Approval Stages</SectionHeader>
      <p>When you submit a payment request, it <strong>bypasses the LM, Executive, and FD Review stages entirely</strong> and goes directly to <StatusPill status="PENDING_PAYMENT" />. The Finance Team is notified immediately.</p>
      <InfoBox>This is by design -as Finance Director, you are the final approver for all other requests, so your own requests are treated as pre-approved.</InfoBox>

      <SectionHeader>How to Submit Your Own Request</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Click <strong>New Request</strong> in the sidebar.</li>
        <li>Fill in all the standard fields (vendor, description, amount, budget source, etc.).</li>
        <li>As Finance Director, you will also see fields to select the <strong>Credit Card</strong> and <strong>Finance Team member</strong> directly on the submission form.</li>
        <li>Click <strong>Submit Request</strong> -the Finance Team is notified immediately.</li>
      </ol>
    </TabBody>
  );
}

// ── Finance Team tab content ──────────────────────────────────────────────────

function FTQueue() {
  return (
    <TabBody>
      <SectionHeader>How to Find Payments Assigned to You</SectionHeader>
      <p>Go to <strong>Payments</strong> in the sidebar. This shows all requests currently in <StatusPill status="PENDING_PAYMENT" /> status assigned to your company. Standard payment requests and Supplier Payment Vouchers both appear here. You will also receive an email notification when a new payment is assigned.</p>

      <SectionHeader>Understanding the Payment Queue</SectionHeader>
      <p>Each entry in the queue shows:</p>
      <ul className="list-disc list-inside space-y-1 pl-1">
        <li>Request number, vendor/payee, and description</li>
        <li>The payment amount and currency</li>
        <li>The credit card assigned (for standard requests)</li>
        <li>The date the request was approved</li>
      </ul>
      <InfoBox>Payments are not sorted by any particular priority by default. Use the &quot;Needed By&quot; date on the request detail to prioritise urgent payments.</InfoBox>

      <SectionHeader>Supplier Payment Vouchers in the Queue</SectionHeader>
      <p>Supplier Payment Vouchers (SPVs) appear separately with a teal <strong>Supplier Payment Voucher</strong> badge. Clicking an SPV opens the voucher process page where you upload proof of payment and confirm the payment method details.</p>
    </TabBody>
  );
}

function FTProcess() {
  return (
    <TabBody>
      <SectionHeader>Viewing Payment Details</SectionHeader>
      <p>Click on a payment to open the full detail view. Review the vendor, amount, currency, assigned credit card, and business justification before processing.</p>

      <SectionHeader>Uploading the Receipt</SectionHeader>
      <p>A receipt <strong>must</strong> be uploaded before you can mark a payment as complete.</p>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Click <strong>Upload Receipt</strong>.</li>
        <li>Select the receipt file from your computer.</li>
        <li>Supported formats: PDF, JPG, PNG. Maximum file size: 10 MB.</li>
        <li>The file uploads immediately and is attached to the request.</li>
      </ol>
      <InfoBox>The receipt is the primary audit document for this payment. Always upload the actual bank/card receipt or supplier invoice, not an internal document.</InfoBox>

      <SectionHeader>Adding Payment Notes</SectionHeader>
      <p>You can optionally add a note (e.g. &quot;Paid via card ending 4521 on 20 May&quot;) before marking complete.</p>

      <SectionHeader>Marking as Complete</SectionHeader>
      <p>Once the receipt is uploaded, click <strong>Mark as Completed</strong>. The request moves to <StatusPill status="COMPLETED" />, the requester and Finance Director are notified by email.</p>
    </TabBody>
  );
}

function FTAdjustValues() {
  return (
    <TabBody>
      <SectionHeader>Why Adjustments Are Needed</SectionHeader>
      <p>When the Finance Director approves a request, the system records the payment amount using the exchange rate at that exact moment. However, the actual charge on the bank statement may differ slightly due to rate fluctuations or bank fees. The &quot;Edit True Value&quot; feature lets you correct the recorded amount to match the bank statement exactly.</p>
      <InfoBox>Adjustments do not change the original request -they only update the card balance entry to reflect the actual debit shown on the bank statement.</InfoBox>

      <SectionHeader>How to Find the Edit Icon</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Go to <strong>Credit Cards</strong> in the sidebar.</li>
        <li>Open the card used for the payment.</li>
        <li>Find the PAYMENT entry in the statement for the relevant request.</li>
        <li>Click the <strong>pencil icon</strong> next to the entry amount.</li>
      </ol>

      <SectionHeader>Entering the True Value</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>A modal opens showing the current recorded amount.</li>
        <li>Enter the actual amount from the bank statement.</li>
        <li>Click <strong>Save Adjustment</strong>.</li>
      </ol>

      <SectionHeader>What Gets Recorded</SectionHeader>
      <p>The system records the adjusted amount, your name, and the date of adjustment. On the statement, the original amount is shown with a strikethrough and the adjusted amount is displayed. The PDF export includes a footnote listing all adjustments.</p>
    </TabBody>
  );
}

function FTSupplierVouchers() {
  return (
    <TabBody>
      <SectionHeader>What is a Supplier Payment Voucher?</SectionHeader>
      <p>A Supplier Payment Voucher (SPV) is an internal authorisation document used to pay a supplier or vendor directly - via cash, bank transfer, cheque, or petty cash. Unlike standard payment requests, SPVs are created and processed entirely by the Finance Team and require three signatures before payment can be made.</p>

      <SectionHeader>SPV Approval Flow</SectionHeader>
      <div className="my-4 overflow-x-auto pb-2">
        <div className="flex items-center gap-1 min-w-max">
          {[
            { label: "Finance Team", sub: "Prepares & submits", color: "bg-teal-50 border-teal-300 text-teal-800" },
            { label: "Finance Team", sub: "Verifies & signs", color: "bg-teal-50 border-teal-300 text-teal-800" },
            { label: "Executive", sub: "Approves & signs", color: "bg-orange-50 border-orange-300 text-orange-800" },
            { label: "Finance Director", sub: "Authorises & signs", color: "bg-purple-50 border-purple-300 text-purple-800" },
            { label: "Finance Team", sub: "Processes payment", color: "bg-blue-50 border-blue-300 text-blue-800" },
            { label: "Completed", sub: "Payment done", color: "bg-green-50 border-green-300 text-green-800" },
          ].map((s, i, arr) => (
            <div key={i} className="flex items-center gap-1">
              <div className={`border rounded-lg px-3 py-2 text-center min-w-[96px] ${s.color}`}>
                <p className="text-xs font-semibold">{s.label}</p>
                <p className="text-[10px] opacity-70 mt-0.5 leading-tight">{s.sub}</p>
              </div>
              {i < arr.length - 1 && <span className="text-gray-400 font-bold text-lg leading-none">→</span>}
            </div>
          ))}
        </div>
      </div>

      <SectionHeader>Step 1 - Creating a Supplier Payment Voucher</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Click <strong>New Request</strong> in the sidebar.</li>
        <li>Select <strong>Supplier Payment Voucher</strong> from the request type selector.</li>
        <li>Fill in all required fields: payee details, invoice information, payment type, accounting codes, and amount in words.</li>
        <li>Optionally enter bank details if paying by bank transfer.</li>
        <li>Add your <strong>Prepared By</strong> signature (typed or uploaded image).</li>
        <li>Attach the <strong>invoice document</strong> (required) and any supporting documents.</li>
        <li>Click <strong>Submit Voucher</strong>.</li>
      </ol>
      <InfoBox>The executive approver is automatically assigned based on your department. You do not need to select one manually.</InfoBox>

      <SectionHeader>Step 2 - Verifying the Voucher</SectionHeader>
      <p>After submission, the voucher enters <StatusPill status="SPV_AWAITING_VERIFICATION" />. A Finance Team member (which may be you or a colleague) must verify the voucher before it goes to the executive for approval.</p>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Go to <strong>Payments</strong> in the sidebar and click the voucher.</li>
        <li>Review all voucher details and the attached invoice.</li>
        <li>Enter the <strong>Payment Reference</strong>, <strong>Posting Date</strong>, and <strong>Processed By</strong> name.</li>
        <li>Add your <strong>Verified By</strong> signature.</li>
        <li>Click <strong>Verify &amp; Sign</strong>.</li>
      </ol>
      <p className="mt-2">The voucher moves to <StatusPill status="SPV_AWAITING_APPROVAL" /> and the assigned Executive is notified by email.</p>

      <SectionHeader>Step 3 - Executive Approval and FD Signature</SectionHeader>
      <p>The Executive reviews and approves the voucher via the Approvals page. The Finance Director then reviews it and adds their authorisation signature. This generates the final signed PDF voucher.</p>
      <p className="mt-2">Once the FD signs, you will receive an email with the signed PDF voucher attached. The voucher moves to <StatusPill status="PENDING_PAYMENT" />.</p>

      <SectionHeader>Step 4 - Processing the Payment</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Go to <strong>Payments</strong> and click the voucher (it will show the teal <strong>Supplier Payment Voucher</strong> badge).</li>
        <li>Review the signed voucher and payment details.</li>
        <li>Upload proof of payment (bank receipt, transfer confirmation, etc.).</li>
        <li>Click <strong>Mark as Complete</strong>.</li>
      </ol>
      <InfoBox>The signed PDF voucher is shown on the process page and can be downloaded before processing. Uploading proof of payment is required to complete the voucher.</InfoBox>

      <SectionHeader>SPV Status Reference</SectionHeader>
      <ul className="space-y-2 mt-2">
        {([
          ["SPV_AWAITING_VERIFICATION", "Submitted - a Finance Team member needs to verify and sign before it goes to the executive."],
          ["SPV_AWAITING_APPROVAL",     "Verified - waiting for the Executive (CEO, COO, or Managing Director) to approve and sign."],
          ["SPV_AWAITING_FD",           "Exec approved - waiting for the Finance Director to authorise and sign."],
          ["PENDING_PAYMENT",           "Fully authorised - Finance Team processes the payment and uploads proof."],
          ["COMPLETED",                 "Payment processed and confirmed."],
          ["REJECTED",                  "Rejected at one of the approval stages. Check the timeline for the reason."],
        ] as [keyof typeof STATUS_LABEL, string][]).map(([s, desc]) => (
          <li key={s} className="flex flex-wrap items-start gap-2">
            <StatusPill status={s} />
            <span className="text-gray-600 text-xs leading-5">{desc}</span>
          </li>
        ))}
      </ul>
    </TabBody>
  );
}

// ── Admin tab content ─────────────────────────────────────────────────────────

function AdminUserManagement() {
  return (
    <TabBody>
      <SectionHeader>Adding New Users</SectionHeader>
      <p>Users are added manually by the Admin via the <strong>Add New User</strong> form at the top of the User Management page. Users are created immediately as Active with the Employee role and can log in straight away.</p>
      <ol className="list-decimal list-inside space-y-2 pl-1 mt-2">
        <li>Go to <strong>User Management</strong> in the sidebar.</li>
        <li>In the <strong>Add New User</strong> form, enter the user&apos;s full name, email prefix, and select the correct domain from the dropdown.</li>
        <li>Click <strong>Add User</strong> - the account is created immediately.</li>
        <li>Click the new user in the list to open their profile and assign <strong>Role, Company, Department, and Line Manager</strong>.</li>
      </ol>
      <InfoBox>Set the user&apos;s role, company, department, and line manager immediately after adding them so their approval chain is correctly configured before they start submitting requests.</InfoBox>

      <SectionHeader>User Setup Checklist</SectionHeader>
      <p>After adding a user, complete all of the following on their edit page:</p>
      <ol className="list-decimal list-inside space-y-2 pl-1">
        <li><strong>Set Company</strong> - NEXT Education Group or NEXT Campus. This must be set manually - it is never auto-detected from the email domain.</li>
        <li><strong>Set Role</strong> - Choose the appropriate role (see Understanding Roles tab). Default is Employee.</li>
        <li><strong>Set Department</strong> - Select from the department list.</li>
        <li><strong>Set Line Manager</strong> - Required for Employees and Line Managers. Global roles (FD, Managing Director) do not need a Line Manager.</li>
        <li>Click <strong>Save Changes</strong>.</li>
      </ol>
      <InfoBox>An Employee without a Line Manager will not be able to have their requests approved. Always set the Line Manager before the user begins submitting requests.</InfoBox>

      <SectionHeader>Editing an Existing User</SectionHeader>
      <p>Click any user in the list to edit their details - role, company, department, Line Manager, and status can all be updated at any time.</p>

      <SectionHeader>Deactivating a User</SectionHeader>
      <p>Set the user&apos;s status to <strong>Inactive</strong>. They will not be able to log in. Their historical requests and approvals are preserved.</p>
    </TabBody>
  );
}

function AdminRoles() {
  const roles = [
    { role: "Employee",         access: "Submit payment requests, track own requests" },
    { role: "Line Manager",     access: "Everything Employee can do + approve/reject team requests, forward to executive (automatically determined by department)" },
    { role: "Finance Director", access: "Global approver for all requests, credit card management, budget sources, full dashboard" },
    { role: "Finance Team",     access: "Process payments, upload receipts, manage credit cards and budget sources" },
    { role: "CEO",              access: "Approve/reject at the Executive stage for NEXT Education Group requests" },
    { role: "COO",              access: "Approve/reject at the Executive stage for NEXT Campus requests" },
    { role: "Managing Director", access: "Approve/reject at the Executive stage for both companies" },
    { role: "Admin",            access: "User management and system administration -goes through normal LM approval for their own requests" },
  ];
  return (
    <TabBody>
      <SectionHeader>Role Summary</SectionHeader>
      <div className="overflow-x-auto mt-2">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-gray-50">
              <th className="text-left px-3 py-2 border border-gray-200 font-semibold text-gray-700 w-36">Role</th>
              <th className="text-left px-3 py-2 border border-gray-200 font-semibold text-gray-700">Access &amp; Responsibilities</th>
            </tr>
          </thead>
          <tbody>
            {roles.map((r, i) => (
              <tr key={r.role} className={i % 2 === 0 ? "bg-white" : "bg-gray-50/50"}>
                <td className="px-3 py-2 border border-gray-200 font-medium text-gray-800">{r.role}</td>
                <td className="px-3 py-2 border border-gray-200 text-gray-600">{r.access}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <InfoBox>The Admin role is a system role -Admins go through the normal LM approval process for their own payment requests. Being an Admin does not grant approval authority.</InfoBox>
    </TabBody>
  );
}

function AdminCompany() {
  return (
    <TabBody>
      <SectionHeader>Why Company is Manually Assigned</SectionHeader>
      <p>Company is <strong>never auto-detected from email domain</strong>. This is because staff email domains are mixed -for example, NGES Consultancy staff may have <code>@leadershiplab.me</code> addresses but belong to NEXT Education Group. Assigning company manually ensures accuracy.</p>

      <SectionHeader>NEXT Education Group vs NEXT Campus</SectionHeader>
      <ul className="list-disc list-inside space-y-1.5 pl-1">
        <li><strong>NEXT Education Group (UAE)</strong> -all departments prefixed &quot;NGES&quot; and others based in the UAE. Staff emails vary.</li>
        <li><strong>NEXT Campus (Colombo)</strong> -Sri Lanka based. Staff typically have <code>@next.lk</code> emails but not always.</li>
      </ul>
      <SectionHeader>Global Roles -No Company Needed</SectionHeader>
      <p>Managing Director and Finance Director have global access across both companies. You do not need to set a company for these roles.</p>
    </TabBody>
  );
}

function AdminDepartments() {
  return (
    <TabBody>
      <SectionHeader>Available Departments</SectionHeader>
      <p>The following departments are currently configured in the system:</p>
      <ul className="list-disc list-inside space-y-1 pl-1 mt-2 columns-2">
        {DEPARTMENTS.map((d) => (
          <li key={d} className="text-gray-700">{d}</li>
        ))}
      </ul>

      <SectionHeader>Requesting a New Department</SectionHeader>
      <p>Departments are defined in the system codebase. To add a new department, contact the IT Executive with the department name and which company it belongs to. The IT Executive will update the system and redeploy.</p>
      <InfoBox>Do not assign users to an incorrect department as a workaround -this will affect their approval routing. Always wait for the correct department to be added.</InfoBox>
    </TabBody>
  );
}

// ── Exec tab content ──────────────────────────────────────────────────────────

function ExecOverview({ role }: { role: Role }) {
  const scope =
    role === "CEO"
      ? "NEXT Education Group"
      : role === "COO"
      ? "NEXT Campus"
      : "both NEXT Education Group and NEXT Campus";
  return (
    <TabBody>
      <SectionHeader>Your Role in the Approval Chain</SectionHeader>
      <p>As <strong>{ROLE_LABEL[role]}</strong>, you are the <strong>Executive approver</strong> for {scope}. Requests that have been approved by a Line Manager are forwarded to you before going to the Finance Director.</p>
      <ApprovalFlow />

      <SectionHeader>Which Requests You Approve</SectionHeader>
      {role === "CEO" && (
        <p>You receive requests from <strong>NEXT Education Group</strong> departments that are automatically routed to you based on the requester&apos;s department.</p>
      )}
      {role === "COO" && (
        <p>You receive requests from <strong>NEXT Campus</strong> departments that are automatically routed to you based on the requester&apos;s department.</p>
      )}
      {role === "CHAIRMAN" && (
        <p>You may receive requests from <strong>both</strong> NEXT Education Group and NEXT Campus. Requests are automatically routed to you based on the requester&apos;s department.</p>
      )}
      <InfoBox>You will receive an email notification each time a request is forwarded to you for approval.</InfoBox>
    </TabBody>
  );
}

function ExecReview() {
  return (
    <TabBody>
      <SectionHeader>Finding Requests Awaiting Your Approval</SectionHeader>
      <p>Go to <strong>Approvals</strong> in the sidebar. All requests pending your review are shown here. You will also receive an email notification for each new request.</p>

      <SectionHeader>Reviewing Request Details</SectionHeader>
      <p>Click on a request to view:</p>
      <ul className="list-disc list-inside space-y-1 pl-1">
        <li>Payment description, vendor, amount, and currency</li>
        <li>Business justification and budget source</li>
        <li>Attachments (quotations/invoices)</li>
        <li>The Line Manager&apos;s approval comment</li>
      </ul>

      <SectionHeader>How to Approve</SectionHeader>
      <p>Click <strong>Approve</strong>. The request moves to <StatusPill status="FD_REVIEW" /> and the Finance Director is notified.</p>

      <SectionHeader>How to Reject</SectionHeader>
      <p>Click <strong>Reject</strong>. A comment is required. The requester and their Line Manager are both notified with your rejection reason.</p>

      <SectionHeader>How to Request Changes</SectionHeader>
      <p>Click <strong>Request Changes</strong> and provide a clear comment explaining what needs to be updated. The request moves to <StatusPill status="CHANGES_REQUESTED" /> and the requester is notified. When they resubmit, the request returns to Executive Review.</p>
      <InfoBox>Always write a clear, specific comment when rejecting or requesting changes so the requester understands what action to take.</InfoBox>

      <SectionHeader>Supplier Payment Vouchers - Your Role</SectionHeader>
      <p>Supplier Payment Vouchers also appear in your Approvals queue at the <StatusPill status="SPV_AWAITING_APPROVAL" /> stage. These are initiated by the Finance Team for direct supplier payments. Review the voucher details, the Finance Team&apos;s verification, and the attached invoice, then add your <strong>Approved By</strong> signature to forward it to the Finance Director for final authorisation.</p>
    </TabBody>
  );
}

function ExecOwnRequests() {
  return (
    <TabBody>
      <SectionHeader>Your Requests Skip LM and Executive Stages</SectionHeader>
      <p>When you submit a payment request as an executive role, it <strong>skips the Line Manager and Executive review stages</strong> and goes directly to <StatusPill status="FD_REVIEW" /> for the Finance Director to approve.</p>
      <InfoBox>This is by design -as an executive, you have the authority to self-certify your own requests, which then go straight to Finance for final approval.</InfoBox>

      <SectionHeader>How to Submit Your Own Request</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Click <strong>New Request</strong> in the sidebar.</li>
        <li>Fill in all required fields -vendor, description, amount, currency, budget source, and business justification.</li>
        <li>Click <strong>Submit Request</strong>.</li>
      </ol>
      <p className="mt-2">The Finance Director will be notified immediately and the request will appear in their Approvals queue.</p>
    </TabBody>
  );
}

function ExecCreditCards() {
  return (
    <TabBody>
      <SectionHeader>Read-Only Access to Credit Cards</SectionHeader>
      <p>As an executive, You can view all corporate cards and their current balances, review monthly statements, and export statements.</p>

      <SectionHeader>Viewing the Card List</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Click <strong>Credit Cards</strong> in the sidebar.</li>
        <li>All corporate credit cards are listed with their current month&apos;s balance summary - total limit, amount spent, and remaining balance.</li>
        <li>Click on any card to open its monthly statement.</li>
      </ol>

      <SectionHeader>Viewing a Monthly Statement</SectionHeader>
      <p>The statement page shows every transaction for the selected month - opening balance, payments charged to the card, limit increases, bank repayments, and the closing balance. Use the month selector at the top of the page to navigate between periods.</p>

      <SectionHeader>Exporting a Statement as PDF</SectionHeader>
      <p>Click <strong>Export PDF</strong> on the statement page to download a formatted PDF of the selected month&apos;s statement. The PDF includes all transactions, the running balance, and footnotes for any values that have been adjusted against the bank statement.</p>
    </TabBody>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface HelpContentProps {
  user: {
    name:    string | null;
    role:    Role;
    company: string | null;
  };
}

export function HelpContent({ user }: HelpContentProps) {
  const role      = user.role;
  const roleLabel = ROLE_LABEL[role];
  const firstName = user.name?.split(" ")[0] ?? "there";

  const isEmployee = role === "EMPLOYEE";
  const isLM       = role === "LINE_MANAGER";
  const isFD       = role === "FINANCE_DIRECTOR";
  const isFT       = role === "FINANCE_TEAM";
  const isAdmin    = role === "ADMIN";
  const isExec     = role === "CEO" || role === "COO" || role === "CHAIRMAN";

  // ── Tab sets ──────────────────────────────────────────────────────────────

  const employeeTabs = (
    <>
      <TabsContent value="getting-started"><EmployeeGettingStarted /></TabsContent>
      <TabsContent value="request-types"><RequestTypesContent /></TabsContent>
      <TabsContent value="submit"><EmployeeSubmitRequest /></TabsContent>
      <TabsContent value="track"><EmployeeTrackRequests /></TabsContent>
      <TabsContent value="changes"><EmployeeChangesRequested /></TabsContent>
      <TabsContent value="withdraw"><EmployeeWithdraw /></TabsContent>
    </>
  );

  const employeeTriggers = (
    <>
      <TabsTrigger value="getting-started">Getting Started</TabsTrigger>
      <TabsTrigger value="request-types">Request Types</TabsTrigger>
      <TabsTrigger value="submit">Submitting a Request</TabsTrigger>
      <TabsTrigger value="track">Tracking Requests</TabsTrigger>
      <TabsTrigger value="changes">Changes Requested</TabsTrigger>
      <TabsTrigger value="withdraw">Withdrawing</TabsTrigger>
    </>
  );

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Help &amp; User Guide</h1>
        <p className="text-sm text-gray-500 mt-1">
          Welcome, <span className="font-medium text-gray-700">{firstName}</span>. Here&apos;s your guide for your role as{" "}
          <span className="font-medium text-indigo-700">{roleLabel}</span>.
        </p>
      </div>

      {/* ── EMPLOYEE ─────────────────────────────────────────────────────── */}
      {isEmployee && (
        <Tabs defaultValue="getting-started">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            {employeeTriggers}
          </TabsList>
          {employeeTabs}
        </Tabs>
      )}

      {/* ── LINE MANAGER ─────────────────────────────────────────────────── */}
      {isLM && (
        <Tabs defaultValue="getting-started">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            {employeeTriggers}
            <TabsTrigger value="review">Reviewing Requests</TabsTrigger>
            <TabsTrigger value="team">Managing Your Team</TabsTrigger>
          </TabsList>
          {employeeTabs}
          <TabsContent value="review"><LMReviewRequests /></TabsContent>
          <TabsContent value="team"><LMTeamManagement /></TabsContent>
        </Tabs>
      )}

      {/* ── FINANCE DIRECTOR ─────────────────────────────────────────────── */}
      {isFD && (
        <Tabs defaultValue="fd-approvals">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="fd-approvals">Approving Requests</TabsTrigger>
            <TabsTrigger value="fd-own">Your Own Requests</TabsTrigger>
            <TabsTrigger value="fd-budgets">Budget Sources</TabsTrigger>
            <TabsTrigger value="fd-cards">Credit Cards</TabsTrigger>
          </TabsList>
          <TabsContent value="fd-approvals"><FDApprovals /></TabsContent>
          <TabsContent value="fd-own"><FDOwnRequests /></TabsContent>
          <TabsContent value="fd-budgets"><BudgetSourcesContent /></TabsContent>
          <TabsContent value="fd-cards"><CreditCardsContent /></TabsContent>
        </Tabs>
      )}

      {/* ── FINANCE TEAM ─────────────────────────────────────────────────── */}
      {isFT && (
        <Tabs defaultValue="ft-queue">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="ft-queue">Payment Queue</TabsTrigger>
            <TabsTrigger value="ft-process">Processing Payments</TabsTrigger>
            <TabsTrigger value="ft-spv">Supplier Payment Vouchers</TabsTrigger>
            <TabsTrigger value="ft-adjust">Adjusting True Values</TabsTrigger>
            <TabsTrigger value="ft-cards">Credit Cards</TabsTrigger>
            <TabsTrigger value="ft-budgets">Budget Sources</TabsTrigger>
          </TabsList>
          <TabsContent value="ft-queue"><FTQueue /></TabsContent>
          <TabsContent value="ft-process"><FTProcess /></TabsContent>
          <TabsContent value="ft-spv"><FTSupplierVouchers /></TabsContent>
          <TabsContent value="ft-adjust"><FTAdjustValues /></TabsContent>
          <TabsContent value="ft-cards"><CreditCardsContent /></TabsContent>
          <TabsContent value="ft-budgets"><BudgetSourcesContent /></TabsContent>
        </Tabs>
      )}

      {/* ── ADMIN ─────────────────────────────────────────────────────────── */}
      {isAdmin && (
        <Tabs defaultValue="admin-users">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="admin-users">User Management</TabsTrigger>
            <TabsTrigger value="admin-roles">Understanding Roles</TabsTrigger>
            <TabsTrigger value="admin-company">Company Assignment</TabsTrigger>
            <TabsTrigger value="admin-depts">Departments</TabsTrigger>
          </TabsList>
          <TabsContent value="admin-users"><AdminUserManagement /></TabsContent>
          <TabsContent value="admin-roles"><AdminRoles /></TabsContent>
          <TabsContent value="admin-company"><AdminCompany /></TabsContent>
          <TabsContent value="admin-depts"><AdminDepartments /></TabsContent>
        </Tabs>
      )}

      {/* ── CEO / COO / CHAIRMAN ─────────────────────────────────────────── */}
      {isExec && (
        <Tabs defaultValue="exec-overview">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="exec-overview">Getting Started</TabsTrigger>
            <TabsTrigger value="exec-review">Reviewing Requests</TabsTrigger>
            <TabsTrigger value="exec-own">Your Own Requests</TabsTrigger>
            <TabsTrigger value="exec-cards">Credit Cards</TabsTrigger>
          </TabsList>
          <TabsContent value="exec-overview"><ExecOverview role={role} /></TabsContent>
          <TabsContent value="exec-review"><ExecReview /></TabsContent>
          <TabsContent value="exec-own"><ExecOwnRequests /></TabsContent>
          <TabsContent value="exec-cards"><ExecCreditCards /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}
