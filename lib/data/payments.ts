import { db } from "@/lib/db";
import { Prisma, Company, RequestType } from "@prisma/client";
import { startOfDay, endOfDay } from "date-fns";
import { buildRequestSearchFilter } from "@/lib/search";

const PAGE_SIZE = 5;
const VALID_REQUEST_TYPES: RequestType[] = ["PAYMENT", "REIMBURSEMENT", "SUPPLIER_PAYMENT"];

function buildSearchFilter(search?: string): Prisma.PaymentRequestWhereInput {
  return buildRequestSearchFilter(search, ["description", "requestNumber", "requesterName"]);
}

function buildTypeFilter(type?: string): Prisma.PaymentRequestWhereInput {
  return type && (VALID_REQUEST_TYPES as string[]).includes(type)
    ? { requestType: type as RequestType }
    : {};
}

// Filters by PaymentRequest.createdAt - the original submission date, not assignment,
// approval, or completion date. Day-boundary-inclusive (startOfDay/endOfDay) so a From/To
// of the same day includes that whole day, mirroring getPeriodRange()'s "custom" branch in
// lib/data/dashboard.ts - but deliberately without any preset-period logic, since Assigned
// Payments only ever needs a direct From/To pair, not "This Month"/"Last 3 Months"/etc.
function buildDateRangeFilter(from?: string, to?: string): Prisma.PaymentRequestWhereInput {
  if (!from && !to) return {};
  return {
    createdAt: {
      ...(from ? { gte: startOfDay(new Date(from)) } : {}),
      ...(to ? { lte: endOfDay(new Date(to)) } : {}),
    },
  };
}

// Filter requests visible to a FT member of the given company.
// FD requests (role = FINANCE_DIRECTOR, company = null) are visible to all companies.
// If userCompany is null (not yet set), no company restriction is applied.
function buildCompanyFilter(userCompany: string | null): Prisma.PaymentRequestWhereInput {
  if (!userCompany) return {};
  const orConditions: Prisma.UserWhereInput[] = [
    { company: userCompany as Company },
    { role: "FINANCE_DIRECTOR" },
  ];
  return { requester: { OR: orConditions } };
}

export async function getAssignedPayments(
  userCompany: string | null,
  search?: string,
  page = 1,
  type?: string,
  dateFrom?: string,
  dateTo?: string,
) {
  const where: Prisma.PaymentRequestWhereInput = {
    AND: [
      { status: "PENDING_PAYMENT" },
      buildCompanyFilter(userCompany),
      buildSearchFilter(search),
      buildTypeFilter(type),
      buildDateRangeFilter(dateFrom, dateTo),
    ],
  };

  const [requests, totalCount] = await Promise.all([
    db.paymentRequest.findMany({
      where,
      include: { requester: { select: { name: true, company: true } } },
      orderBy: { neededByDate: "asc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.paymentRequest.count({ where }),
  ]);

  return { requests, totalCount };
}

export async function getPaymentForProcessing(id: string, userId: string, userCompany: string | null) {
  const request = await db.paymentRequest.findUnique({
    where: { id },
    include: {
      requester: { select: { name: true, company: true, department: true, role: true } },
      approvals: {
        include: { approver: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      assignedFinanceMember: { select: { id: true, name: true } },
      creditCard: true,
      receipt: true,
      attachments: true,
      recurringCycles: {
        orderBy: { cycleNumber: "asc" },
      },
    },
  });

  if (!request) return null;
  if (request.status !== "PENDING_PAYMENT") return null;

  // Any FT member of the same company can process.
  // FD-submitted requests (role = FINANCE_DIRECTOR) are visible to all companies.
  const requesterIsFD = request.requester.role === "FINANCE_DIRECTOR";
  if (!requesterIsFD && userCompany && request.requester.company !== userCompany) return null;

  // suppress unused-variable lint — userId kept in signature for audit / future use
  void userId;

  return request;
}

export async function getCompletedPayments(userCompany: string | null, search?: string, page = 1, type?: string) {
  const where: Prisma.PaymentRequestWhereInput = {
    AND: [
      { status: "COMPLETED" },
      buildCompanyFilter(userCompany),
      buildSearchFilter(search),
      buildTypeFilter(type),
    ],
  };

  const [requests, totalCount] = await Promise.all([
    db.paymentRequest.findMany({
      where,
      include: { requester: { select: { name: true, company: true } } },
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.paymentRequest.count({ where }),
  ]);

  return { requests, totalCount };
}

export async function getPaymentTypeCounts(userCompany: string | null) {
  const base = buildCompanyFilter(userCompany);
  const [creditCard, reimbursement, supplierPayment, pending, completed] = await Promise.all([
    db.paymentRequest.count({ where: { AND: [base, { requestType: "PAYMENT" }] } }),
    db.paymentRequest.count({ where: { AND: [base, { requestType: "REIMBURSEMENT" }] } }),
    db.paymentRequest.count({ where: { AND: [base, { requestType: "SUPPLIER_PAYMENT", status: { in: ["PENDING_PAYMENT", "COMPLETED"] } }] } }),
    db.paymentRequest.count({ where: { AND: [base, { status: "PENDING_PAYMENT" }] } }),
    db.paymentRequest.count({ where: { AND: [base, { status: "COMPLETED" }] } }),
  ]);
  return { creditCard, reimbursement, supplierPayment, pending, completed };
}

export type AssignedPayment  = Awaited<ReturnType<typeof getAssignedPayments>>["requests"][number];
export type CompletedPayment = Awaited<ReturnType<typeof getCompletedPayments>>["requests"][number];
export type PaymentForProcessing = NonNullable<Awaited<ReturnType<typeof getPaymentForProcessing>>>;
