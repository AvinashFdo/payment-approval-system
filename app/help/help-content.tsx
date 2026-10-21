"use client";

import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Info } from "lucide-react";
import type { Role } from "@prisma/client";
import { STATUS_COLOR, STATUS_LABEL } from "@/lib/format";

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
  HEAD_OF_ACADEMICS: "Head of Academics",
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
    <h3 className="text-base font-semibold text-indigo-700 mb-2 !mt-8 first:!mt-0">{children}</h3>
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

function StatusReferenceList() {
  const statuses: (keyof typeof STATUS_LABEL)[] = [
    "LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW",
    "PENDING_PAYMENT", "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED",
  ];
  const descriptions: Record<string, string> = {
    LM_REVIEW:         "Waiting on your Line Manager.",
    EXEC_REVIEW:       "Waiting on the Executive (CEO, COO, or Managing Director).",
    FD_REVIEW:         "Waiting on the Finance Director.",
    PENDING_PAYMENT:   "Approved - Finance Team is processing payment.",
    COMPLETED:         "Payment made. Nothing more to do.",
    REJECTED:          "Rejected - see the approval comment for why.",
    WITHDRAWN:         "You withdrew this request.",
    CHANGES_REQUESTED: "An approver needs you to update something before it can continue.",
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

// ── Employee tab content ──────────────────────────────────────────────────────

function EmployeeSubmitting() {
  return (
    <TabBody>
      <SectionHeader>Starting a New Request</SectionHeader>
      <p>Click <strong>New Request</strong> and pick one of three types:</p>
      <ul className="space-y-1.5 pl-1 mt-1">
        <li><strong>Credit Card Payment Request</strong> - Finance Team pays a vendor on the organisation&apos;s behalf.</li>
        <li><strong>Expense Reimbursement</strong> - you already paid out of pocket and need to be paid back.</li>
        <li><strong>Supplier Payment Request</strong> - a direct supplier payment handled by Finance Team once submitted.</li>
      </ul>

      <SectionHeader>What&apos;s Required</SectionHeader>
      <p>Credit Card Payment Requests need vendor, description, amount, needed-by date, business justification, and a budget source. Reimbursements are simpler - just what you paid for, the date, the amount, and your receipt (required).</p>
      <p className="mt-1">Your department and Line Manager are pre-filled and can&apos;t be changed - contact Admin if they&apos;re wrong.</p>

      <SectionHeader>Attaching Documents</SectionHeader>
      <p>Attach a quotation or invoice to support your request where you have one - this helps approvers move faster.</p>

      <SectionHeader>After You Submit</SectionHeader>
      <p>Your request enters the approval chain below. You&apos;ll get an email and in-app notification at each stage.</p>
      <ApprovalFlow />
      <p className="text-xs text-gray-500 mt-1">
        If your Line Manager is also the Finance Director, the LM and Executive stages are skipped.
      </p>
    </TabBody>
  );
}

function EmployeeTracking() {
  return (
    <TabBody>
      <SectionHeader>Where to Look</SectionHeader>
      <p>Go to <strong>My Requests</strong> to see everything you&apos;ve submitted. Search or filter by status to find a specific one.</p>

      <SectionHeader>What Each Status Means</SectionHeader>
      <StatusReferenceList />

      <SectionHeader>If Changes Are Requested</SectionHeader>
      <p>Open the request, check the approver&apos;s comment in the Approval Timeline, then click <strong>Edit &amp; Resubmit</strong>. It goes straight back to whichever approver asked for the change - not back to the start.</p>

      <SectionHeader>Withdrawing a Request</SectionHeader>
      <p>You can withdraw while a request is at <StatusPill status="LM_REVIEW" />, <StatusPill status="EXEC_REVIEW" />, or <StatusPill status="FD_REVIEW" /> - open the request and click <strong>Withdraw Request</strong>. Once withdrawn it&apos;s closed for good; submit a new request if you still need it.</p>
    </TabBody>
  );
}

// ── Line Manager tab content ──────────────────────────────────────────────────

function LMReviewing() {
  return (
    <TabBody>
      <SectionHeader>Where to Find Them</SectionHeader>
      <p>Go to <strong>Approvals</strong>. Every request waiting on you is listed there, and you&apos;ll get an email too.</p>

      <SectionHeader>What to Check</SectionHeader>
      <p>Open the request and review the description, vendor, amount, business justification, budget source, and any attachments.</p>

      <SectionHeader>Approving</SectionHeader>
      <p>The Executive is picked automatically based on the requester&apos;s department - you don&apos;t select one. Click <strong>Approve</strong> and it moves to <StatusPill status="EXEC_REVIEW" />.</p>
      <InfoBox>If you see an error like &quot;No active CEO found,&quot; ask Admin to check that executive account.</InfoBox>

      <SectionHeader>Rejecting or Requesting Changes</SectionHeader>
      <p>Click <strong>Reject</strong> or <strong>Request Changes</strong> and add a clear comment - the requester sees it and, for changes, gets the request back to fix.</p>
    </TabBody>
  );
}

// ── Finance Director tab content ──────────────────────────────────────────────

function FDPaymentRequests() {
  return (
    <TabBody>
      <SectionHeader>Where They Reach You</SectionHeader>
      <p>Go to <strong>Approvals</strong> for everything at <StatusPill status="FD_REVIEW" />, plus an email for each new one.</p>

      <SectionHeader>What to Review</SectionHeader>
      <p>Open the request to check the description, vendor, amount, business justification, budget source, and the LM/Executive approval history.</p>

      <SectionHeader>Approving</SectionHeader>
      <p>Select the <strong>credit card</strong> to charge (required) and assign a <strong>Finance Team member</strong> to process it, then click <strong>Approve</strong>. It moves to <StatusPill status="PENDING_PAYMENT" /> and the assigned Finance Team member is notified.</p>

      <SectionHeader>Rejecting or Requesting Changes</SectionHeader>
      <p>Click <strong>Reject</strong> or <strong>Request Changes</strong> - both require a comment.</p>

      <SectionHeader>Recurring Payments</SectionHeader>
      <p>Your approval only covers the first cycle. Once Finance Team completes it, remaining cycles auto-deduct from the same card on schedule - no further approval needed from you.</p>
    </TabBody>
  );
}

function FDReimbursements() {
  return (
    <TabBody>
      <SectionHeader>Where They Reach You</SectionHeader>
      <p>Same place - <strong>Approvals</strong>, at <StatusPill status="FD_REVIEW" />, tagged <strong>Expense Reimbursement</strong>.</p>

      <SectionHeader>What to Review</SectionHeader>
      <p>Check the expense description, amount, business justification, and the employee&apos;s uploaded receipt.</p>

      <SectionHeader>Approving</SectionHeader>
      <p>Choose the payment method - <strong>Bank Transfer</strong> or <strong>Credit Card</strong>. If Credit Card, also select which card. Assign a <strong>Finance Team member</strong>, then click <strong>Approve</strong>.</p>

      <SectionHeader>Rejecting or Requesting Changes</SectionHeader>
      <p>Click <strong>Reject</strong> or <strong>Request Changes</strong> - both require a comment.</p>
    </TabBody>
  );
}

function FDSupplierVouchers() {
  return (
    <TabBody>
      <SectionHeader>Your Role - Final Signature</SectionHeader>
      <p>A voucher reaches you at <StatusPill status="SPV_AWAITING_FD" /> after the CEO or COO has already approved and signed it.</p>

      <SectionHeader>What to Review</SectionHeader>
      <p>Check the payee, invoice, amount, and the signatures already in place (Finance Team&apos;s verification, the Executive&apos;s approval).</p>

      <SectionHeader>Signing</SectionHeader>
      <p>Add your <strong>Received By</strong> signature to approve. This generates the final signed PDF and sends it to Finance Team to process payment - the voucher moves to <StatusPill status="PENDING_PAYMENT" />.</p>

      <SectionHeader>If Something&apos;s Wrong</SectionHeader>
      <p>Use <strong>Reject</strong> or <strong>Request Changes</strong> with a reason instead of signing.</p>
    </TabBody>
  );
}

function FDDashboardCards() {
  return (
    <TabBody>
      <SectionHeader>Dashboard</SectionHeader>
      <p>KPI cards for totals, pending, and completed, plus a status breakdown chart and a monthly volume chart - filter by period, company, or department.</p>

      <SectionHeader>Credit Cards</SectionHeader>
      <p>You have the same credit card capabilities as Finance Team - view cards and statements, add a Top Up or Limit Increase, edit card details, and adjust a payment&apos;s true value against the bank statement.</p>
    </TabBody>
  );
}

// ── Finance Team tab content ──────────────────────────────────────────────────

function FTPaymentRequests() {
  return (
    <TabBody>
      <SectionHeader>Where They Reach You</SectionHeader>
      <p>Go to <strong>Payments</strong> for everything at <StatusPill status="PENDING_PAYMENT" /> tagged <strong>Credit Card Payment Request</strong>, plus an email for each new one.</p>

      <SectionHeader>Processing One</SectionHeader>
      <ol className="list-decimal list-inside space-y-1.5 pl-1">
        <li>Make the payment on the credit card the FD assigned.</li>
        <li>Upload the receipt - required before you can mark it complete, unless an Admin has turned this requirement off.</li>
        <li>Click <strong>Mark as Completed</strong>.</li>
      </ol>
      <p className="mt-1">It moves to <StatusPill status="COMPLETED" /> and the requester and FD are notified.</p>

      <SectionHeader>Recurring Payments</SectionHeader>
      <p>Once you complete the first cycle, remaining cycles auto-deduct from the same card on schedule. You can cancel the remaining cycles at any time from the request page.</p>
    </TabBody>
  );
}

function FTReimbursements() {
  return (
    <TabBody>
      <SectionHeader>Where They Reach You</SectionHeader>
      <p>Same place - <strong>Payments</strong>, at <StatusPill status="PENDING_PAYMENT" />, tagged <strong>Expense Reimbursement</strong>.</p>

      <SectionHeader>Check the Payment Method</SectionHeader>
      <p>The FD already chose <strong>Bank Transfer</strong> or <strong>Credit Card</strong> when approving - the request tells you which.</p>

      <SectionHeader>Reviewing the Receipt</SectionHeader>
      <p>Check the employee&apos;s uploaded receipt against the claimed amount. There can be more than one receipt attached - review all of them.</p>

      <SectionHeader>Processing</SectionHeader>
      <p>Make the payment (bank transfer, or charge the assigned card), upload your own proof of payment (required unless an Admin has turned this requirement off), and click <strong>Mark as Completed</strong>.</p>
    </TabBody>
  );
}

function FTSpvVerifying() {
  return (
    <TabBody>
      <SectionHeader>Your First Touchpoint</SectionHeader>
      <p>A new voucher lands in your <strong>Approvals</strong> queue at <StatusPill status="SPV_AWAITING_VERIFICATION" />.</p>

      <SectionHeader>What to Check</SectionHeader>
      <p>Verify the payee, invoice, and amount against the attached documents.</p>

      <SectionHeader>Finance Use Only</SectionHeader>
      <p>Fill in the <strong>Payment Reference</strong>, <strong>Posting Date</strong>, and <strong>Processed By</strong> fields, then add your <strong>Verified By</strong> signature and click <strong>Verify &amp; Sign</strong>. It moves to the Executive for approval.</p>

      <SectionHeader>If Something&apos;s Wrong</SectionHeader>
      <p>Use <strong>Request Changes</strong> with a reason instead of signing.</p>
    </TabBody>
  );
}

function FTSpvProcessing() {
  return (
    <TabBody>
      <SectionHeader>Your Second Touchpoint</SectionHeader>
      <p>Once all four signatures are in place, the voucher appears in your <strong>Payments</strong> queue at <StatusPill status="PENDING_PAYMENT" />, tagged <strong>Supplier Payment</strong>.</p>

      <SectionHeader>The Signed PDF</SectionHeader>
      <p>View or download the fully signed voucher PDF from the process page before paying.</p>

      <SectionHeader>Making the Payment</SectionHeader>
      <p>Pay using the method on the voucher - cash, bank transfer, cheque, or petty cash. Supplier Payment Vouchers are never charged to a credit card.</p>

      <SectionHeader>Completing</SectionHeader>
      <p>Upload your proof of payment (required unless an Admin has turned this requirement off) and click <strong>Mark as Complete</strong>.</p>
    </TabBody>
  );
}

function FTCards() {
  return (
    <TabBody>
      <SectionHeader>Viewing Cards &amp; Statements</SectionHeader>
      <p>Go to <strong>Credit Cards</strong> to see every card&apos;s balance. Click a card for its monthly statement, and export it as a PDF if needed.</p>

      <SectionHeader>Top Up or Limit Increase</SectionHeader>
      <p>Use <strong>+ Top Up</strong> after a repayment to the bank, or <strong>+ Limit Increase</strong> if the bank raises the limit mid-month. Set the opening balance for a new statement period the same way.</p>

      <SectionHeader>Editing Card Details</SectionHeader>
      <p>Open a card&apos;s settings to update the bank name, last 4 digits, cardholder, expiry, or active status.</p>

      <SectionHeader>Adjusting a Payment&apos;s True Value</SectionHeader>
      <p>If the bank statement amount differs slightly from what was recorded, click the pencil icon next to that entry on the statement and enter the actual amount. The original stays visible with a strikethrough for the audit trail.</p>
    </TabBody>
  );
}

// ── Exec tab content ──────────────────────────────────────────────────────────

function ExecReviewing({ role }: { role: Role }) {
  const scope =
    role === "CEO" ? "NEXT Education Group" :
    role === "COO" ? "NEXT Campus" :
    "both companies";
  return (
    <TabBody>
      <SectionHeader>Where to Find Them</SectionHeader>
      <p>As <strong>{ROLE_LABEL[role]}</strong>, you&apos;re the Executive approver for {scope}. Go to <strong>Approvals</strong> for everything routed to you (automatically, by the requester&apos;s department) - you&apos;ll get an email too.</p>

      <SectionHeader>What to Check</SectionHeader>
      <p>Open the request to review the description, vendor, amount, business justification, budget source, attachments, and the Line Manager&apos;s comment.</p>

      <SectionHeader>Approving, Rejecting, Requesting Changes</SectionHeader>
      <p>Click <strong>Approve</strong> to send it to <StatusPill status="FD_REVIEW" />. <strong>Reject</strong> or <strong>Request Changes</strong> both require a comment.</p>

      <SectionHeader>Supplier Payment Vouchers</SectionHeader>
      <p>These reach you at <StatusPill status="SPV_AWAITING_APPROVAL" /> for your signature before going to the Finance Director.</p>

      <SectionHeader>Credit Cards</SectionHeader>
      <p>You have read-only access - view cards, statements, and export PDFs, but can&apos;t add or edit entries.</p>
    </TabBody>
  );
}

// ── Admin tab content ─────────────────────────────────────────────────────────

function AdminManagingUsers() {
  return (
    <TabBody>
      <SectionHeader>Adding a New User</SectionHeader>
      <p>On <strong>User Management</strong>, use the <strong>Add New User</strong> form - name, email prefix, and domain. The account is created immediately as Active with the Employee role.</p>

      <SectionHeader>Activating &amp; Assigning</SectionHeader>
      <p>Open the new user and set:</p>
      <ul className="list-disc list-inside space-y-1 pl-1">
        <li><strong>Company</strong> - always set manually, never assumed from email domain.</li>
        <li><strong>Role</strong> - defaults to Employee.</li>
        <li><strong>Department</strong></li>
        <li><strong>Line Manager</strong> - required for Employees and Line Managers.</li>
      </ul>
      <InfoBox>An Employee without a Line Manager can&apos;t get their requests approved - set it before they start submitting.</InfoBox>

      <SectionHeader>Editing an Existing User</SectionHeader>
      <p>Click any user to update their role, company, department, Line Manager, or status at any time. Set status to <strong>Inactive</strong> to block login while keeping their history.</p>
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
      <TabsContent value="submit"><EmployeeSubmitting /></TabsContent>
      <TabsContent value="track"><EmployeeTracking /></TabsContent>
    </>
  );

  const employeeTriggers = (
    <>
      <TabsTrigger value="submit">Submitting a Request</TabsTrigger>
      <TabsTrigger value="track">Tracking Your Requests</TabsTrigger>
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
        <Tabs defaultValue="submit">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            {employeeTriggers}
          </TabsList>
          {employeeTabs}
        </Tabs>
      )}

      {/* ── LINE MANAGER ─────────────────────────────────────────────────── */}
      {isLM && (
        <Tabs defaultValue="submit">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            {employeeTriggers}
            <TabsTrigger value="review">Reviewing Requests</TabsTrigger>
          </TabsList>
          {employeeTabs}
          <TabsContent value="review"><LMReviewing /></TabsContent>
        </Tabs>
      )}

      {/* ── FINANCE DIRECTOR ─────────────────────────────────────────────── */}
      {isFD && (
        <Tabs defaultValue="fd-payment">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="fd-payment">Credit Card Payment Requests</TabsTrigger>
            <TabsTrigger value="fd-reimbursement">Reimbursements</TabsTrigger>
            <TabsTrigger value="fd-spv">Supplier Payment Vouchers</TabsTrigger>
            <TabsTrigger value="fd-dashboard">Dashboard &amp; Credit Cards</TabsTrigger>
          </TabsList>
          <TabsContent value="fd-payment"><FDPaymentRequests /></TabsContent>
          <TabsContent value="fd-reimbursement"><FDReimbursements /></TabsContent>
          <TabsContent value="fd-spv"><FDSupplierVouchers /></TabsContent>
          <TabsContent value="fd-dashboard"><FDDashboardCards /></TabsContent>
        </Tabs>
      )}

      {/* ── FINANCE TEAM ─────────────────────────────────────────────────── */}
      {isFT && (
        <Tabs defaultValue="ft-payment">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="ft-payment">Credit Card Payment Requests</TabsTrigger>
            <TabsTrigger value="ft-reimbursement">Reimbursements</TabsTrigger>
            <TabsTrigger value="ft-spv-verify">Supplier Payment Vouchers - Verifying</TabsTrigger>
            <TabsTrigger value="ft-spv-process">Supplier Payment Vouchers - Processing Payment</TabsTrigger>
            <TabsTrigger value="ft-cards">Credit Cards</TabsTrigger>
          </TabsList>
          <TabsContent value="ft-payment"><FTPaymentRequests /></TabsContent>
          <TabsContent value="ft-reimbursement"><FTReimbursements /></TabsContent>
          <TabsContent value="ft-spv-verify"><FTSpvVerifying /></TabsContent>
          <TabsContent value="ft-spv-process"><FTSpvProcessing /></TabsContent>
          <TabsContent value="ft-cards"><FTCards /></TabsContent>
        </Tabs>
      )}

      {/* ── ADMIN ─────────────────────────────────────────────────────────── */}
      {isAdmin && (
        <Tabs defaultValue="admin-users">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="admin-users">Managing Users</TabsTrigger>
          </TabsList>
          <TabsContent value="admin-users"><AdminManagingUsers /></TabsContent>
        </Tabs>
      )}

      {/* ── CEO / COO / CHAIRMAN ─────────────────────────────────────────── */}
      {isExec && (
        <Tabs defaultValue="exec-review">
          <TabsList className="flex-wrap h-auto gap-1 mb-6">
            <TabsTrigger value="exec-review">Reviewing Requests</TabsTrigger>
          </TabsList>
          <TabsContent value="exec-review"><ExecReviewing role={role} /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}
