// Draws the date-range statement PDF in the browser from the ready-to-draw data returned by the
// getStatementRange server action. No arithmetic happens here: every amount is a string produced on
// the server, and this file only lays it out.

import type { StatementRange } from "@/lib/card-range";
import { formatMoney } from "@/lib/card-range";

export interface RangePdfData extends StatementRange {
  last4: string;
  cardHolder: string;
  currency: string;
  pendingCount: number;
}

// "2026-03-05" -> "Mar 5, 2026". A plain calendar day, so it is formatted in UTC.
function fmtDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

export function rangePdfFileName(last4: string, from: string, to: string): string {
  return `card-${last4}-${from}-to-${to}.pdf`;
}

export async function generateRangePdf(data: RangePdfData): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;

  const cur = data.currency;
  const amt = (s: string) => `${cur} ${formatMoney(s)}`;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageH = doc.internal.pageSize.getHeight();
  const TOP = 18, BOTTOM = 18;

  // Header
  doc.setFontSize(16);
  doc.setTextColor(40, 40, 40);
  doc.text(`Card Statement - **** ${data.last4}`, 14, 20);
  doc.setFontSize(11);
  doc.setTextColor(100);
  doc.text(`Cardholder: ${data.cardHolder}`, 14, 28);
  doc.text(`Period: ${fmtDay(data.from)} to ${fmtDay(data.to)}`, 14, 34);

  // Summary block
  doc.setFontSize(10);
  doc.setTextColor(60);
  let sy = 43;
  doc.text(`Balance brought forward: ${amt(data.broughtForward)}`, 14, sy);
  doc.text(`Top Ups: ${amt(data.totals.topUps)}`, 110, sy);
  sy += 6;
  doc.text(`Spent: ${amt(data.totals.spent)}`, 14, sy);
  doc.text(`Adjustments: ${amt(data.totals.adjustmentsNet)}`, 110, sy);
  sy += 6;
  if (data.totals.limitIncreases !== "0.00") {
    doc.text(`Limit increases: ${amt(data.totals.limitIncreases)}`, 14, sy);
    sy += 6;
  }
  doc.setFont("helvetica", "bold");
  doc.text(`Closing balance: ${amt(data.closing)}`, 14, sy);
  doc.setFont("helvetica", "normal");
  sy += 4;

  if (data.hasManualOpeningInRange) {
    doc.setFontSize(7.5);
    doc.setTextColor(100);
    doc.text("A manual opening balance inside this period resets the running balance.", 14, sy + 3);
    sy += 5;
  }

  // Table: month dividers, rows, a closing row per month, then the final closing row.
  const COLS = 6;
  type Cell = string | { content: string; colSpan?: number; styles?: Record<string, unknown> };
  const body: Cell[][] = [];

  if (data.rowCount === 0) {
    body.push([{ content: "No transactions in this period", colSpan: COLS, styles: { halign: "center", textColor: [120, 120, 120] } }]);
  }

  for (const month of data.months) {
    // With no rows at all, the single "No transactions" row stands in for the month blocks.
    if (data.rowCount === 0) continue;
    body.push([{ content: month.label, colSpan: COLS, styles: { fillColor: [238, 242, 255], textColor: [49, 46, 129], fontStyle: "bold" } }]);
    if (month.rows.length === 0) {
      body.push([{ content: "No transactions in this period", colSpan: COLS, styles: { textColor: [120, 120, 120], fontStyle: "italic" } }]);
    }
    for (const r of month.rows) {
      let debit = "";
      if (r.debit != null) {
        debit = amt(r.debit) + (r.asterisk ? "*" : "");
        if (r.originalLine) debit += `\n${r.originalLine}`;
        if (r.conversionLine) debit += `\n${r.conversionLine}`;
      }
      const credit = r.credit != null ? amt(r.credit) + (r.conversionLine ? `\n${r.conversionLine}` : "") : "";
      body.push([fmtDay(r.date), r.description, r.vendor, credit, debit, amt(r.running)]);
    }
    body.push([
      { content: `Closing balance - ${month.label}`, colSpan: 5, styles: { fontStyle: "bold", halign: "right", fillColor: [249, 250, 251] } },
      { content: amt(month.closing), styles: { fontStyle: "bold", halign: "right", fillColor: [249, 250, 251] } },
    ]);
  }

  body.push([
    { content: `CLOSING BALANCE at ${fmtDay(data.to)}`, colSpan: 5, styles: { fontStyle: "bold", halign: "right", fillColor: [224, 231, 255] } },
    { content: amt(data.closing), styles: { fontStyle: "bold", halign: "right", fillColor: [224, 231, 255] } },
  ]);

  // Column widths come from the data: the widest date and amount strings (bold ones for the closing
  // rows) plus padding, so a date or an amount such as "LKR -12,345,678.90" never wraps.
  doc.setFontSize(8);
  const widest = (strings: string[], bold: boolean) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    return strings.reduce((m, t) => Math.max(m, ...t.split(String.fromCharCode(10)).map((l) => doc.getTextWidth(l))), 0);
  };
  const allRows = data.months.flatMap((m) => m.rows);
  const colW = (normal: string[], bold: string[], min: number) =>
    Math.min(42, Math.max(min, Math.ceil(Math.max(widest(normal, false), widest(bold, true)) + 7)));
  const dateW = colW(allRows.map((r) => fmtDay(r.date)), [], 22);
  const creditW = colW(allRows.map((r) => (r.credit ? amt(r.credit) : "")).concat(allRows.map((r) => r.conversionLine ?? "")), [], 24);
  const debitW = colW(allRows.map((r) => (r.debit ? amt(r.debit) + "*" : "")).concat(allRows.map((r) => r.originalLine ?? r.conversionLine ?? "")), [], 24);
  const balW = colW(allRows.map((r) => amt(r.running)), data.months.map((m) => amt(m.closing)).concat(amt(data.closing)), 26);
  doc.setFont("helvetica", "normal");

  autoTable(doc, {
    startY: sy + 6,
    margin: { top: TOP, bottom: BOTTOM, left: 14, right: 14 },
    head: [["Date", "Description", "Vendor", "Credit", "Debit", "Balance"]],
    showHead: "everyPage",
    body,
    styles: { fontSize: 8 },
    headStyles: { fillColor: [79, 70, 229] },
    // Measured widths keep a date and an amount on one line (the page is 182 mm wide inside the
    // margins); the description takes the rest and wraps, as does a long vendor.
    columnStyles: {
      0: { cellWidth: dateW },
      2: { cellWidth: 26 },
      3: { cellWidth: creditW, halign: "right" },
      4: { cellWidth: debitW, halign: "right" },
      5: { cellWidth: balW, halign: "right" },
    },
    didParseCell: (h) => {
      // Colour any filled amount cell. (The old export tested for a leading "$", so it never coloured
      // a card in any other currency.)
      const raw = h.cell.raw;
      const text = typeof raw === "string" ? raw : "";
      const filled = text.startsWith(`${cur} `);
      if (h.section === "body" && h.column.index === 3 && filled) h.cell.styles.textColor = [22, 163, 74];
      if (h.section === "body" && h.column.index === 4 && filled) h.cell.styles.textColor = [220, 38, 38];
    },
  });

  let y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? sy + 6) + 8;

  // Anything drawn after the table checks for room first and starts a new page if it would not fit.
  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - BOTTOM) { doc.addPage(); y = TOP; }
  };

  if (data.footnotes.length > 0) {
    doc.setFontSize(7.5);
    doc.setTextColor(80);
    doc.setFont("helvetica", "normal");
    for (const note of data.footnotes) {
      const lines = doc.splitTextToSize(note.replace("{CUR}", cur), 180) as string[];
      ensureSpace(lines.length * 4 + 1);
      doc.text(lines, 14, y);
      y += lines.length * 4 + 1;
    }
    y += 3;
  }

  if (data.pendingCount > 0) {
    doc.setFontSize(7.5);
    doc.setTextColor(80);
    doc.setFont("helvetica", "normal");
    const lines = doc.splitTextToSize(
      `${data.pendingCount} pending change(s) in this period awaiting Finance Director approval are not included in this statement.`, 180) as string[];
    ensureSpace(lines.length * 4 + 2);
    doc.text(lines, 14, y);
    y += lines.length * 4 + 2;
  }

  doc.setFontSize(7);
  doc.setTextColor(150);
  doc.setFont("helvetica", "italic");
  const disclaimer = doc.splitTextToSize(
    "Exchange rates are indicative and sourced from exchangerate-api.com. Refer to your bank statement for exact rates.", 180) as string[];
  ensureSpace(disclaimer.length * 3.5 + 2);
  doc.text(disclaimer, 14, y);

  // Footer on every page
  const pages = doc.getNumberOfPages();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(120);
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.text(`Page ${i} of ${pages}`, doc.internal.pageSize.getWidth() / 2, pageH - 8, { align: "center" });
  }

  doc.save(rangePdfFileName(data.last4, data.from, data.to));
}
