import { db } from "@/lib/db";
import type { Company, RequestStatus } from "@prisma/client";

function pctChange(current: number, prev: number): number | null {
  if (prev === 0) return null;
  return Math.round(((current - prev) / prev) * 100);
}

function monthRange(year: number, month: number) {
  return {
    gte: new Date(year, month, 1),
    lt: new Date(year, month + 1, 1),
  };
}

function buildWhere(company?: Company, department?: string) {
  return {
    ...(company ? { company } : {}),
    ...(department ? { requester: { department } } : {}),
  };
}

export async function getDashboardKpis(company?: Company, department?: string) {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const thisMonth = monthRange(y, m);
  const lastMonth = monthRange(y, m - 1);
  const co = buildWhere(company, department);

  const [
    lmReviewCount,
    execReviewCount,
    fdReviewCount,
    pendingPaymentCount,
    thisMonthCompleted,
    lastMonthCompleted,
    thisMonthCreated,
    lastMonthCreated,
    thisMonthExec,
    lastMonthExec,
  ] = await Promise.all([
    db.paymentRequest.count({ where: { ...co, status: "LM_REVIEW" } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW" } }),
    db.paymentRequest.count({ where: { ...co, status: "FD_REVIEW" } }),
    db.paymentRequest.count({ where: { ...co, status: "PENDING_PAYMENT" } }),
    db.paymentRequest.aggregate({
      where: { ...co, status: "COMPLETED", updatedAt: thisMonth },
      _sum: { amount: true },
      _count: true,
    }),
    db.paymentRequest.aggregate({
      where: { ...co, status: "COMPLETED", updatedAt: lastMonth },
      _sum: { amount: true },
    }),
    db.paymentRequest.count({ where: { ...co, createdAt: thisMonth } }),
    db.paymentRequest.count({ where: { ...co, createdAt: lastMonth } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW", createdAt: thisMonth } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW", createdAt: lastMonth } }),
  ]);

  return {
    newRequests: {
      value: lmReviewCount,
      change: pctChange(thisMonthCreated, lastMonthCreated),
    },
    awaitingExecApproval: {
      value: execReviewCount,
      change: pctChange(thisMonthExec, lastMonthExec),
    },
    pendingApproval: {
      value: fdReviewCount,
      change: null as number | null,
    },
    pendingPayment: {
      value: pendingPaymentCount,
      change: null as number | null,
    },
    completedThisMonth: {
      value: Number(thisMonthCompleted._sum.amount ?? 0),
      count: thisMonthCompleted._count as number,
      change: pctChange(
        Number(thisMonthCompleted._sum.amount ?? 0),
        Number(lastMonthCompleted._sum.amount ?? 0),
      ),
    },
  };
}

export async function getStatusBreakdown(company?: Company, department?: string) {
  const co = buildWhere(company, department);
  const groups = await db.paymentRequest.groupBy({
    by: ["status"],
    ...(Object.keys(co).length > 0 ? { where: co } : {}),
    _count: { _all: true },
  });
  return groups.map((g) => ({
    status: g.status as RequestStatus,
    count: g._count._all,
  }));
}

export async function getMonthlyVolume(company?: Company, department?: string) {
  const now = new Date();
  const co = buildWhere(company, department);
  const months = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    return {
      label: d.toLocaleDateString("en-US", { month: "short", year: "2-digit" }),
      start: new Date(d.getFullYear(), d.getMonth(), 1),
      end: new Date(d.getFullYear(), d.getMonth() + 1, 1),
    };
  });

  const results = await Promise.all(
    months.map(async ({ label, start, end }) => {
      const agg = await db.paymentRequest.aggregate({
        where: { ...co, createdAt: { gte: start, lt: end } },
        _sum: { amount: true },
      });
      return { month: label, amount: Number(agg._sum.amount ?? 0) };
    })
  );
  return results;
}

export async function getRecentRequests(company?: Company, department?: string) {
  const co = buildWhere(company, department);
  return db.paymentRequest.findMany({
    where: Object.keys(co).length > 0 ? co : {},
    select: {
      id: true,
      description: true,
      vendor: true,
      amount: true,
      currency: true,
      status: true,
      budgetStatus: true,
      createdAt: true,
      requester: { select: { name: true, company: true } },
      assignedFinanceMember: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
}

export type DashboardKpis = Awaited<ReturnType<typeof getDashboardKpis>>;
export type StatusBreakdown = Awaited<ReturnType<typeof getStatusBreakdown>>;
export type MonthlyVolume = Awaited<ReturnType<typeof getMonthlyVolume>>;
export type RecentRequests = Awaited<ReturnType<typeof getRecentRequests>>;
