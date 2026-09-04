import { readFile } from "fs/promises";
import { join, extname } from "path";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { db } from "./db";
import { formatDate, humanCompany } from "./format";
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
  { role: "LM_APPROVED_BY", label: "LM Approved By", sub: "Line Manager" },
  { role: "VERIFIED_BY", label: "Verified By", sub: "Finance Team" },
  { role: "APPROVED_BY", label: "Approved By", sub: "CEO / COO" },
  { role: "HEAD_OF_ACADEMICS_APPROVED_BY", label: "HOA Approved By", sub: "Head of Academics" },
  { role: "RECEIVED_BY", label: "Received By", sub: "Finance Director" },
] as const;

type SigBlock = (typeof SIG_BLOCKS)[number];

// LM_APPROVED_BY (Stage 3) is shared between two independent mechanisms - Faculty Payments
// (NEG, spvExecRoute === "FACULTY") and the NC Line Manager approval stage (NC, spvExecRoute
// always null) - so it is deliberately NOT gated on spvExecRoute at all. Either mechanism can
// skip the LM stage entirely (the creator already being the Line Manager, or NC's
// skipsLineManagerReview flag), in which case no LM_APPROVED_BY signature was ever created for
// this voucher. By the time this PDF is generated the whole chain has resolved (FD is signing,
// or has signed) - LM_APPROVED_BY is never "not yet signed", only "signed" or "genuinely
// skipped" - so its presence/absence in voucherSignatures is a reliable, purely data-driven
// signal, matching the exact same signature rows the live UI components already read via
// their own has(role) checks (see SpvProgress/SpvSignatures in components/spv-detail.tsx) -
// there is no separate "skip" flag to keep in sync with.
//
// APPROVED_BY and HEAD_OF_ACADEMICS_APPROVED_BY are a completely separate mechanism from the
// above and remain untouched: still keyed off spvExecRoute exactly as before ("FD" hides
// APPROVED_BY; "FACULTY" replaces it with the Head of Academics block instead).
function sigBlocksForRequest(
  spvExecRoute: string | null,
  voucherSignatures: { role: string }[],
): SigBlock[] {
  const hasLmSignature = voucherSignatures.some((s) => s.role === "LM_APPROVED_BY");

  if (spvExecRoute === "FACULTY") {
    return SIG_BLOCKS.filter((b) => {
      if (b.role === "LM_APPROVED_BY") return hasLmSignature;
      if (b.role === "APPROVED_BY") return false; // never applies to a Faculty Payment
      if (b.role === "HEAD_OF_ACADEMICS_APPROVED_BY") return true;
      return true;
    });
  }
  // Everything else (NC Line Manager stage, classic NEG CEO/FD routing, NEXT Finance,
  // historical null): FD skips Exec Review entirely (no APPROVED_BY stage);
  // HEAD_OF_ACADEMICS_APPROVED_BY never applies outside spvExecRoute === "FACULTY". LM_APPROVED_BY
  // now applies here too, whenever a real signature exists (NC Line Manager stage) - it stays
  // absent for every request where the LM stage never applied (NEXT Finance, classic NEG),
  // since those never produce an LM_APPROVED_BY signature either.
  return SIG_BLOCKS.filter((b) => {
    if (b.role === "LM_APPROVED_BY") return hasLmSignature;
    if (b.role === "HEAD_OF_ACADEMICS_APPROVED_BY") return false;
    if (b.role === "APPROVED_BY") return spvExecRoute !== "FD";
    return true;
  });
}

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
  // Payee Email is mandatory for every SPV going forward - included unconditionally. A
  // pre-widening record may still have payeeEmail = null (never backfilled); the "-" fallback
  // below matches every other row in this table, so it never renders an empty/broken cell.
  y = kvTable(doc, [
    ["Payee Name", request.payeeName ?? "-"],
    ["Vendor Code", request.vendorCode ?? "-"],
    ["Address", request.payeeAddress ?? "-"],
    ["Payee Email", request.payeeEmail ?? "-"],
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
    ["Department", request.accountingDept ?? "-"],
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

  // ── Approval & Authorization (3-4 blocks: one row; 5 blocks: two rows of 3 + 2) ───────
  // Pre-fetch any uploaded signature images
  const sigImages = new Map<string, { dataUrl: string; format: "PNG" | "JPEG" }>();
  for (const s of request.voucherSignatures) {
    if (s.signatureType === "UPLOADED") {
      const img = await readUploadBytes(s.signatureValue);
      if (img) sigImages.set(s.role, img);
    }
  }

  const sigBlocks = sigBlocksForRequest(request.spvExecRoute, request.voucherSignatures);

  // Up to 4 blocks still read cleanly as one row (unchanged from before). A Faculty Payment
  // that wasn't LM-skipped has 5 - at 5 equal columns each box narrows to ~33mm (innerW ~27mm),
  // which starts forcing role labels, signer names and the cursive signature mark down to
  // their minimum font sizes and reads cramped on a printed page. Splitting into two rows of
  // 3 + 2 lets every row reuse the exact same per-box width already used (and already legible)
  // for the FD route's 3-column case - no new width math, just applied per-row. Rows split
  // right after Finance Verification: row 1 is "how the voucher originated and was checked",
  // row 2 is "the approvals that finalise it" - a natural reading break, not an arbitrary cut.
  const ROW_SIZE = 3;
  const rows: SigBlock[][] =
    sigBlocks.length > 4
      ? [sigBlocks.slice(0, ROW_SIZE), sigBlocks.slice(ROW_SIZE)]
      : [sigBlocks];
  const colsPerRow = Math.max(...rows.map((r) => r.length));

  const pageH = doc.internal.pageSize.getHeight();
  const boxH = 36;
  const rowGap = 5;
  const totalBlockH = rows.length * boxH + (rows.length - 1) * rowGap;
  if (y > pageH - (totalBlockH + 26)) {
    doc.addPage();
    y = 20;
  }
  y = sectionHeading(doc, "Approval & Authorization", y);

  const startX = 15;
  const contentW = pageW - 2 * startX; // 180mm on A4
  const gap = 4;
  const boxW = (contentW - (colsPerRow - 1) * gap) / colsPerRow; // equal columns, shared across every row
  const pad = 3;
  const innerW = boxW - 2 * pad;

  rows.forEach((rowBlocks, rowIndex) => {
    const by = y + rowIndex * (boxH + rowGap);

    rowBlocks.forEach((block, i) => {
      const x = startX + i * (boxW + gap);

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
  });

  y = y + totalBlockH + 6;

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
