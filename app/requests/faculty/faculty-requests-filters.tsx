"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/spinner";
import { useLiveFilters } from "@/lib/hooks/use-live-filters";
import { STATUS_LABEL } from "@/lib/format";
import type { RequestStatus } from "@prisma/client";

// Every status a Faculty Payment can actually reach - deliberately a subset of RequestStatus,
// not every value in the enum (e.g. SUBMITTED, LM_REVIEW, EXEC_REVIEW, FD_REVIEW, CANCELLED,
// SPV_AWAITING_APPROVAL never apply to a Faculty Payment).
const FACULTY_STATUS_OPTIONS: RequestStatus[] = [
  "SPV_AWAITING_LM_APPROVAL", "SPV_AWAITING_VERIFICATION", "SPV_AWAITING_HOA_APPROVAL",
  "SPV_AWAITING_FD", "PENDING_PAYMENT", "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED",
];

interface Props {
  search: string;
  status: string;
}

export function FacultyRequestsFilters({ search, status }: Props) {
  const { searchValues, setSearchField, setParam, getParam, isPending } = useLiveFilters({ search });

  const currentStatus = getParam("status", status);

  return (
    <div className="mb-5">
      <div className="flex flex-col sm:flex-row flex-wrap gap-2">
        <div className="relative flex-1 sm:max-w-sm w-full">
          <input
            value={searchValues.search}
            onChange={(e) => setSearchField("search", e.target.value)}
            placeholder="Search by description, payee, requester or ID…"
            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {isPending && (
            <Spinner className="absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>
        <select
          value={currentStatus}
          onChange={(e) => setParam("status", e.target.value)}
          className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">All Statuses</option>
          {FACULTY_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        {(searchValues.search || currentStatus) && (
          <Link href="/requests/faculty">
            <Button type="button" variant="ghost">Clear</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
