import type { RequestStatus } from "@prisma/client";

// ── Files ────────────────────────────────────────────────────────────────────

// Appends ?filename=<original name> to a stored fileUrl so /api/uploads serves the
// download under its original name instead of the timestamp-prefixed storage key.
export function downloadUrl(fileUrl: string, fileName: string): string {
  const sep = fileUrl.includes("?") ? "&" : "?";
  return `${fileUrl}${sep}filename=${encodeURIComponent(fileName)}`;
}

// Restricts a raw Amount-input string to digits with at most one decimal point and up
// to 2 decimal places. Never reformats/pads what the user has typed (no toFixed, no
// forced trailing zeros) - it only strips characters that wouldn't be valid.
export function sanitizeAmountInput(raw: string): string {
  let val = raw.replace(/[^\d.]/g, "");
  const firstDot = val.indexOf(".");
  if (firstDot !== -1) {
    val = val.slice(0, firstDot + 1) + val.slice(firstDot + 1).replace(/\./g, "");
  }
  const dotIdx = val.indexOf(".");
  if (dotIdx !== -1 && val.length - dotIdx - 1 > 2) {
    val = val.slice(0, dotIdx + 3);
  }
  return val;
}

// ── Currency ─────────────────────────────────────────────────────────────────

export function formatCurrency(amount: number | string, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return `${currency} ${Number(amount).toFixed(2)}`;
  }
}

// ── Dates ─────────────────────────────────────────────────────────────────────

export function formatDate(date: Date | string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(date));
}

// ── Request status ────────────────────────────────────────────────────────────

export const STATUS_LABEL: Record<RequestStatus, string> = {
  SUBMITTED:          "Submitted",
  LM_REVIEW:          "Awaiting LM Approval",
  EXEC_REVIEW:        "Awaiting Executive Approval",
  FD_REVIEW:          "Awaiting FD Approval",
  PENDING_PAYMENT:    "Pending Payment",
  COMPLETED:          "Completed",
  REJECTED:           "Rejected",
  WITHDRAWN:          "Withdrawn",
  CHANGES_REQUESTED:  "Changes Requested",
  CANCELLED:          "Cancelled",
  // Display-only rename: "Awaiting Finance Verification" - enum value unchanged
  // (SPV_AWAITING_VERIFICATION), same pattern as CHAIRMAN -> "Managing Director".
  SPV_AWAITING_VERIFICATION: "Awaiting Finance Verification",
  // Display-only rename: "Awaiting Executive Signature" - enum value unchanged
  // (SPV_AWAITING_APPROVAL).
  SPV_AWAITING_APPROVAL:     "Awaiting Executive Signature",
  SPV_AWAITING_FD:           "Awaiting FD Signature",
  // Faculty Payments (DXB Operations only) - Stage 1: label/color only, no routing/behavior yet.
  // Display-only renames: "Awaiting LM Signature" / "Awaiting HOA Signature" - enum values
  // unchanged. LM_REVIEW (standard PAYMENT/REIMBURSEMENT) deliberately keeps "Awaiting LM
  // Approval" unchanged - this rename is what disambiguates the two, which previously shared
  // identical label text despite being different statuses.
  SPV_AWAITING_LM_APPROVAL:  "Awaiting LM Signature",
  SPV_AWAITING_HOA_APPROVAL: "Awaiting HOA Signature",
};

export const STATUS_COLOR: Record<RequestStatus, string> = {
  SUBMITTED:          "bg-slate-100 text-slate-700",
  LM_REVIEW:          "bg-amber-100 text-amber-700",
  EXEC_REVIEW:        "bg-orange-100 text-orange-700",
  FD_REVIEW:          "bg-purple-100 text-purple-700",
  PENDING_PAYMENT:    "bg-blue-100 text-blue-700",
  COMPLETED:          "bg-green-100 text-green-700",
  REJECTED:           "bg-red-100 text-red-700",
  WITHDRAWN:          "bg-gray-100 text-gray-600",
  CHANGES_REQUESTED:  "bg-yellow-100 text-yellow-700",
  CANCELLED:          "bg-red-100 text-red-800",
  SPV_AWAITING_VERIFICATION: "bg-teal-100 text-teal-700",
  SPV_AWAITING_APPROVAL:     "bg-orange-100 text-orange-700",
  SPV_AWAITING_FD:           "bg-purple-100 text-purple-700",
  // Faculty Payments (DXB Operations only) - Stage 1: label/color only, no routing/behavior yet.
  // Cyan sits earlier than teal (before Finance verification); fuchsia sits between orange and
  // purple (after verification, before the FD signature) - both distinct from every color above.
  SPV_AWAITING_LM_APPROVAL:  "bg-cyan-100 text-cyan-700",
  SPV_AWAITING_HOA_APPROVAL: "bg-fuchsia-100 text-fuchsia-700",
};

// ── Role labels ───────────────────────────────────────────────────────────────

const ROLE_DISPLAY: Record<string, string> = {
  EMPLOYEE:         "Employee",
  LINE_MANAGER:     "Line Manager",
  FINANCE_DIRECTOR: "Finance Director",
  FINANCE_TEAM:     "Finance Team",
  ADMIN:            "Admin",
  CHAIRMAN:         "Managing Director",
  CEO:              "CEO",
  COO:              "COO",
  HEAD_OF_ACADEMICS: "Head of Academics",
};

export function humanRole(role: string): string {
  return ROLE_DISPLAY[role] ?? role.replace(/_/g, " ");
}

// ── Company labels ────────────────────────────────────────────────────────────

export const COMPANY_LABEL: Record<string, string> = {
  NEXT_EDUCATION_GROUP: "NEXT Education Group",
  NEXT_CAMPUS:          "NEXT Campus",
};

export function humanCompany(company: string | null | undefined): string {
  if (!company) return "-";
  return COMPANY_LABEL[company] ?? company;
}

// ── Department labels ────────────────────────────────────────────────────────
// Display-only relabeling - the underlying stored department string (User.department,
// PaymentRequest.department, dropdown option value) never changes. Add an entry here
// when a department's raw stored name needs a clearer on-screen label, without a
// data migration on existing users/requests.

const DEPARTMENT_LABEL: Record<string, string> = {
  "NGES Consultancy": "Leadership Lab",
};

export function humanDepartment(department: string | null | undefined): string {
  if (!department) return "-";
  return DEPARTMENT_LABEL[department] ?? department;
}

// ── Card balance entry type labels ─────────────────────────────────────────────
// BANK_REPAYMENT displays as "Top Up" - the DB enum value is unchanged to avoid a migration.

const CARD_BALANCE_ENTRY_TYPE_LABEL: Record<string, string> = {
  OPENING_BALANCE: "Opening Balance",
  LIMIT_INCREASE:  "Limit Increase",
  BANK_REPAYMENT:  "Top Up",
  PAYMENT:         "Payment",
};

export function humanCardBalanceEntryType(type: string): string {
  return CARD_BALANCE_ENTRY_TYPE_LABEL[type] ?? type.replace(/_/g, " ");
}

// ── Short IDs ─────────────────────────────────────────────────────────────────

export function shortId(id: string): string {
  return id.slice(-8).toUpperCase();
}

// ── Recurring in-progress badge ──────────────────────────────────────────────
// Returns override badge props when a recurring request is mid-way through its
// cycles (PENDING_PAYMENT with currentCycle > 1).  Returns null for everything
// else so callers can fall back to the normal StatusBadge.

export function getRecurringProgressBadge(
  status: RequestStatus,
  totalCycles: number | null | undefined,
  currentCycle: number | null | undefined
): { label: string; colorClass: string } | null {
  if (
    status === "PENDING_PAYMENT" &&
    totalCycles != null && totalCycles > 1 &&
    currentCycle != null && currentCycle > 1
  ) {
    return {
      label: `Cycle ${currentCycle - 1} Complete`,
      colorClass: "bg-green-100 text-green-700",
    };
  }
  return null;
}

// ── KPI card font sizing ───────────────────────────────────────────────────────
// Returns a Tailwind text + font-weight class pair that shrinks for long values
// so they don't overflow their KPI card container.

export function kpiFontClass(value: string): string {
  if (value.length <= 8)  return "text-2xl font-bold";
  if (value.length <= 13) return "text-xl font-bold";
  return "text-lg font-bold";
}

// ── Recurring cycle due date ──────────────────────────────────────────────────
// Calculates the due date for a specific cycle number based on the original
// neededByDate and the billing frequency.

export function addBusinessDays(date: Date, days: number): Date {
  const result = new Date(date);
  let added = 0;
  while (added < days) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) {
      added++;
    }
  }
  return result;
}

// Returns "today + 3 calendar days" as a local "YYYY-MM-DD" string. Using local
// getFullYear/getMonth/getDate (never toISOString/UTC) keeps this a pure calendar-date
// calculation - no timezone conversion, no time-of-day component to drift the comparison.
export function getMinNeededByDateString(): string {
  const min = new Date();
  min.setDate(min.getDate() + 3);
  const y = min.getFullYear();
  const m = String(min.getMonth() + 1).padStart(2, "0");
  const d = String(min.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getCycleDueDate(
  originalDate: Date | string,
  frequency: string,
  cycleNumber: number
): Date {
  const date = new Date(originalDate);
  switch (frequency.toLowerCase()) {
    case "monthly":
      date.setMonth(date.getMonth() + (cycleNumber - 1));
      break;
    case "quarterly":
      date.setMonth(date.getMonth() + (cycleNumber - 1) * 3);
      break;
    case "annual":
      date.setFullYear(date.getFullYear() + (cycleNumber - 1));
      break;
  }
  return date;
}
