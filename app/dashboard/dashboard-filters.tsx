"use client";

import { useState, useRef } from "react";

const PERIOD_OPTIONS = [
  { value: "this_month",    label: "This Month" },
  { value: "last_month",    label: "Last Month" },
  { value: "last_3_months", label: "Last 3 Months" },
  { value: "last_6_months", label: "Last 6 Months" },
  { value: "this_year",     label: "This Year" },
  { value: "custom",        label: "Custom Range" },
];

interface Props {
  periodParam:     string;
  dateFromParam:   string;
  dateToParam:     string;
  companyParam:    string;
  departmentParam: string;
  departments:     string[];
  isFiltered:      boolean;
}

const SELECT_CLS =
  "h-9 w-full rounded-md border border-gray-200 bg-white px-2 text-sm text-gray-700 " +
  "focus:outline-none focus:ring-2 focus:ring-indigo-500";
const LABEL_CLS = "block text-xs font-medium text-gray-500 mb-1";

export function DashboardFilters({
  periodParam, dateFromParam, dateToParam,
  companyParam, departmentParam, departments, isFiltered,
}: Props) {
  const [period, setPeriod] = useState(periodParam || "this_month");
  const formRef = useRef<HTMLFormElement>(null);

  function buildExportUrl() {
    const form = formRef.current;
    if (!form) return "/api/dashboard/export";
    const data = new FormData(form);
    const params = new URLSearchParams();
    data.forEach((v, k) => {
      if (v) params.set(k, String(v));
    });
    // period is controlled state
    params.set("period", period);
    return `/api/dashboard/export?${params.toString()}`;
  }

  return (
    <form method="GET" ref={formRef}>
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3">
        {/* Period */}
        <div className="w-full sm:w-40 flex-shrink-0">
          <label className={LABEL_CLS}>Period</label>
          <select
            name="period"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className={SELECT_CLS}
          >
            {PERIOD_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>

        {/* Custom date range — only visible when period === "custom" */}
        {period === "custom" && (
          <>
            <div className="w-full sm:w-40 flex-shrink-0">
              <label className={LABEL_CLS}>From</label>
              <input
                type="date"
                name="dateFrom"
                defaultValue={dateFromParam}
                className={`${SELECT_CLS} px-3`}
              />
            </div>
            <div className="w-full sm:w-40 flex-shrink-0">
              <label className={LABEL_CLS}>To</label>
              <input
                type="date"
                name="dateTo"
                defaultValue={dateToParam}
                className={`${SELECT_CLS} px-3`}
              />
            </div>
          </>
        )}

        {/* Company — auto-submits to reload filtered department list */}
        <div className="w-full sm:w-52 flex-shrink-0">
          <label className={LABEL_CLS}>Company</label>
          <select
            name="company"
            defaultValue={companyParam}
            className={SELECT_CLS}
            onChange={(e) => {
              const form = e.target.closest("form");
              const deptSelect = form?.querySelector(
                "select[name='department']",
              ) as HTMLSelectElement | null;
              if (deptSelect) deptSelect.value = "";
              form?.submit();
            }}
          >
            <option value="">All Companies</option>
            <option value="NEXT_EDUCATION_GROUP">NEXT Education Group</option>
            <option value="NEXT_CAMPUS">NEXT Campus</option>
          </select>
        </div>

        {/* Department */}
        <div className="w-full sm:w-52 flex-shrink-0">
          <label className={LABEL_CLS}>Department</label>
          <select name="department" defaultValue={departmentParam} className={SELECT_CLS}>
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 sm:items-end">
          <button
            type="submit"
            className="h-9 flex-1 sm:flex-none rounded-md bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Apply
          </button>
          {isFiltered && (
            <a
              href="/dashboard"
              className="h-9 flex items-center justify-center flex-1 sm:flex-none rounded-md border border-gray-200 px-3 text-sm text-gray-600 hover:bg-gray-50"
            >
              Clear
            </a>
          )}
          <a
            href={buildExportUrl()}
            onClick={(e) => {
              (e.currentTarget as HTMLAnchorElement).href = buildExportUrl();
            }}
            className="h-9 flex items-center justify-center gap-1.5 flex-1 sm:flex-none rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-600 hover:bg-gray-50"
            download
          >
            <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 10v6m0 0l-3-3m3 3l3-3M3 17V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
            </svg>
            Export CSV
          </a>
        </div>
      </div>
    </form>
  );
}
