// Shared request-type filter options - used by every list/table page's type dropdown.
export const REQUEST_TYPE_OPTIONS = [
  { value: "", label: "All Types" },
  { value: "PAYMENT", label: "Credit Card Payment Request" },
  { value: "REIMBURSEMENT", label: "Expense Reimbursement" },
  { value: "SUPPLIER_PAYMENT", label: "Supplier Payment" },
] as const;
