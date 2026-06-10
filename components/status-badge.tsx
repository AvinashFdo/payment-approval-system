import { STATUS_COLOR, STATUS_LABEL, getRecurringProgressBadge } from "@/lib/format";
import type { RequestStatus } from "@prisma/client";

interface StatusBadgeProps {
  status: RequestStatus;
  totalCycles?: number | null;
  currentCycle?: number | null;
  className?: string;
}

export function StatusBadge({ status, totalCycles, currentCycle, className }: StatusBadgeProps) {
  const progress = getRecurringProgressBadge(status, totalCycles, currentCycle);
  const colorClass = progress ? progress.colorClass : STATUS_COLOR[status];
  const label     = progress ? progress.label      : STATUS_LABEL[status];
  return (
    <span
      className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${colorClass}${className ? ` ${className}` : ""}`}
    >
      {label}
    </span>
  );
}
