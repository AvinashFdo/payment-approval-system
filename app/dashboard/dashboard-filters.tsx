"use client";

import { useState } from "react";
import { useLiveFilters } from "@/lib/hooks/use-live-filters";
import { humanDepartment } from "@/lib/format";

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
  statusParam:     string;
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

  return (
    <form method="GET">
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

        {/* Custom date range - only visible when period === "custom" */}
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

        {/* Company - auto-submits to reload filtered department list */}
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
          <select name="department" defaultValue={departmentParam} autoComplete="off" className={SELECT_CLS}>
            <option value="">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{humanDepartment(d)}</option>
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
        </div>
      </div>
    </form>
  );
}

// ── Status filter - rendered inline in the Requests table header ───────────────

const STATUS_TABLE_OPTIONS = [
  { value: "",                label: "All Statuses" },
  { value: "SUBMITTED",      label: "Submitted" },
  { value: "LM_REVIEW",      label: "Awaiting LM Approval" },
  { value: "EXEC_REVIEW",    label: "Awaiting Exec Approval" },
  { value: "FD_REVIEW",      label: "Awaiting FD Approval" },
  { value: "PENDING_PAYMENT",label: "Pending Payment" },
  { value: "COMPLETED",      label: "Completed" },
  { value: "REJECTED",       label: "Rejected" },
  { value: "WITHDRAWN",      label: "Withdrawn" },
  { value: "CHANGES_REQUESTED", label: "Changes Requested" },
  { value: "CANCELLED",      label: "Cancelled" },
  { value: "SPV_AWAITING_VERIFICATION", label: "Awaiting Finance Verification" },
  { value: "SPV_AWAITING_APPROVAL",     label: "Awaiting Executive Signature" },
  { value: "SPV_AWAITING_FD",           label: "Awaiting FD Signature" },
  { value: "SPV_AWAITING_LM_APPROVAL",  label: "Awaiting LM Signature" },
  { value: "SPV_AWAITING_HOA_APPROVAL", label: "Awaiting HOA Signature" },
];

interface StatusFilterProps {
  statusParam: string;
}

export function StatusFilter({ statusParam }: StatusFilterProps) {
  const { setParam, getParam } = useLiveFilters({});
  const currentStatus = getParam("status", statusParam);

  return (
    <select
      value={currentStatus}
      onChange={(e) => setParam("status", e.target.value)}
      className="h-8 w-full sm:w-auto rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
    >
      {STATUS_TABLE_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}

// ── Type filter - rendered inline in the Requests table header, next to StatusFilter ──

const TYPE_TABLE_OPTIONS = [
  { value: "",                  label: "All Types" },
  { value: "PAYMENT",           label: "Credit Card Payment Request" },
  { value: "REIMBURSEMENT",     label: "Expense Reimbursement" },
  { value: "SUPPLIER_PAYMENT",  label: "Supplier Payment" },
];

interface TypeFilterProps {
  typeParam: string;
}

export function TypeFilter({ typeParam }: TypeFilterProps) {
  const { setParam, getParam } = useLiveFilters({});
  const currentType = getParam("type", typeParam);

  return (
    <select
      value={currentType}
      onChange={(e) => setParam("type", e.target.value)}
      className="h-8 w-full sm:w-auto rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
    >
      {TYPE_TABLE_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  );
}
