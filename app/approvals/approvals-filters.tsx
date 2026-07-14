"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useLiveFilters } from "@/lib/hooks/use-live-filters";
import { REQUEST_TYPE_OPTIONS } from "@/lib/constants/request-types";

interface Props {
  type: string;
}

export function ApprovalsFilters({ type }: Props) {
  const { setParam, getParam } = useLiveFilters({}, { resetParams: [] });

  const currentType = getParam("type", type);

  return (
    <div className="flex flex-col sm:flex-row gap-2">
      <select
        value={currentType}
        onChange={(e) => setParam("type", e.target.value)}
        className="h-10 w-full sm:w-auto rounded-md border border-input bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {REQUEST_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {currentType && (
        <Link href="/approvals">
          <Button type="button" variant="ghost">Clear</Button>
        </Link>
      )}
    </div>
  );
}
