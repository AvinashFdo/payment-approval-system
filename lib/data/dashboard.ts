import { db } from "@/lib/db";
import type { Company, RequestStatus } from "@prisma/client";
import {
  startOfMonth, endOfMonth, startOfDay, endOfDay,
  startOfYear, subMonths, addDays, differenceInDays, format,
} from "date-fns";

// ── Helpers ───────────────────────────────────────────────────────────────────

function pctChange(current: number, prev: number): number | null {
  if (prev === 0) return null;
  return Math.round(((current - prev) / prev) * 100);
}

function buildWhere(company?: Company, department?: string) {
  return {
    ...(company ? { company } : {}),
    ...(department ? { requester: { department } } : {}),
  };
}

// ── Period range ──────────────────────────────────────────────────────────────

export type PeriodRange = { start: Date; end: Date };

export function getPeriodRange(
  period?: string,
  dateFrom?: string,
  dateTo?: string,
): PeriodRange {
  const now = new Date();
  switch (period) {
    case "last_month": {
      const d = subMonths(now, 1);
      return { start: startOfMonth(d), end: endOfMonth(d) };
    }
    case "last_3_months":
      return { start: startOfMonth(subMonths(now, 3)), end: endOfDay(now) };
    case "last_6_months":
      return { start: startOfMonth(subMonths(now, 6)), end: endOfDay(now) };
    case "this_year":
      return { start: startOfYear(now), end: endOfDay(now) };
    case "custom":
      return {
        start: dateFrom ? startOfDay(new Date(dateFrom)) : startOfMonth(now),
        end:   dateTo   ? endOfDay(new Date(dateTo))     : endOfDay(now),
      };
    default: // this_month
      return { start: startOfMonth(now), end: endOfDay(now) };
  }
}

// ── KPIs ──────────────────────────────────────────────────────────────────────

export async function getDashboardKpis(
  company?: Company,
  department?: string,
  periodRange?: PeriodRange,
) {
  const range = periodRange ?? getPeriodRange();
  const co    = buildWhere(company, department);

  const dateFilter = { gte: range.start, lte: range.end };

  // Previous equivalent period for % change
  const periodMs   = range.end.getTime() - range.start.getTime();
  const prevEnd    = new Date(range.start.getTime() - 1);
  const prevStart  = new Date(range.start.getTime() - periodMs);
  const prevFilter = { gte: prevStart, lte: prevEnd };

  const [
    lmReviewCount,
    execReviewCount,
    fdReviewCount,
    pendingPaymentCount,
    periodCompleted,
    prevPeriodCompleted,
    periodCreated,
    prevPeriodCreated,
    prevPeriodExec,
  ] = await Promise.all([
    db.paymentRequest.count({ where: { ...co, status: "LM_REVIEW",       createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW",     createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "FD_REVIEW",       createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "PENDING_PAYMENT", createdAt: dateFilter } }),
    db.paymentRequest.aggregate({
      where: { ...co, status: "COMPLETED", updatedAt: dateFilter },
      _sum: { amount: true }, _count: true,
    }),
    db.paymentRequest.aggregate({
      where: { ...co, status: "COMPLETED", updatedAt: prevFilter },
      _sum: { amount: true },
    }),
    db.paymentRequest.count({ where: { ...co, createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, createdAt: prevFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW", createdAt: prevFilter } }),
  ]);

  return {
    newRequests: {
      value:  lmReviewCount,
      change: pctChange(periodCreated, prevPeriodCreated),
    },
    awaitingExecApproval: {
      value:  execReviewCount,
      change: pctChange(execReviewCount, prevPeriodExec),
    },
    pendingApproval: {
      value:  fdReviewCount,
      change: null as number | null,
    },
    pendingPayment: {
      value:  pendingPaymentCount,
      change: null as number | null,
    },
    completedThisPeriod: {
      value:  Number(periodCompleted._sum.amount ?? 0),
      count:  periodCompleted._count as number,
      change: pctChange(
        Number(periodCompleted._sum.amount ?? 0),
        Number(prevPeriodCompleted._sum.amount ?? 0),
      ),
    },
  };
}

// ── Status breakdown ──────────────────────────────────────────────────────────

export async function getStatusBreakdown(
  company?: Company,
  department?: string,
  periodRange?: PeriodRange,
) {
  const co         = buildWhere(company, department);
  const dateFilter = periodRange
    ? { createdAt: { gte: periodRange.start, lte: periodRange.end } }
    : {};
  const where = { ...co, ...dateFilter };

  const groups = await db.paymentRequest.groupBy({
    by: ["status"],
    ...(Object.keys(where).length > 0 ? { where } : {}),
    _count: { _all: true },
  });
  return groups.map((g) => ({
    status: g.status as RequestStatus,
    count:  g._count._all,
  }));
}

// ── Volume chart ──────────────────────────────────────────────────────────────

export type MonthlyVolume = { month: string; amount: number }[];

export async function getMonthlyVolume(
  company?: Company,
  department?: string,
  periodRange?: PeriodRange,
): Promise<{ data: MonthlyVolume; granularity: "daily" | "monthly" }> {
  const range       = periodRange ?? getPeriodRange();
  const co          = buildWhere(company, department);
  const days        = differenceInDays(range.end, range.start) + 1;
  const granularity = days < 60 ? "daily" : "monthly";

  if (granularity === "daily") {
    const buckets = Array.from({ length: days }, (_, i) => {
      const d = addDays(range.start, i);
      return { label: format(d, "MMM d"), start: startOfDay(d), end: endOfDay(d) };
    });
    const data = await Promise.all(
      buckets.map(async ({ label, start, end }) => {
        const agg = await db.paymentRequest.aggregate({
          where: { ...co, currency: "USD", createdAt: { gte: start, lte: end } },
          _sum: { amount: true },
        });
        return { month: label, amount: Number(agg._sum.amount ?? 0) };
      }),
    );
    return { data, granularity: "daily" };
  }

  // Monthly buckets spanning the range
  const buckets: { label: string; start: Date; end: Date }[] = [];
  let cursor = startOfMonth(range.start);
  while (cursor <= range.end) {
    const mEnd = endOfMonth(cursor);
    buckets.push({
      label: format(cursor, "MMM yy"),
      start: cursor,
      end:   mEnd,
    });
    cursor = startOfMonth(addDays(mEnd, 1));
  }
  const data = await Promise.all(
    buckets.map(async ({ label, start, end }) => {
      const agg = await db.paymentRequest.aggregate({
        where: { ...co, currency: "USD", createdAt: { gte: start, lte: end } },
        _sum: { amount: true },
      });
      return { month: label, amount: Number(agg._sum.amount ?? 0) };
    }),
  );
  return { data, granularity: "monthly" };
}

// ── Recent requests ───────────────────────────────────────────────────────────

export async function getRecentRequests(
  company?: Company,
  department?: string,
  periodRange?: PeriodRange,
  status?: RequestStatus,
) {
  const co         = buildWhere(company, department);
  const dateFilter = periodRange
    ? { createdAt: { gte: periodRange.start, lte: periodRange.end } }
    : {};
  const statusFilter = status ? { status } : {};
  const where = { ...co, ...dateFilter, ...statusFilter };

  return db.paymentRequest.findMany({
    where: Object.keys(where).length > 0 ? where : {},
    select: {
      id: true,
      requestNumber: true,
      description: true,
      vendor: true,
      amount: true,
      currency: true,
      status: true,
      budgetStatus: true,
      createdAt: true,
      requester:            { select: { name: true, company: true } },
      assignedFinanceMember: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

// ── Exported types ────────────────────────────────────────────────────────────

export type DashboardKpis    = Awaited<ReturnType<typeof getDashboardKpis>>;
export type StatusBreakdown  = Awaited<ReturnType<typeof getStatusBreakdown>>;
export type RecentRequests   = Awaited<ReturnType<typeof getRecentRequests>>;
