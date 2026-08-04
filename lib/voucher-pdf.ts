import { readFile } from "fs/promises";
import { join, extname } from "path";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { db } from "./db";
import { formatDate, humanCompany, humanDepartment } from "./format";
import { getEntityForDepartment } from "./constants/departments";
import { getS3ObjectBytes } from "./s3-upload";
import { uploadGeneratedPdf } from "./upload";

const TEAL: [number, number, number] = [13, 148, 136];
const GRAY_MID: [number, number, number] = [107, 114, 128];
const GRAY_LIGHT: [number, number, number] = [229, 231, 235];
const GRAY_DARK: [number, number, number] = [17, 24, 39];
const WHITE: [number, number, number] = [255, 255, 255];

const SIG_BLOCKS = [
  { role: "PREPARED_BY", label: "Prepared By", sub: "Requester" },
  { role: "VERIFIED_BY", label: "Verified By", sub: "Finance Team" },
  { role: "APPROVED_BY", label: "Approved By", sub: "CEO / COO" },
  { role: "RECEIVED_BY", label: "Received By", sub: "Finance Director" },
] as const;

function isS3Configured(): boolean {
  return !!(process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY && process.env.S3_BUCKET_NAME);
}

// Cursive font for TYPED signatures, matching the UI's signature style (the UI itself falls
// back to a system font stack - 'Segoe Script'/'Brush Script MT'/'Snell Roundhand' - which
// can't be embedded/redistributed; Dancing Script is a freely-licensed (SIL OFL) Google Font
// used as the closest embeddable equivalent). Cached across calls within the same process.
const CURSIVE_FONT_NAME = "DancingScript";
const CURSIVE_FONT_FILE = "DancingScript-Regular.ttf";
let cursiveFontBase64Cache: string | null = null;

async function loadCursiveFontBase64(): Promise<string | null> {
  if (cursiveFontBase64Cache !== null) return cursiveFontBase64Cache || null;
  try {
    const buffer = await readFile(join(process.cwd(), "fonts", CURSIVE_FONT_FILE));
    cursiveFontBase64Cache = buffer.toString("base64");
  } catch {
    cursiveFontBase64Cache = ""; // failed to load - callers fall back to the built-in italic serif
  }
  return cursiveFontBase64Cache || null;
}

// Reads the bytes behind a stored /api/uploads/<key> url (S3 or local filesystem)
async function readUploadBytes(url: string): Promise<{ dataUrl: string; format: "PNG" | "JPEG" } | null> {
  try {
    const rel = url.replace(/^\/api\/uploads\//, "");
    const ext = extname(rel).toLowerCase();
    const format: "PNG" | "JPEG" = ext === ".png" ? "PNG" : ".jpg.jpeg".includes(ext) ? "JPEG" : "PNG";
    let buffer: Buffer;
    if (isS3Configured()) {
      buffer = await getS3ObjectBytes(rel);
    } else {
      const fileName = rel.split("/").join("-");
      const filePath = process.env.NODE_ENV === "production"
        ? join("/tmp/uploads", fileName)
        : join(process.cwd(), "public", "uploads", fileName);
      buffer = await readFile(filePath);
    }
    const mime = format === "PNG" ? "image/png" : "image/jpeg";
    return { dataUrl: `data:${mime};base64,${buffer.toString("base64")}`, format };
  } catch {
    return null;
  }
}

function sectionHeading(doc: jsPDF, title: string, y: number): number {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...TEAL);
  doc.text(title.toUpperCase(), 15, y);
  doc.setDrawColor(...GRAY_LIGHT);
  doc.setLineWidth(0.3);
  doc.line(15, y + 2, 195, y + 2);
  doc.setTextColor(...GRAY_DARK);
  return y + 7;
}

function kvTable(doc: jsPDF, rows: [string, string][], startY: number): number {
  autoTable(doc, {
    body: rows,
    startY,
    margin: { left: 15, right: 15 },
    styles: { fontSize: 8.5, cellPadding: 1.8, overflow: "linebreak" },
    columnStyles: {
      0: { fontStyle: "bold", textColor: GRAY_MID, cellWidth: 52, fillColor: WHITE },
      1: { textColor: GRAY_DARK, fillColor: WHITE },
    },
    theme: "plain",
  });
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
}

function money(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Picks the largest font size (<= base, >= min) at which `text` fits within maxW (mm).
// The caller must set the intended font family/style first.
function fitFontSize(doc: jsPDF, text: string, maxW: number, base: number, min: number): number {
  let size = base;
  doc.setFontSize(size);
  while (size > min && doc.getTextWidth(text) > maxW) {
    size -= 0.5;
    doc.setFontSize(size);
  }
  return size;
}

export async function generateVoucherPdf(requestId: string): Promise<Buffer> {
  const request = await db.paymentRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: {
      requester: { select: { name: true, department: true, company: true } },
      attachments: { select: { fileName: true, docType: true, fileUrl: true } },
      voucherSignatures: {
        include: { signedBy: { select: { name: true } } },
        orderBy: { signedAt: "asc" },
      },
    },
  });

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  const cursiveFontBase64 = await loadCursiveFontBase64();
  const hasCursiveFont = !!cursiveFontBase64;
  if (hasCursiveFont) {
    doc.addFileToVFS(CURSIVE_FONT_FILE, cursiveFontBase64!);
    doc.addFont(CURSIVE_FONT_FILE, CURSIVE_FONT_NAME, "normal");
  }

  // Entity name (fall back to department mapping when the requester has no company)
  const entityName =
    request.company
      ? humanCompany(request.company)
      : getEntityForDepartment(request.department) === "NC"
      ? "NEXT Campus"
      : "NEXT Education Group";

  // ── Header ──────────────────────────────────────────────────────────────────
  doc.setFillColor(...TEAL);
  doc.rect(0, 0, pageW, 34, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...WHITE);
  doc.text(entityName, 15, 13);
  doc.setFontSize(12);
  doc.text("SUPPLIER PAYMENT VOUCHER", 15, 21);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(220, 245, 240);
  doc.text(`Voucher No.  ${request.requestNumber}`, 15, 28);
  doc.text(`Date:  ${formatDate(request.neededByDate)}`, pageW - 15, 28, { align: "right" });
  doc.setTextColor(...GRAY_DARK);

  // ── Payment type ──────────────────────────────────────────────────────────────
  let y = sectionHeading(doc, "Payment Type", 42);
  y = kvTable(doc, [["Payment Type", request.paymentTypeMethod ?? "-"]], y);

  // ── Payee information ──────────────────────────────────────────────────────────
  y = sectionHeading(doc, "Payee Information", y);
  y = kvTable(doc, [
    ["Payee Name", request.payeeName ?? "-"],
    ["Vendor Code", request.vendorCode ?? "-"],
    ["Address", request.payeeAddress ?? "-"],
  ], y);

  // ── Payment information ─────────────────────────────────────────────────────────
  y = sectionHeading(doc, "Payment Information", y);
  y = kvTable(doc, [
    ["Invoice No.", request.invoiceNo ?? "-"],
    ["Invoice Date", request.invoiceDate ? formatDate(request.invoiceDate) : "-"],
    ["Description", request.description],
    ["Currency", request.currency],
    ["Amount", money(request.currency, Number(request.amount))],
    ["Amount in Words", request.amountInWords ?? "-"],
  ], y);

  // ── Accounting information ───────────────────────────────────────────────────────
  y = sectionHeading(doc, "Accounting Information", y);
  y = kvTable(doc, [
    ["GL Account", request.glAccount ?? "-"],
    ["Cost Centre", request.costCentre ?? "-"],
    ["Department", humanDepartment(request.accountingDept)],
    ["Project / Activity Code", request.projectCode ?? "-"],
  ], y);

  // ── Bank details (if present) ────────────────────────────────────────────────────
  const hasBank = request.payeeBankName || request.bankAccountName || request.bankAccountNumber || request.bankReferenceNumber;
  if (hasBank) {
    y = sectionHeading(doc, "Bank Details", y);
    y = kvTable(doc, [
      ["Bank Name", request.payeeBankName ?? "-"],
      ["Account Name", request.bankAccountName ?? "-"],
      ["Account Number", request.bankAccountNumber ?? "-"],
      ["Reference Number", request.bankReferenceNumber ?? "-"],
    ], y);
  }

  // ── Finance use only ─────────────────────────────────────────────────────────────
  y = sectionHeading(doc, "Finance Use Only", y);
  y = kvTable(doc, [
    ["Payment Reference", request.paymentReference ?? "-"],
    ["Posting Date", request.postingDate ? formatDate(request.postingDate) : "-"],
    ["Processed By", request.processedByName ?? "-"],
  ], y);

  // ── Supporting documents ─────────────────────────────────────────────────────────
  if (request.attachments.length > 0) {
    y = sectionHeading(doc, "Supporting Documents", y);
    // Absolute file-serving URL: {NEXT_PUBLIC_APP_URL}{/api/uploads/...}
    const appBase = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
    const atts = request.attachments;
    const LINK_BLUE: [number, number, number] = [37, 99, 235];
    const CELL_PAD = 1.8;

    // Rendered with the same autoTable layout as every other section so the
    // label/value columns line up; the value cell gets a link annotation.
    autoTable(doc, {
      body: atts.map((a) => [a.docType ?? "Document", a.fileName] as [string, string]),
      startY: y,
      margin: { left: 15, right: 15 },
      styles: { fontSize: 8.5, cellPadding: CELL_PAD, overflow: "linebreak" },
      columnStyles: {
        0: { fontStyle: "bold", textColor: GRAY_MID, cellWidth: 52, fillColor: WHITE },
        1: { textColor: LINK_BLUE, fillColor: WHITE },
      },
      theme: "plain",
      didDrawCell: (data) => {
        if (data.section !== "body" || data.column.index !== 1) return;
        const a = atts[data.row.index];
        if (!a) return;
        const url = `${appBase}${a.fileUrl}`;
        // Underline the filename to signal a link
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        const textX = data.cell.x + CELL_PAD;
        const textW = doc.getTextWidth(a.fileName);
        const underlineY = data.cell.y + data.cell.height - CELL_PAD + 0.3;
        doc.setDrawColor(...LINK_BLUE);
        doc.setLineWidth(0.2);
        doc.line(textX, underlineY, textX + textW, underlineY);
        // Clickable link annotation over the filename
        doc.link(textX, data.cell.y, textW, data.cell.height, { url });
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 4;
    doc.setTextColor(...GRAY_DARK);
  }

  // ── Approval & Authorization (four signature blocks in one horizontal row) ───────
  // Pre-fetch any uploaded signature images
  const sigImages = new Map<string, { dataUrl: string; format: "PNG" | "JPEG" }>();
  for (const s of request.voucherSignatures) {
    if (s.signatureType === "UPLOADED") {
      const img = await readUploadBytes(s.signatureValue);
      if (img) sigImages.set(s.role, img);
    }
  }

  // Signatures render as one horizontal row of four columns; keep the whole row together
  const pageH = doc.internal.pageSize.getHeight();
  const boxH = 36;
  if (y > pageH - (boxH + 26)) {
    doc.addPage();
    y = 20;
  }
  y = sectionHeading(doc, "Approval & Authorization", y);

  const startX = 15;
  const contentW = pageW - 2 * startX; // 180mm on A4
  const gap = 4;
  const boxW = (contentW - 3 * gap) / 4; // four equal columns
  const pad = 3;
  const innerW = boxW - 2 * pad;

  SIG_BLOCKS.forEach((block, i) => {
    const x = startX + i * (boxW + gap);
    const by = y;

    doc.setDrawColor(...GRAY_LIGHT);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, by, boxW, boxH, 1.5, 1.5, "S");

    // Header (role label + sub-label, both sized to fit the narrow column)
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...GRAY_DARK);
    const labelSize = fitFontSize(doc, block.label, innerW, 7.5, 6);
    doc.setFontSize(labelSize);
    doc.text(block.label, x + pad, by + 5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...GRAY_MID);
    const subSize = fitFontSize(doc, block.sub, innerW, 6, 5);
    doc.setFontSize(subSize);
    doc.text(block.sub, x + pad, by + 9);

    const sig = request.voucherSignatures.find((s) => s.role === block.role);
    if (sig) {
      // Signature mark
      if (sig.signatureType === "UPLOADED" && sigImages.has(block.role)) {
        const img = sigImages.get(block.role)!;
        try {
          const props = doc.getImageProperties(img.dataUrl);
          const maxW = innerW;
          const maxH = 15;
          const ratio = Math.min(maxW / props.width, maxH / props.height);
          const w = props.width * ratio;
          const h = props.height * ratio;
          doc.addImage(img.dataUrl, img.format, x + pad, by + 13, w, h);
        } catch {
          // fall through to name only
        }
      } else {
        // Typed signature - cursive font matching the UI's signature style, shrunk to fit
        if (hasCursiveFont) {
          doc.setFont(CURSIVE_FONT_NAME, "normal");
        } else {
          doc.setFont("times", "italic"); // fallback if the font file failed to load
        }
        doc.setTextColor(...GRAY_DARK);
        const sigSize = fitFontSize(doc, sig.signatureValue, innerW, 16, 9);
        doc.setFontSize(sigSize);
        doc.text(sig.signatureValue, x + pad, by + 21);
      }
      // Signer name + date (sized to fit)
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...GRAY_DARK);
      const nameSize = fitFontSize(doc, sig.signedBy?.name ?? "-", innerW, 7, 5);
      doc.setFontSize(nameSize);
      doc.text(sig.signedBy?.name ?? "-", x + pad, by + boxH - 5);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(6);
      doc.setTextColor(...GRAY_MID);
      doc.text(formatDate(sig.signedAt), x + pad, by + boxH - 1.5);
    } else {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(7);
      doc.setTextColor(180, 180, 180);
      doc.text("Pending", x + pad, by + 21);
    }
  });

  y = y + boxH + 6;

  // ── Footer ────────────────────────────────────────────────────────────────────
  doc.setFillColor(249, 250, 251);
  doc.rect(0, pageH - 14, pageW, 14, "F");
  doc.setDrawColor(...GRAY_LIGHT);
  doc.setLineWidth(0.3);
  doc.line(0, pageH - 14, pageW, pageH - 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GRAY_MID);
  doc.text(`Payment Approvals  ·  ${entityName}  ·  Voucher ${request.requestNumber}`, pageW / 2, pageH - 8, { align: "center" });
  doc.text("This is a system-generated, fully authorised supplier payment voucher.", pageW / 2, pageH - 4, { align: "center" });

  const pdfArrayBuffer = doc.output("arraybuffer");
  return Buffer.from(pdfArrayBuffer);
}

// Generates the PDF, uploads it under vouchers/, and stores the key on the request.
// Returns the stored url, or null on failure (non-blocking - caller decides).
export async function renderAndStoreVoucherPdf(requestId: string): Promise<string | null> {
  try {
    const buffer = await generateVoucherPdf(requestId);
    const request = await db.paymentRequest.findUniqueOrThrow({
      where: { id: requestId },
      select: { requestNumber: true },
    });
    const fileName = `${request.requestNumber || requestId}.pdf`;
    const { url } = await uploadGeneratedPdf(buffer, requestId, fileName);
    await db.paymentRequest.update({ where: { id: requestId }, data: { voucherPdfUrl: url } });
    return url;
  } catch (err) {
    console.error("Voucher PDF generation failed:", err);
    return null;
  }
}
