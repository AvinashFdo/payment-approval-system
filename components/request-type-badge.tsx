const TYPE_STYLE: Record<string, { list: string; header: string; colorClass: string }> = {
  PAYMENT: {
    list: "Credit Card Payment Request",
    header: "Credit Card Payment Request",
    colorClass: "bg-purple-100 text-purple-700",
  },
  REIMBURSEMENT: {
    list: "Reimbursement",
    header: "Expense Reimbursement",
    colorClass: "bg-amber-100 text-amber-700",
  },
  SUPPLIER_PAYMENT: {
    list: "Supplier Payment",
    header: "Supplier Payment Voucher",
    colorClass: "bg-teal-100 text-teal-700",
  },
};

interface RequestTypeBadgeProps {
  requestType: string;
  /** "list" = small pill used in table rows. "header" = larger pill used on detail-page headers. */
  variant?: "list" | "header";
  className?: string;
}

export function RequestTypeBadge({ requestType, variant = "list", className }: RequestTypeBadgeProps) {
  const style = TYPE_STYLE[requestType];
  if (!style) return null;
  const sizeClass =
    variant === "header"
      ? "px-2.5 py-0.5 text-xs font-semibold"
      : "px-1.5 py-0.5 text-[11px] font-medium mt-0.5";
  return (
    <span
      className={`inline-flex items-center rounded-full whitespace-nowrap ${style.colorClass} ${sizeClass}${className ? ` ${className}` : ""}`}
    >
      {variant === "header" ? style.header : style.list}
    </span>
  );
}
