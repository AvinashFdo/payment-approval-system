"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { humanCompany, formatDate } from "@/lib/format";
import { Prisma, RequestStatus } from "@prisma/client";

const VALID_COMPANIES = ["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"] as const;
const VALID_STATUSES: RequestStatus[] = [
  "SUBMITTED", "LM_REVIEW", "EXEC_REVIEW", "FD_REVIEW", "PENDING_PAYMENT",
  "COMPLETED", "REJECTED", "WITHDRAWN", "CHANGES_REQUESTED",
];
const VALID_REQUEST_TYPES = ["PAYMENT", "REIMBURSEMENT", "SUPPLIER_PAYMENT"] as const;

function typeFilterLabel(type: string): string {
  switch (type) {
    case "PAYMENT":           return "Credit Card Payment Request";
    case "REIMBURSEMENT":     return "Expense Reimbursement";
    case "SUPPLIER_PAYMENT":  return "Supplier Payment";
    default:                  return type;
  }
}

function statusLabel(status: string): string {
  switch (status) {
    case "SUBMITTED":         return "Submitted";
    case "LM_REVIEW":         return "Awaiting LM";
    case "EXEC_REVIEW":       return "Awaiting Exec";
    case "FD_REVIEW":         return "Awaiting FD";
    case "PENDING_PAYMENT":   return "Pending Payment";
    case "COMPLETED":         return "Completed";
    case "REJECTED":          return "Rejected";
    case "WITHDRAWN":         return "Withdrawn";
    case "CHANGES_REQUESTED": return "Changes Requested";
    default:                  return status;
  }
}

function typeLabel(
  requestType: string,
  billingCycle: string | null | undefined,
  totalCycles: number | null | undefined,
  currentCycle: number | null | undefined,
): string {
  if (requestType === "REIMBURSEMENT") return "Expense Reimbursement";
  if (requestType === "SUPPLIER_PAYMENT") return "Supplier Payment";
  if (totalCycles && totalCycles > 1) {
    return `Credit Card Payment Request (${billingCycle ?? "-"} · ${currentCycle ?? 1}/${totalCycles})`;
  }
  return "Credit Card Payment Request";
}

function monthLabel(month: string | undefined): string {
  if (!month || month === "all") return "All time";
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export async function exportRequestsPdf(filters: {
  search?: string;
  company?: string;
  status?: string;
  type?: string;
  month?: string;
}): Promise<{ ok: true; base64: string } | { ok: false; error: string }> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  if (!["FINANCE_DIRECTOR", "FINANCE_TEAM", "ADMIN", "CEO", "COO", "CHAIRMAN"].includes(session.user.role)) {
    return { ok: false, error: "Not authorised" };
  }

  const conditions: Prisma.PaymentRequestWhereInput[] = [];

  if (filters.company && (VALID_COMPANIES as readonly string[]).includes(filters.company)) {
    conditions.push({ company: filters.company as typeof VALID_COMPANIES[number] });
  }
  if (filters.status && (VALID_STATUSES as string[]).includes(filters.status)) {
    conditions.push({ status: filters.status as RequestStatus });
  }
  if (filters.type && (VALID_REQUEST_TYPES as readonly string[]).includes(filters.type)) {
    conditions.push({ requestType: filters.type as typeof VALID_REQUEST_TYPES[number] });
  }
  if (filters.search?.trim()) {
    conditions.push({
      OR: [
        { requestNumber: { contains: filters.search, mode: "insensitive" } },
        { vendor: { contains: filters.search, mode: "insensitive" } },
        { description: { contains: filters.search, mode: "insensitive" } },
      ],
    });
  }
  if (filters.month && filters.month !== "all") {
    const [y, m] = filters.month.split("-").map(Number);
    conditions.push({
      createdAt: { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) },
    });
  }

  const where: Prisma.PaymentRequestWhereInput = conditions.length > 0 ? { AND: conditions } : {};

  const requests = await db.paymentRequest.findMany({
    where,
    include: {
      requester: { select: { name: true, company: true } },
      assignedFinanceMember: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 2000,
  });

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // Title
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text("Payment Approvals - All Requests Report", pageW / 2, 15, { align: "center" });

  // Subheader
  const dateStr = new Date().toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });
  const filterParts: string[] = [];
  filterParts.push(`Period: ${monthLabel(filters.month)}`);
  if (filters.company) filterParts.push(humanCompany(filters.company));
  if (filters.status) filterParts.push(statusLabel(filters.status));
  if (filters.type) filterParts.push(typeFilterLabel(filters.type));
  if (filters.search?.trim()) filterParts.push(`"${filters.search}"`);

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100);
  doc.text(
    `Generated on ${dateStr}  ·  Showing ${requests.length} request${requests.length !== 1 ? "s" : ""}  ·  ${filterParts.join("  ·  ")}`,
    pageW / 2, 22, { align: "center" }
  );
  doc.setTextColor(0);

  // Column order: Request ID | Date | Requester | Company | Description | Type | Amount | Status | Assigned To
  const rows = requests.map((req) => [
    req.requestNumber ?? req.id.slice(0, 8),
    formatDate(req.createdAt),
    req.requester.name ?? "-",
    humanCompany(req.requester.company),
    req.description,
    typeLabel(req.requestType, req.billingCycle, req.totalCycles, req.currentCycle),
    `${req.currency} ${Number(req.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    statusLabel(req.status),
    req.assignedFinanceMember?.name ?? "-",
  ]);

  autoTable(doc, {
    head: [["Request ID", "Date", "Requester", "Company", "Description", "Type", "Amount", "Status", "Assigned To"]],
    body: rows,
    startY: 27,
    styles: { fontSize: 8, cellPadding: 2.5, overflow: "ellipsize" },
    headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: "bold", fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 248, 252] },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 22 },
      2: { cellWidth: 28 },
      3: { cellWidth: 30 },
      4: { cellWidth: 50 },
      5: { cellWidth: 26 },
      6: { cellWidth: 28, halign: "right" },
      7: { cellWidth: 28 },
      8: { cellWidth: 28 },
    },
    didDrawPage: (data) => {
      const pageNum = data.pageNumber;
      const pageCount = (doc as unknown as { internal: { getNumberOfPages: () => number } }).internal.getNumberOfPages();
      doc.setFontSize(8);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(150);
      doc.text(
        `Payment Approvals  ·  NEXT Education Group & NEXT Campus  ·  Page ${pageNum} of ${pageCount}`,
        pageW / 2, doc.internal.pageSize.getHeight() - 6, { align: "center" }
      );
      doc.setTextColor(0);
    },
  });

  return { ok: true, base64: doc.output("datauristring") };
}
