import { db } from "@/lib/db";
import type { Company, RequestStatus, RequestType } from "@prisma/client";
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
    oneTimeCompletedGroups,
    completedCycles,
    periodCreated,
    prevPeriodCreated,
    prevPeriodExec,
  ] = await Promise.all([
    db.paymentRequest.count({ where: { ...co, status: "LM_REVIEW",       createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW",     createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "FD_REVIEW",       createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "PENDING_PAYMENT", createdAt: dateFilter } }),
    // One-time (non-recurring) completed requests only
    db.paymentRequest.groupBy({
      by: ["currency"],
      where: {
        ...co,
        status: "COMPLETED",
        updatedAt: dateFilter,
        OR: [{ totalCycles: null }, { totalCycles: { lte: 1 } }],
      },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    // Each completed recurring cycle counts as one payment
    db.recurringCycle.findMany({
      where: {
        status: "COMPLETED",
        completedAt: dateFilter,
        request: { ...co },
      },
      select: {
        request: { select: { amount: true, currency: true } },
      },
    }),
    db.paymentRequest.count({ where: { ...co, createdAt: dateFilter } }),
    db.paymentRequest.count({ where: { ...co, createdAt: prevFilter } }),
    db.paymentRequest.count({ where: { ...co, status: "EXEC_REVIEW", createdAt: prevFilter } }),
  ]);

  // Merge one-time completions + recurring cycle completions by currency
  const currencyMap = new Map<string, { total: number; count: number }>();
  for (const g of oneTimeCompletedGroups) {
    currencyMap.set(g.currency, {
      total: Number(g._sum.amount ?? 0),
      count: g._count._all,
    });
  }
  for (const cycle of completedCycles) {
    const { currency, amount } = cycle.request;
    const prev = currencyMap.get(currency) ?? { total: 0, count: 0 };
    currencyMap.set(currency, {
      total: prev.total + Number(amount),
      count: prev.count + 1,
    });
  }

  const byCurrency = Array.from(currencyMap.entries())
    .map(([currency, { total, count }]) => ({ currency, total, count }))
    .sort((a, b) => a.currency.localeCompare(b.currency));

  const completedCount = byCurrency.reduce((sum, g) => sum + g.count, 0);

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
      byCurrency,
      count:  completedCount,
      // % change is omitted - summing mixed currencies gives a misleading total
      change: null as number | null,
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
  currency: string = "USD",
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
          where: { ...co, currency, createdAt: { gte: start, lte: end } },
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
        where: { ...co, currency, createdAt: { gte: start, lte: end } },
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
  page: number = 1,
  pageSize: number = 10,
  type?: RequestType,
) {
  const co         = buildWhere(company, department);
  const dateFilter = periodRange
    ? { createdAt: { gte: periodRange.start, lte: periodRange.end } }
    : {};
  const statusFilter = status ? { status } : {};
  const typeFilter   = type ? { requestType: type } : {};
  const where = { ...co, ...dateFilter, ...statusFilter, ...typeFilter };
  const resolvedWhere = Object.keys(where).length > 0 ? where : {};

  const [requests, totalCount] = await Promise.all([
    db.paymentRequest.findMany({
      where: resolvedWhere,
      select: {
        id: true,
        requestNumber: true,
        requestType: true,
        description: true,
        vendor: true,
        amount: true,
        currency: true,
        status: true,
        budgetStatus: true,
        totalCycles: true,
        currentCycle: true,
        createdAt: true,
        requester:             { select: { name: true, company: true } },
        assignedFinanceMember: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.paymentRequest.count({ where: resolvedWhere }),
  ]);

  return { requests, totalCount, page, pageSize };
}

// ── Exported types ────────────────────────────────────────────────────────────

export type DashboardKpis    = Awaited<ReturnType<typeof getDashboardKpis>>;
export type StatusBreakdown  = Awaited<ReturnType<typeof getStatusBreakdown>>;
export type RecentRequests   = Awaited<ReturnType<typeof getRecentRequests>>;
