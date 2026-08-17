"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/spinner";
import { useLiveFilters } from "@/lib/hooks/use-live-filters";
import { REQUEST_TYPE_OPTIONS } from "@/lib/constants/request-types";

const COMPANIES = [
  { value: "", label: "All Companies" },
  { value: "NEXT_EDUCATION_GROUP", label: "NEXT Education Group" },
  { value: "NEXT_CAMPUS", label: "NEXT Campus" },
];

const STATUSES = [
  { value: "", label: "All Statuses" },
  { value: "SUBMITTED", label: "Submitted" },
  { value: "LM_REVIEW", label: "Awaiting LM Approval" },
  { value: "EXEC_REVIEW", label: "Awaiting Executive Approval" },
  { value: "FD_REVIEW", label: "Awaiting FD Approval" },
  { value: "PENDING_PAYMENT", label: "Pending Payment" },
  { value: "COMPLETED", label: "Completed" },
  { value: "REJECTED", label: "Rejected" },
  { value: "WITHDRAWN", label: "Withdrawn" },
  { value: "CHANGES_REQUESTED", label: "Changes Requested" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "SPV_AWAITING_VERIFICATION", label: "Awaiting Finance Verification" },
  { value: "SPV_AWAITING_APPROVAL", label: "Awaiting Executive Signature" },
  { value: "SPV_AWAITING_FD", label: "Awaiting FD Signature" },
  { value: "SPV_AWAITING_LM_APPROVAL", label: "Awaiting LM Signature" },
  { value: "SPV_AWAITING_HOA_APPROVAL", label: "Awaiting HOA Signature" },
];

interface Props {
  search: string;
  company: string;
  status: string;
  type: string;
}

export function AllRequestsFilters({ search, company, status, type }: Props) {
  const { searchValues, setSearchField, setParam, getParam, isPending } = useLiveFilters({ search });

  const currentCompany = getParam("company", company);
  const currentStatus = getParam("status", status);
  const currentType = getParam("type", type);

  return (
    <div className="mb-5">
      <div className="flex flex-col sm:flex-row flex-wrap gap-2">
        <div className="relative flex-1 sm:max-w-xs w-full">
          <input
            value={searchValues.search}
            onChange={(e) => setSearchField("search", e.target.value)}
            placeholder="Search by description, vendor, requester or ID…"
            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {isPending && (
            <Spinner className="absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>
        <select
          value={currentCompany}
          onChange={(e) => setParam("company", e.target.value)}
          className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {COMPANIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <select
          value={currentStatus}
          onChange={(e) => setParam("status", e.target.value)}
          className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select
          value={currentType}
          onChange={(e) => setParam("type", e.target.value)}
          className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {REQUEST_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {(searchValues.search || currentCompany || currentStatus || currentType) && (
          <Link href="/requests">
            <Button type="button" variant="ghost">Clear</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
