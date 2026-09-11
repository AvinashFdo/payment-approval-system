"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/spinner";
import { useLiveFilters } from "@/lib/hooks/use-live-filters";
import { REQUEST_TYPE_OPTIONS } from "@/lib/constants/request-types";

interface Props {
  search: string;
  type: string;
  // Section-scoped param names, so two independent instances of this filter (Assigned
  // Payments + Completed Payments) can sit on the same page without one section's typing
  // or dropdown selection affecting the other's - each instance only ever reads/writes its
  // own three params. Defaults preserve the original Assigned Payments behavior exactly.
  searchParam?: string;
  typeParam?: string;
  pageParam?: string;
  // From/To submission-date range - Assigned Payments only (see getAssignedPayments in
  // lib/data/payments.ts; Completed Payments never gets this filter). Only meaningful when
  // showDateRange is true.
  from?: string;
  to?: string;
  fromParam?: string;
  toParam?: string;
  // Defaults to false so the existing Completed Payments instance of this shared component
  // is entirely unaffected unless a caller explicitly opts in.
  showDateRange?: boolean;
}

const DATE_LABEL_CLS = "block text-xs font-medium text-gray-500 mb-1";
// Same visual language as dashboard-filters.tsx's date inputs (border/background/focus-ring
// styling), but h-10 instead of dashboard's h-9 - this row's other controls (Search, Type,
// Clear button) are all h-10, so matching THIS page's own control height takes priority over
// matching the dashboard's, which uses h-9 uniformly for its own row instead.
const DATE_INPUT_CLS =
  "h-10 w-full rounded-md border border-gray-200 bg-white px-3 text-sm text-gray-700 " +
  "focus:outline-none focus:ring-2 focus:ring-indigo-500";

export function PaymentsFilters({
  search,
  type,
  searchParam = "search",
  typeParam = "type",
  pageParam = "page",
  from = "",
  to = "",
  fromParam = "from",
  toParam = "to",
  showDateRange = false,
}: Props) {
  const searchParams = useSearchParams();
  const { searchValues, setSearchField, setParam, getParam, isPending } = useLiveFilters(
    { [searchParam]: search },
    { resetParams: [pageParam] }
  );

  const currentType = getParam(typeParam, type);
  const currentSearch = searchValues[searchParam] ?? "";
  const currentFrom = getParam(fromParam, from);
  const currentTo = getParam(toParam, to);

  // Clears only this instance's own params, leaving every other query param - including the
  // other section's independent search/type/page state - completely untouched.
  const params = new URLSearchParams(searchParams.toString());
  params.delete(searchParam);
  params.delete(typeParam);
  params.delete(pageParam);
  if (showDateRange) {
    params.delete(fromParam);
    params.delete(toParam);
  }
  const clearQs = params.toString();
  const clearHref = `/payments${clearQs ? `?${clearQs}` : ""}`;
  const hasActiveFilter = currentSearch || currentType || (showDateRange && (currentFrom || currentTo));

  return (
    <div className="mb-4">
      {/* items-end (row layout only) anchors every control to its own bottom edge, so the
          From/To inputs - each pushed down by a label with no equivalent above Search/Type -
          still land on the same visual baseline as the rest of the row. Same fix already
          used for this exact labeled-vs-unlabeled mismatch in dashboard-filters.tsx. */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-2">
        <div className="relative flex-1 sm:max-w-xs w-full">
          <input
            value={currentSearch}
            onChange={(e) => setSearchField(searchParam, e.target.value)}
            placeholder="Search by description, requester or ID..."
            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {isPending && (
            <Spinner className="absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>
        <select
          value={currentType}
          onChange={(e) => setParam(typeParam, e.target.value)}
          className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {REQUEST_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {showDateRange && (
          <>
            <div className="w-full sm:w-40 flex-shrink-0">
              <label className={DATE_LABEL_CLS}>From</label>
              <input
                type="date"
                value={currentFrom}
                onChange={(e) => setParam(fromParam, e.target.value)}
                className={DATE_INPUT_CLS}
              />
            </div>
            <div className="w-full sm:w-40 flex-shrink-0">
              <label className={DATE_LABEL_CLS}>To</label>
              <input
                type="date"
                value={currentTo}
                onChange={(e) => setParam(toParam, e.target.value)}
                className={DATE_INPUT_CLS}
              />
            </div>
          </>
        )}
        {hasActiveFilter && (
          <Link href={clearHref}>
            <Button type="button" variant="ghost">Clear</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
