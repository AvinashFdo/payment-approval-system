import { db } from "@/lib/db";

export async function getAssignedPayments(userId: string) {
  return db.paymentRequest.findMany({
    where: {
      assignedFinanceMemberId: userId,
      status: "PENDING_PAYMENT",
      requesterId: { not: userId },
    },
    include: {
      requester: { select: { name: true, company: true } },
    },
    orderBy: { neededByDate: "asc" },
  });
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

export async function getCompletedPayments(userId: string) {
  return db.paymentRequest.findMany({
    where: {
      assignedFinanceMemberId: userId,
      status: "COMPLETED",
    },
    include: {
      requester: { select: { name: true, company: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getPaymentTypeCounts(userId: string) {
  const [creditCard, reimbursement] = await Promise.all([
    db.paymentRequest.count({
      where: { assignedFinanceMemberId: userId, requestType: "PAYMENT" },
    }),
    db.paymentRequest.count({
      where: { assignedFinanceMemberId: userId, requestType: "REIMBURSEMENT" },
    }),
  ]);
  return { creditCard, reimbursement };
}

export type AssignedPayment = Awaited<ReturnType<typeof getAssignedPayments>>[number];
export type CompletedPayment = Awaited<ReturnType<typeof getCompletedPayments>>[number];
export type PaymentForProcessing = NonNullable<
  Awaited<ReturnType<typeof getPaymentForProcessing>>
>;
