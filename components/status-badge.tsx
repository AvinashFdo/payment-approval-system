import { STATUS_COLOR, STATUS_LABEL } from "@/lib/format";
import type { RequestStatus } from "@prisma/client";

interface StatusBadgeProps {
  status: RequestStatus;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${STATUS_COLOR[status]}${className ? ` ${className}` : ""}`}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}
