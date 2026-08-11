"use client";

import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  LineChart, Line, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { useRouter, useSearchParams } from "next/navigation";
import { STATUS_LABEL } from "@/lib/format";
import type { StatusBreakdown, MonthlyVolume } from "@/lib/data/dashboard";

const STATUS_COLOR: Record<string, string> = {
  SUBMITTED:         "#475569",
  LM_REVIEW:         "#d97706",
  EXEC_REVIEW:       "#ea580c",
  FD_REVIEW:         "#7c3aed",
  PENDING_PAYMENT:   "#2563eb",
  COMPLETED:         "#16a34a",
  REJECTED:          "#dc2626",
  WITHDRAWN:         "#9ca3af",
  CHANGES_REQUESTED: "#ca8a04",
  CANCELLED:                 "#991b1b",
  SPV_AWAITING_VERIFICATION: "#0d9488",
  SPV_AWAITING_APPROVAL:     "#ea580c",
  SPV_AWAITING_FD:           "#7c3aed",
  // Faculty Payments (DXB Operations only) - Stage 1: color only, no routing/behavior yet
  SPV_AWAITING_LM_APPROVAL:  "#0891b2",
  SPV_AWAITING_HOA_APPROVAL: "#c026d3",
};

const CURRENCIES = ["USD", "LKR", "AED"] as const;
type SupportedCurrency = (typeof CURRENCIES)[number];

const CURRENCY_SYMBOL: Record<SupportedCurrency, string> = {
  USD: "$",
  LKR: "LKR ",
  AED: "AED ",
};

interface Props {
  statusData:      StatusBreakdown;
  volumeData:      MonthlyVolume;
  total:           number;
  granularity:     "daily" | "monthly";
  volumeCurrency:  string;
}

export function DashboardCharts({ statusData, volumeData, total, granularity, volumeCurrency }: Props) {
  const router       = useRouter();
  const searchParams = useSearchParams();

  const activeCurrency: SupportedCurrency =
    CURRENCIES.includes(volumeCurrency as SupportedCurrency)
      ? (volumeCurrency as SupportedCurrency)
      : "USD";

  const symbol = CURRENCY_SYMBOL[activeCurrency];

  function yAxisTick(v: unknown): string {
    const n = Number(v);
    if (n >= 1_000_000) return `${symbol}${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000)     return `${symbol}${(n / 1_000).toFixed(0)}K`;
    return `${symbol}${n}`;
  }

  function handleCurrencyChange(cur: SupportedCurrency) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("volumeCurrency", cur);
    router.push(`?${params.toString()}`);
  }

  const pieData = statusData.map((s) => ({
    name:  STATUS_LABEL[s.status] ?? s.status,
    value: s.count,
    color: STATUS_COLOR[s.status] ?? "#9ca3af",
  }));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* ── Donut: status breakdown ─────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-300 p-6 shadow-sm">
        <h2 className="text-sm font-semibold text-gray-700 mb-1">Request Status Breakdown</h2>
        <p className="text-xs text-gray-400 mb-4">All requests by current status</p>

        <div className="relative h-[200px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                cx="50%"
                cy="50%"
                innerRadius={65}
                outerRadius={90}
                dataKey="value"
                paddingAngle={2}
                startAngle={90}
                endAngle={-270}
              >
                {pieData.map((entry, i) => (
                  <Cell key={i} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip
                formatter={(value: unknown) => [String(value), "Requests"]}
                contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }}
              />
            </PieChart>
          </ResponsiveContainer>
          {/* Center label - positioned absolutely over the SVG */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-3xl font-bold text-gray-900">{total}</span>
            <span className="text-xs text-gray-400 mt-0.5">Total</span>
          </div>
        </div>

        {/* Custom legend */}
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
          {pieData.map((entry) => (
            <div key={entry.name} className="flex items-center gap-1.5 min-w-0">
              <div
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              <span className="truncate text-xs text-gray-600">{entry.name}</span>
              <span className="ml-auto shrink-0 text-xs font-semibold text-gray-800">
                {entry.value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ── Line: volume chart ──────────────────────────────────────────── */}
      <div className="bg-white rounded-xl border border-gray-300 p-6 shadow-sm">
        {/* Title row with currency pill toggle */}
        <div className="flex items-start justify-between gap-3 mb-1">
          <h2 className="text-sm font-semibold text-gray-700">
            {granularity === "daily" ? "Daily Request Volume" : "Monthly Request Volume"}
          </h2>
          {/* Currency pill toggle */}
          <div className="flex items-center rounded-lg border border-gray-200 overflow-hidden shrink-0">
            {CURRENCIES.map((cur) => (
              <button
                key={cur}
                onClick={() => handleCurrencyChange(cur)}
                className={[
                  "px-2.5 py-1 text-xs font-semibold transition-colors",
                  cur === activeCurrency
                    ? "bg-indigo-600 text-white"
                    : "bg-white text-gray-500 hover:bg-gray-50",
                ].join(" ")}
              >
                {cur}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-gray-400 mb-4">
          {activeCurrency} requests only
        </p>

        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={volumeData}
              margin={{ top: 4, right: 8, bottom: 0, left: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#f3f4f6" vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#9ca3af" }}
                axisLine={false}
                tickLine={false}
                tickFormatter={yAxisTick}
                width={52}
              />
              <Tooltip
                formatter={(value: unknown) => [
                  `${symbol}${Number(value).toLocaleString()}`,
                  "Total Amount",
                ]}
                contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb" }}
              />
              <Line
                type="monotone"
                dataKey="amount"
                stroke="#6366f1"
                strokeWidth={2.5}
                dot={{ fill: "#6366f1", r: 4, strokeWidth: 0 }}
                activeDot={{ r: 6, strokeWidth: 0 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
