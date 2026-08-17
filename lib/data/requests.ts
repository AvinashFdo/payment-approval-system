import { db } from "@/lib/db";
import type { Prisma, Role, RequestStatus, RequestType, Company } from "@prisma/client";
import { buildRequestSearchFilter } from "@/lib/search";

const VALID_REQUEST_TYPES: RequestType[] = ["PAYMENT", "REIMBURSEMENT", "SUPPLIER_PAYMENT"];

function typeFilter(type?: string): Prisma.PaymentRequestWhereInput {
  return type && (VALID_REQUEST_TYPES as string[]).includes(type)
    ? { requestType: type as RequestType }
    : {};
}

// ── Shared include shape ───────────────────────────────────────────────────────

export const REQUEST_INCLUDE = {
  requester: {
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      department: true,
      lineManagerId: true,
      company: true,
    },
  },
  approvals: {
    include: {
      approver: { select: { id: true, name: true, role: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  assignedFinanceMember: { select: { id: true, name: true } },
  assignedExec: { select: { id: true, name: true } },
  budgetSource: { select: { id: true, name: true } },
  creditCard: { select: { id: true, last4: true, cardHolder: true, expiryMonth: true, expiryYear: true, colorScheme: true, isActive: true } },
  receipt: true,
  attachments: true,
  auditLogs: { orderBy: { createdAt: "asc" as const } },
  recurringCycles: { orderBy: { cycleNumber: "asc" as const } },
  voucherSignatures: {
    include: { signedBy: { select: { id: true, name: true } } },
    orderBy: { signedAt: "asc" as const },
  },
} satisfies Prisma.PaymentRequestInclude;

export type RequestWithDetails = Prisma.PaymentRequestGetPayload<{
  include: typeof REQUEST_INCLUDE;
}>;

// ── Role-based where clause ───────────────────────────────────────────────────

function roleFilter(userId: string, role: Role): Prisma.PaymentRequestWhereInput {
  switch (role) {
    case "EMPLOYEE":
      return { requesterId: userId };
    case "LINE_MANAGER":
      return { OR: [{ requesterId: userId }, { requester: { lineManagerId: userId } }] };
    case "FINANCE_TEAM":
      return { OR: [{ requesterId: userId }, { assignedFinanceMemberId: userId }] };
    default:
      return {}; // FINANCE_DIRECTOR, ADMIN, CHAIRMAN, CEO, COO see all
  }
}

// ── List with search + pagination ─────────────────────────────────────────────

export async function getRequestsForRole(
  userId: string,
  role: Role,
  opts: { search?: string; page?: number; pageSize?: number } = {}
) {
  const { search = "", page = 1, pageSize = 10 } = opts;

  const searchFilter: Prisma.PaymentRequestWhereInput = search
    ? {
        OR: [
          { id: { contains: search, mode: "insensitive" } },
          { vendor: { contains: search, mode: "insensitive" } },
          { description: { contains: search, mode: "insensitive" } },
        ],
      }
    : {};

  const where: Prisma.PaymentRequestWhereInput = {
    AND: [roleFilter(userId, role), searchFilter],
  };

  const [requests, total] = await Promise.all([
    db.paymentRequest.findMany({
      where,
      include: {
        requester: { select: { name: true, company: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.paymentRequest.count({ where }),
  ]);

  return {
    requests,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

// ── Single request with access check ─────────────────────────────────────────

export async function getRequestById(
  id: string,
  userId: string,
  role: Role
): Promise<RequestWithDetails | null> {
  const request = await db.paymentRequest.findUnique({
    where: { id },
    include: REQUEST_INCLUDE,
  });

  if (!request) return null;

  // Access check
  if (role === "EMPLOYEE" && request.requesterId !== userId) return null;
  if (
    role === "LINE_MANAGER" &&
    request.requesterId !== userId &&
    request.requester.lineManagerId !== userId
  )
    return null;
  if (
    role === "FINANCE_TEAM" &&
    request.requestType !== "SUPPLIER_PAYMENT" && // finance staff may view supplier payment vouchers
    request.requesterId !== userId &&
    request.assignedFinanceMemberId !== userId
  )
    return null;

  return request;
}

// ── My Requests (own submissions, any role) ───────────────────────────────────

const LIST_INCLUDE = {
  requester: { select: { name: true, company: true } },
} satisfies Prisma.PaymentRequestInclude;

function buildSearchFilter(search: string): Prisma.PaymentRequestWhereInput {
  return buildRequestSearchFilter(search, ["description", "vendor", "requestNumber"]);
}

async function paginatedQuery(
  where: Prisma.PaymentRequestWhereInput,
  page: number,
  pageSize: number
) {
  const [requests, total] = await Promise.all([
    db.paymentRequest.findMany({
      where,
      include: LIST_INCLUDE,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.paymentRequest.count({ where }),
  ]);
  return { requests, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getMyRequests(
  userId: string,
  opts: { search?: string; page?: number; pageSize?: number; status?: string; type?: string } = {}
) {
  const { search = "", page = 1, pageSize = 10, status, type } = opts;
  const conditions: Prisma.PaymentRequestWhereInput[] = [{ requesterId: userId }];
  if (search) conditions.push(buildSearchFilter(search));
  if (status && (VALID_STATUSES as string[]).includes(status)) {
    conditions.push({ status: status as RequestStatus });
  }
  if (type) conditions.push(typeFilter(type));
  return paginatedQuery({ AND: conditions }, page, pageSize);
}

// ── Team Requests (LINE_MANAGER: own + direct reports) ────────────────────────

export async function getTeamRequests(
  userId: string,
  opts: { search?: string; page?: number; pageSize?: number; type?: string } = {}
) {
  const { search = "", page = 1, pageSize = 10, type } = opts;
  const conditions: Prisma.PaymentRequestWhereInput[] = [
    { OR: [{ requesterId: userId }, { requester: { lineManagerId: userId } }] },
  ];
  // Team Requests spans multiple distinct requesters (the LM + their direct reports), so
  // requester-name search is a natural fit here - calls the shared low-level helper directly
  // (bypassing the buildSearchFilter wrapper above, still shared by
  // getMyRequests/getFacultyPaymentRequests) so getMyRequests' search behavior is unaffected -
  // adding this there would be pointless since every result already belongs to the one
  // logged-in user.
  if (search) conditions.push(buildRequestSearchFilter(search, ["description", "vendor", "requestNumber", "requesterName"]));
  if (type) conditions.push(typeFilter(type));
  return paginatedQuery({ AND: conditions }, page, pageSize);
}

// ── Faculty Payments (HEAD_OF_ACADEMICS: all Faculty Payments, any status) ────
// Deliberately NOT lineManagerId/org-chart-based like getTeamRequests above - a genuinely
// different query shape. This is a status/routing-driven view: every Faculty Payment
// (spvExecRoute === "FACULTY") regardless of who created it or where it currently sits in the
// chain, not "requests from people who report to this user." The Head of Academics isn't
// anyone's line manager, so the org-chart relationship getTeamRequests relies on doesn't apply.

const FACULTY_STATUSES: RequestStatus[] = [
  "SPV_AWAITING_LM_APPROVAL", "SPV_AWAITING_VERIFICATION", "SPV_AWAITING_HOA_APPROVAL",
  "SPV_AWAITING_FD", "PENDING_PAYMENT", "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED",
];

export async function getFacultyPaymentRequests(
  opts: { search?: string; page?: number; pageSize?: number; status?: string } = {}
) {
  const { search = "", page = 1, pageSize = 10, status } = opts;
  const conditions: Prisma.PaymentRequestWhereInput[] = [
    { requestType: "SUPPLIER_PAYMENT", spvExecRoute: "FACULTY" },
  ];
  // Every Faculty Payment regardless of who created it, so this spans many distinct
  // requesters - requester-name search is a natural fit here too. Same direct-call pattern
  // as getTeamRequests above, for the same reason (keep getMyRequests unaffected).
  if (search) conditions.push(buildRequestSearchFilter(search, ["description", "vendor", "requestNumber", "requesterName"]));
  if (status && (FACULTY_STATUSES as string[]).includes(status)) {
    conditions.push({ status: status as RequestStatus });
  }
  return paginatedQuery({ AND: conditions }, page, pageSize);
}

// ── All Requests (ADMIN + FD with company/status filters) ─────────────────────

// Shared with getMyRequests above - both pages' status dropdowns (my-requests-filters.tsx,
// all-requests-filters.tsx) now offer every RequestStatus value, so a single complete allow-list
// correctly covers both without needing to diverge. If either dropdown is ever deliberately
// narrowed to a subset again (the way Faculty Payments' own dropdown is), split this back into
// two separate lists rather than removing values here - don't let one page's narrower dropdown
// silently make a value unfilterable for the other.
const VALID_STATUSES: RequestStatus[] = [
  "SUBMITTED", "LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW", "PENDING_PAYMENT", "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED",
  "CANCELLED", "SPV_AWAITING_VERIFICATION", "SPV_AWAITING_APPROVAL", "SPV_AWAITING_FD", "SPV_AWAITING_LM_APPROVAL", "SPV_AWAITING_HOA_APPROVAL",
];
const VALID_COMPANIES = ["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"] as const;

export async function getAllRequestsAdmin(opts: {
  company?: string;
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  type?: string;
} = {}) {
  const { company, status, search = "", page = 1, pageSize = 10, type } = opts;
  const conditions: Prisma.PaymentRequestWhereInput[] = [];
  if (company && (VALID_COMPANIES as readonly string[]).includes(company)) {
    conditions.push({ company: company as typeof VALID_COMPANIES[number] });
  }
  if (status && (VALID_STATUSES as string[]).includes(status)) {
    conditions.push({ status: status as RequestStatus });
  }
  // All Requests only: also matches the requester's name, same contains/insensitive
  // semantics as the other fields (buildRequestSearchFilter enforces that uniformly). Calls
  // the shared low-level helper directly here (bypassing the buildSearchFilter wrapper above,
  // shared by getMyRequests/getTeamRequests/getFacultyPaymentRequests) so those other pages'
  // search behavior is completely unaffected by this addition.
  if (search) conditions.push(buildRequestSearchFilter(search, ["description", "vendor", "requestNumber", "requesterName"]));
  if (type) conditions.push(typeFilter(type));
  const where: Prisma.PaymentRequestWhereInput = conditions.length > 0 ? { AND: conditions } : {};
  return paginatedQuery(where, page, pageSize);
}

// ── Pending approvals ─────────────────────────────────────────────────────────

export async function getPendingApprovals(userId: string, role: Role, company?: string | null, type?: string) {
  let where: Prisma.PaymentRequestWhereInput = {};

  if (role === "LINE_MANAGER") {
    // Standard LM_REVIEW approvals + SPVs awaiting this LM's approval (Faculty Payments or NC
    // Line Manager approval - this query is entity-agnostic, scoped purely by lineManagerId)
    where = {
      OR: [
        { status: "LM_REVIEW", requester: { lineManagerId: userId } },
        { status: "SPV_AWAITING_LM_APPROVAL", requestType: "SUPPLIER_PAYMENT", requester: { lineManagerId: userId } },
      ],
    };
  } else if (role === "FINANCE_DIRECTOR") {
    // Standard FD approvals + SPV vouchers awaiting the FD signature (FD is global)
    where = {
      OR: [
        { status: "FD_REVIEW" },
        { status: "SPV_AWAITING_FD", requestType: "SUPPLIER_PAYMENT" },
      ],
    };
  } else if (role === "CEO" || role === "COO" || role === "CHAIRMAN") {
    // Standard exec approvals + SPV vouchers awaiting this exec's signature
    where = {
      OR: [
        { status: "EXEC_REVIEW", assignedExecId: userId },
        { status: "SPV_AWAITING_APPROVAL", requestType: "SUPPLIER_PAYMENT", assignedExecId: userId },
      ],
    };
  } else if (role === "FINANCE_TEAM") {
    // SPV vouchers awaiting Finance verification for this member's entity.
    // FD-submitted vouchers (requester has no company) are visible to both entities' FT.
    const requesterFilter: Prisma.UserWhereInput = company
      ? { OR: [{ company: company as Company }, { role: "FINANCE_DIRECTOR" }] }
      : {};
    where = {
      status: "SPV_AWAITING_VERIFICATION",
      requestType: "SUPPLIER_PAYMENT",
      requester: requesterFilter,
    };
  } else if (role === "HEAD_OF_ACADEMICS") {
    // Faculty Payments awaiting the Head of Academics' approval. Not scoped by company/department -
    // there is currently exactly one Head of Academics, global to this stage, same minimal scoping
    // as FINANCE_DIRECTOR's FD_REVIEW branch above. See loadActingVoucher's isHoaStage comment in
    // app/actions/vouchers.ts for the same caveat if a second Head of Academics is ever added.
    where = { status: "SPV_AWAITING_HOA_APPROVAL", requestType: "SUPPLIER_PAYMENT" };
  } else {
    return [];
  }

  if (type) {
    where = { AND: [where, typeFilter(type)] };
  }

  return db.paymentRequest.findMany({
    where,
    select: {
      id: true,
      requestNumber: true,
      description: true,
      vendor: true,
      payeeName: true,
      amount: true,
      currency: true,
      status: true,
      requestType: true,
      billingCycle: true,
      totalCycles: true,
      currentCycle: true,
      createdAt: true,
      requester: { select: { name: true, company: true, department: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}
