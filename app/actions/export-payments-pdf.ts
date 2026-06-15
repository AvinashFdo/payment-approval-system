"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDate } from "@/lib/format";
import { Prisma } from "@prisma/client";

function statusLabel(status: string): string {
  switch (status) {
    case "PENDING_PAYMENT": return "Pending Payment";
    case "COMPLETED":       return "Completed";
    default:                return status;
  }
}

function typeLabel(
  requestType: string,
  billingCycle: string | null | undefined,
  totalCycles: number | null | undefined,
): string {
  if (requestType === "REIMBURSEMENT") return "Reimbursement";
  if (totalCycles && totalCycles > 1) return `Recurring (${billingCycle ?? "-"})`;
  return "Payment";
}

function monthLabel(month: string | undefined): string {
  if (!month || month === "all") return "All time";
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export async function exportPaymentsPdf(opts: {
  month?: string;
}): Promise<{ ok: true; base64: string } | { ok: false; error: string }> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };
  if (session.user.role !== "FINANCE_TEAM") return { ok: false, error: "Not authorised" };

  const userId = session.user.id;
  const userName = session.user.name ?? session.user.email ?? "Finance Team";

  const conditions: Prisma.PaymentRequestWhereInput[] = [
    { assignedFinanceMemberId: userId },
    { status: { in: ["PENDING_PAYMENT", "COMPLETED"] } },
  ];

  if (opts.month && opts.month !== "all") {
    const [y, m] = opts.month.split("-").map(Number);
    conditions.push({
      createdAt: { gte: new Date(y, m - 1, 1), lt: new Date(y, m, 1) },
    });
  }

  const requests = await db.paymentRequest.findMany({
    where: { AND: conditions },
    include: {
      requester: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
    take: 2000,
  });

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // Title
  doc.setFontSize(16);
  doc.setFont("helvetica", "bold");
  doc.text("Payment Approvals - My Payments Report", pageW / 2, 15, { align: "center" });

  // Subheader
  const dateStr = new Date().toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });

  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100);
  doc.text(
    `Finance Team Member: ${userName}  ·  Generated on ${dateStr}  ·  Month: ${monthLabel(opts.month)}  ·  Showing ${requests.length} record${requests.length !== 1 ? "s" : ""}`,
    pageW / 2, 22, { align: "center" }
  );
  doc.setTextColor(0);

  // Columns: Request ID | Date | Requester | Description | Type | Amount | Status | Cycle
  const rows = requests.map((req) => {
    const isRecurring = req.totalCycles != null && req.totalCycles > 1;
    const cycleLabel = isRecurring ? `${req.currentCycle ?? 1} of ${req.totalCycles}` : "-";
    return [
      req.requestNumber ?? req.id.slice(0, 8),
      formatDate(req.createdAt),
      req.requester.name ?? "-",
      req.description,
      typeLabel(req.requestType, req.billingCycle, req.totalCycles),
      `${req.currency} ${Number(req.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      statusLabel(req.status),
      cycleLabel,
    ];
  });

  autoTable(doc, {
    head: [["Request ID", "Date", "Requester", "Description", "Type", "Amount", "Status", "Cycle"]],
    body: rows,
    startY: 27,
    styles: { fontSize: 8, cellPadding: 2.5, overflow: "ellipsize" },
    headStyles: { fillColor: [79, 70, 229], textColor: 255, fontStyle: "bold", fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 248, 252] },
    columnStyles: {
      0: { cellWidth: 28 },
      1: { cellWidth: 22 },
      2: { cellWidth: 35 },
      3: { cellWidth: 70 },
      4: { cellWidth: 26 },
      5: { cellWidth: 30, halign: "right" },
      6: { cellWidth: 28 },
      7: { cellWidth: 20 },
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
