import { requireActiveUser } from "@/lib/session";
import { AppShell } from "@/components/app-shell";
import { db } from "@/lib/db";
import { getLineManagers, getFinanceTeamMembers, getExecUsers } from "@/lib/data/users";
import { getCardMonthBalance } from "@/lib/card-balance";
import { isS3Configured } from "@/lib/upload";
import { getSpvExecApprover } from "@/lib/constants/departments";
import { RequestForm } from "./request-form";
import type { RequestTypeChoice } from "./request-type-selector";

interface PageProps {
  searchParams?: Promise<{ type?: string; started?: string }>;
}

export default async function NewRequestPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const typeParam = params?.type;
  // Part of the remount-on-fresh-request fix: "started" is a nonce NewRequestModal appends
  // on every navigation so RequestForm's key below changes even when re-selecting the same
  // type while already on this page - see the comment in new-request-modal.tsx for why that
  // matters. Falls back to a fixed string for direct loads/refreshes (no modal involved),
  // where a full page load already guarantees a fresh mount regardless of the key's value.
  const startedParam = params?.started ?? "initial";
  const initialType: RequestTypeChoice =
    typeParam === "reimbursement" ? "REIMBURSEMENT" :
    typeParam === "supplier"      ? "SUPPLIER_PAYMENT" :
    "PAYMENT";
  const pageHeading =
    initialType === "REIMBURSEMENT" ? "New Expense Reimbursement" :
    initialType === "SUPPLIER_PAYMENT" ? "New Supplier Payment Voucher" :
    "New Credit Card Payment Request";
  const session = await requireActiveUser();
  const { user } = session;

  const isLM = user.role === "LINE_MANAGER";
  const isFD = user.role === "FINANCE_DIRECTOR";

  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  const currentUser = await db.user.findUnique({
    where: { id: user.id },
    select: {
      department: true,
      lineManager: { select: { id: true, name: true, role: true } },
      lastTypedSignature: true,
      lastUploadedSignature: true,
      skipsLineManagerReview: true,
    },
  });

  // Exec users are needed to auto-resolve/display the executive approver for
  // LM requesters (who pick one) and for employees explicitly flagged to skip
  // Line Manager review (whose exec is auto-resolved from department instead).
  const needsExecUsers = isLM || currentUser?.skipsLineManagerReview === true;

  const [lineManagers, financeTeamMembers, execUsers, budgetSources, rawActiveCards] = await Promise.all([
    getLineManagers(),
    isFD ? getFinanceTeamMembers() : Promise.resolve([]),
    needsExecUsers ? getExecUsers(user.company) : Promise.resolve([]),
    db.budgetSource.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    isFD
      ? db.creditCard.findMany({ where: { isActive: true }, orderBy: { createdAt: "asc" } })
      : Promise.resolve([]),
  ]);

  // Resolve the SPV approving executive name for the voucher route stepper (also doubles as
  // the CEO's real name in the exec-route classification modal's first option, for NEG
  // departments - getSpvExecApprover always resolves to "CEO" for those).
  const spvExecRole = currentUser?.department ? getSpvExecApprover(currentUser.department) : null;
  const spvExec = spvExecRole
    ? await db.user.findFirst({
        where: { role: spvExecRole, status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
        select: { name: true },
      })
    : null;

  // Finance Director's real name for the exec-route classification modal's second option
  // ("...Route to Finance Director"), which every SPV_CEO_ELIGIBLE_DEPARTMENTS creator sees
  // regardless of department - FD is a global role, no company/department filter needed.
  // Only fetched for the SPV creation flow, where this modal can actually appear.
  const spvFd = initialType === "SUPPLIER_PAYMENT"
    ? await db.user.findFirst({
        where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
        orderBy: { createdAt: "asc" },
        select: { name: true },
      })
    : null;

  const activeCards = await Promise.all(
    rawActiveCards.map(async (card) => {
      const bal = await getCardMonthBalance(card.id, currentMonth, currentYear, card.currency);
      return {
        id: card.id,
        last4: card.last4,
        cardHolder: card.cardHolder,
        expiryMonth: card.expiryMonth,
        expiryYear: card.expiryYear,
        colorScheme: card.colorScheme,
        currency: card.currency,
        isActive: card.isActive,
        remainingBalance: bal.remainingBalance,
        totalAvailable: bal.totalLimit,
        totalSpent: bal.totalSpent,
      };
    })
  );

  return (
    <AppShell user={user}>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900">{pageHeading}</h1>
          <p className="text-gray-500 mt-1 text-sm">
            Fill in the details below and submit for approval.
          </p>
        </div>

        <RequestForm
          key={`${initialType}-${startedParam}`}
          userRole={user.role}
          userDepartment={currentUser?.department ?? null}
          userLineManager={currentUser?.lineManager ?? null}
          userCompany={user.company ?? null}
          userSkipsLineManagerReview={currentUser?.skipsLineManagerReview === true}
          lineManagers={lineManagers}
          financeTeamMembers={financeTeamMembers}
          execUsers={execUsers}
          budgetSources={budgetSources}
          activeCards={activeCards}
          userName={user.name ?? user.email ?? ""}
          previousTypedSignature={currentUser?.lastTypedSignature ?? null}
          previousUploadedSignature={currentUser?.lastUploadedSignature ?? null}
          spvExecName={spvExec?.name ?? null}
          spvFdName={spvFd?.name ?? null}
          initialType={initialType}
          // Gates the entire direct-to-S3 upload flow for Payment/Reimbursement creation
          // (Stage 2). False in local dev (no S3 credentials configured) falls back to the
          // exact existing server-action-proxied upload path, completely unchanged.
          useDirectUpload={isS3Configured()}
        />
      </main>
    </AppShell>
  );
}
