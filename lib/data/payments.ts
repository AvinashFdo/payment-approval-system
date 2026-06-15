import { db } from "@/lib/db";

const PAGE_SIZE = 5;

function buildSearchFilter(search?: string) {
  if (!search) return {};
  return {
    OR: [
      { description:     { contains: search, mode: "insensitive" as const } },
      { requestNumber:   { contains: search, mode: "insensitive" as const } },
      { requester: { name: { contains: search, mode: "insensitive" as const } } },
    ],
  };
}

export async function getAssignedPayments(userId: string, search?: string, page = 1) {
  const where = {
    assignedFinanceMemberId: userId,
    status: "PENDING_PAYMENT" as const,
    ...buildSearchFilter(search),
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

export async function getPaymentForProcessing(id: string, userId: string) {
  const request = await db.paymentRequest.findUnique({
    where: { id },
    include: {
      requester: { select: { name: true, company: true, department: true } },
      approvals: {
        include: { approver: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      assignedFinanceMember: { select: { id: true, name: true } },
      creditCard: true,
      receipt: true,
      recurringCycles: {
        orderBy: { cycleNumber: "asc" },
      },
    },
  });

  if (!request) return null;
  if (request.assignedFinanceMemberId !== userId) return null;
  if (request.status !== "PENDING_PAYMENT") return null;

  return request;
}

export async function getCompletedPayments(userId: string, search?: string, page = 1) {
  const where = {
    assignedFinanceMemberId: userId,
    status: "COMPLETED" as const,
    ...buildSearchFilter(search),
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

export async function getPaymentTypeCounts(userId: string) {
  const [creditCard, reimbursement, pending, completed] = await Promise.all([
    db.paymentRequest.count({
      where: { assignedFinanceMemberId: userId, requestType: "PAYMENT" },
    }),
    db.paymentRequest.count({
      where: { assignedFinanceMemberId: userId, requestType: "REIMBURSEMENT" },
    }),
    db.paymentRequest.count({
      where: { assignedFinanceMemberId: userId, status: "PENDING_PAYMENT" },
    }),
    db.paymentRequest.count({
      where: { assignedFinanceMemberId: userId, status: "COMPLETED" },
    }),
  ]);
  return { creditCard, reimbursement, pending, completed };
}

export type AssignedPayment  = Awaited<ReturnType<typeof getAssignedPayments>>["requests"][number];
export type CompletedPayment = Awaited<ReturnType<typeof getCompletedPayments>>["requests"][number];
export type PaymentForProcessing = NonNullable<Awaited<ReturnType<typeof getPaymentForProcessing>>>;
