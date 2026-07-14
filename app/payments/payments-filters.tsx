"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/spinner";
import { useLiveFilters } from "@/lib/hooks/use-live-filters";
import { REQUEST_TYPE_OPTIONS } from "@/lib/constants/request-types";

interface Props {
  search: string;
  type: string;
}

export function PaymentsFilters({ search, type }: Props) {
  const { searchValues, setSearchField, setParam, getParam, isPending } = useLiveFilters(
    { search },
    { resetParams: ["page", "completedPage"] }
  );

  const currentType = getParam("type", type);

  return (
    <div className="mb-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 sm:max-w-xs w-full">
          <input
            value={searchValues.search}
            onChange={(e) => setSearchField("search", e.target.value)}
            placeholder="Search by description, requester or ID..."
            className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {isPending && (
            <Spinner className="absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>
        <select
          value={currentType}
          onChange={(e) => setParam("type", e.target.value)}
          className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {REQUEST_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        {(searchValues.search || currentType) && (
          <Link href="/payments">
            <Button type="button" variant="ghost">Clear</Button>
          </Link>
        )}
      </div>
    </div>
  );
}
