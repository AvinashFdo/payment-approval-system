import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { db } from "./db";
import { getCycleDueDate, formatDate, humanCompany, humanDepartment } from "./format";

const INDIGO: [number, number, number] = [79, 70, 229];
const INDIGO_LIGHT: [number, number, number] = [238, 242, 255];
const GRAY_MID: [number, number, number] = [107, 114, 128];
const GRAY_LIGHT: [number, number, number] = [229, 231, 235];
const GRAY_DARK: [number, number, number] = [17, 24, 39];
const WHITE: [number, number, number] = [255, 255, 255];

function sectionHeading(doc: jsPDF, title: string, y: number): number {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...INDIGO);
  doc.text(title.toUpperCase(), 15, y);
  doc.setDrawColor(...GRAY_LIGHT);
  doc.setLineWidth(0.3);
  doc.line(15, y + 2, 195, y + 2);
  doc.setTextColor(...GRAY_DARK);
  return y + 7;
}

function kvTable(
  doc: jsPDF,
  rows: [string, string][],
  startY: number
): number {
  autoTable(doc, {
    body: rows,
    startY,
    margin: { left: 15, right: 15 },
    styles: { fontSize: 8.5, cellPadding: 1.8, overflow: "linebreak" },
    columnStyles: {
      0: { fontStyle: "bold", textColor: GRAY_MID, cellWidth: 48, fillColor: WHITE },
      1: { textColor: GRAY_DARK, fillColor: WHITE },
    },
    theme: "plain",
  });
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
}

export async function generateApprovalPdf(requestId: string): Promise<Buffer> {
  const request = await db.paymentRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      requester: { select: { name: true, department: true, company: true } },
      approvals: {
        include: { approver: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      },
      budgetSource: { select: { name: true } },
    },
  });

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const isReimbursement = request.requestType === "REIMBURSEMENT";
  const isRecurring = (request.totalCycles ?? 0) > 1;

  // ── Header ─────────────────────────────────────────────────────────────────
  doc.setFillColor(...INDIGO);
  doc.rect(0, 0, pageW, 34, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...WHITE);
  doc.text("Payment Approvals", 15, 14);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(220, 220, 255);
  const subtitle = `Request Assignment Summary  ·  ${request.requestNumber ?? request.id.slice(0, 8)}`;
  doc.text(subtitle, 15, 23);

  const genDate = new Date().toLocaleDateString("en-US", {
    day: "numeric", month: "long", year: "numeric",
  });
  doc.setFontSize(8);
  doc.setTextColor(190, 190, 230);
  doc.text(`Generated on ${genDate}`, pageW - 15, 29, { align: "right" });

  doc.setTextColor(...GRAY_DARK);

  // ── Section 1: Request Information ─────────────────────────────────────────
  let y = sectionHeading(doc, "Request Information", 42);

  const infoRows: [string, string][] = [
    ["Request ID", request.requestNumber ?? request.id.slice(0, 8)],
    ["Requester", request.requester.name ?? "-"],
    ["Company", humanCompany(request.requester.company)],
    ["Department", humanDepartment(request.department)],
    ["Type", isReimbursement ? "Expense Reimbursement" : "Credit Card Payment Request"],
    ["Description", request.description],
    ["Amount", `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`],
  ];

  if (!isReimbursement) {
    infoRows.push(["Payment Frequency", request.billingCycle ?? "-"]);
    if (request.vendor) infoRows.push(["Vendor / Payee", request.vendor]);
    infoRows.push(["Needed By", formatDate(request.neededByDate)]);
  } else {
    if (request.expenseDate) infoRows.push(["Expense Date", formatDate(request.expenseDate)]);
    infoRows.push(["Payment Method", request.reimbursementMethod === "CREDIT_CARD" ? "Credit Card" : "Bank Transfer"]);
  }

  if (request.businessJustification && request.businessJustification !== "Expense reimbursement") {
    infoRows.push(["Business Justification", request.businessJustification]);
  }

  y = kvTable(doc, infoRows, y);

  // ── Section 2: Budget Source (payments only) ────────────────────────────────
  if (!isReimbursement) {
    y = sectionHeading(doc, "Budget Source", y);

    const budgetRows: [string, string][] = request.budgetSource
      ? [["Budget Source", request.budgetSource.name]]
      : request.budgetJustification
        ? [["Budget Status", "Not Budgeted"], ["Justification", request.budgetJustification]]
        : [["Budget Source", "-"]];

    y = kvTable(doc, budgetRows, y);
  }

  // ── Section 3: Payment Schedule (recurring only) ────────────────────────────
  if (isRecurring && request.totalCycles) {
    y = sectionHeading(doc, "Payment Schedule", y);

    const scheduleRows = Array.from({ length: request.totalCycles }, (_, i) => {
      const cycleNum = i + 1;
      const cycleDate = cycleNum === 1
        ? request.neededByDate
        : getCycleDueDate(request.neededByDate, request.billingCycle ?? "monthly", cycleNum);
      const statusText = cycleNum === 1
        ? "To be processed"
        : `Auto-scheduled on ${formatDate(cycleDate)}`;
      return [String(cycleNum), formatDate(cycleDate), statusText];
    });

    autoTable(doc, {
      head: [["Cycle", "Date", "Status"]],
      body: scheduleRows,
      startY: y,
      margin: { left: 15, right: 15 },
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: INDIGO_LIGHT, textColor: INDIGO, fontStyle: "bold", fontSize: 8 },
      alternateRowStyles: { fillColor: [248, 248, 255] },
      columnStyles: {
        0: { cellWidth: 18, halign: "center" },
        1: { cellWidth: 38 },
        2: {},
      },
      theme: "grid",
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
  }

  // ── Section 4: Approval Progress ────────────────────────────────────────────
  y = sectionHeading(doc, "Approval Progress", y);

  const lmApproval = request.approvals.find((a) => a.stage === "LINE_MANAGER");
  const execApproval = request.approvals.find((a) => a.stage === "EXEC");
  const fdApproval = request.approvals.find((a) => a.stage === "FINANCE_DIRECTOR");
  const submittedDate = formatDate(request.createdAt);

  const progressRows: [string, string, string, string][] = [
    ["Request Submitted", request.requester.name ?? "-", "Submitted", submittedDate],
    lmApproval
      ? ["Line Manager Review", lmApproval.approver.name ?? "-", "Approved", formatDate(lmApproval.createdAt)]
      : ["Line Manager Review", "-", "Skipped", ""],
    execApproval
      ? ["Executive Review", execApproval.approver.name ?? "-", "Approved", formatDate(execApproval.createdAt)]
      : ["Executive Review", "-", "Skipped", ""],
    fdApproval
      ? ["Finance Director Review", fdApproval.approver.name ?? "-", "Approved", formatDate(fdApproval.createdAt)]
      : ["Finance Director Review", "-", "Auto-approved (FD self-submission)", submittedDate],
    ["Finance Team Processing", "-", "Pending - assigned via this notification", ""],
  ];

  autoTable(doc, {
    head: [["Stage", "Approver", "Decision", "Date"]],
    body: progressRows,
    startY: y,
    margin: { left: 15, right: 15 },
    styles: { fontSize: 8.5, cellPadding: 2.5, overflow: "ellipsize" },
    headStyles: { fillColor: INDIGO, textColor: WHITE, fontStyle: "bold", fontSize: 8 },
    alternateRowStyles: { fillColor: [248, 248, 252] },
    columnStyles: {
      0: { cellWidth: 48, fontStyle: "bold" },
      1: { cellWidth: 36 },
      3: { cellWidth: 30 },
    },
    didParseCell: (data) => {
      if (data.column.index === 2 && data.section === "body") {
        const val = String(data.cell.raw ?? "");
        if (val === "Skipped") {
          data.cell.styles.textColor = GRAY_MID;
          data.cell.styles.fontStyle = "italic";
        } else if (val === "Approved" || val === "Submitted") {
          data.cell.styles.textColor = [22, 163, 74];
          data.cell.styles.fontStyle = "bold";
        } else if (val.startsWith("Pending")) {
          data.cell.styles.textColor = INDIGO;
          data.cell.styles.fontStyle = "italic";
        }
      }
    },
  });

  // ── Footer ──────────────────────────────────────────────────────────────────
  const pageH = doc.internal.pageSize.getHeight();
  doc.setFillColor(249, 250, 251);
  doc.rect(0, pageH - 16, pageW, 16, "F");
  doc.setDrawColor(...GRAY_LIGHT);
  doc.setLineWidth(0.3);
  doc.line(0, pageH - 16, pageW, pageH - 16);
  doc.setFontSize(7.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...GRAY_MID);
  doc.text(
    "Payment Approvals  ·  NEXT Education Group & NEXT Campus",
    pageW / 2, pageH - 9, { align: "center" }
  );
  doc.text(
    "This document was auto-generated upon Finance Director approval",
    pageW / 2, pageH - 4, { align: "center" }
  );

  const pdfArrayBuffer = doc.output("arraybuffer");
  return Buffer.from(pdfArrayBuffer);
}
