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
}

export function PaymentsFilters({
  search,
  type,
  searchParam = "search",
  typeParam = "type",
  pageParam = "page",
}: Props) {
  const searchParams = useSearchParams();
  const { searchValues, setSearchField, setParam, getParam, isPending } = useLiveFilters(
    { [searchParam]: search },
    { resetParams: [pageParam] }
  );

  const currentType = getParam(typeParam, type);
  const currentSearch = searchValues[searchParam] ?? "";

  // Clears only this instance's own params, leaving every other query param - including the
  // other section's independent search/type/page state - completely untouched.
  const params = new URLSearchParams(searchParams.toString());
  params.delete(searchParam);
  params.delete(typeParam);
  params.delete(pageParam);
  const clearQs = params.toString();
  const clearHref = `/payments${clearQs ? `?${clearQs}` : ""}`;

  return (
    <div className="mb-4">
      <div className="flex flex-col sm:flex-row gap-2">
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
        {(currentSearch || currentType) && (
          <Link href={clearHref}>
            <Button type="button" variant="ghost">Clear</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
