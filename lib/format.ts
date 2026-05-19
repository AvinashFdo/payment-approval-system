import type { RequestStatus } from "@prisma/client";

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

export function formatDateTime(date: Date | string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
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
};

// ── Role labels ───────────────────────────────────────────────────────────────

export function humanRole(role: string): string {
  return role.replace(/_/g, " ");
}

// ── Company labels ────────────────────────────────────────────────────────────

export const COMPANY_LABEL: Record<string, string> = {
  NEXT_EDUCATION_GROUP: "NEXT Education Group",
  NEXT_CAMPUS:          "NEXT Campus",
};

export function humanCompany(company: string | null | undefined): string {
  if (!company) return "—";
  return COMPANY_LABEL[company] ?? company;
}

// ── Short IDs ─────────────────────────────────────────────────────────────────

export function shortId(id: string): string {
  return id.slice(-8).toUpperCase();
}
