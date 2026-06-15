import { generateApprovalPdf } from "../lib/generate-approval-pdf";

const requestId = process.argv[2];
if (!requestId) {
  console.error("Usage: tsx scripts/test-pdf.ts <requestId>");
  process.exit(1);
}

async function main() {
  console.log("[test-pdf] Generating PDF for request:", requestId);
  try {
    const buf = await generateApprovalPdf(requestId);
    console.log("[test-pdf] SUCCESS — buffer size:", buf.length, "bytes");
    require("fs").writeFileSync("/tmp/test-approval.pdf", buf);
    console.log("[test-pdf] Written to /tmp/test-approval.pdf");
  } catch (err) {
    console.error("[test-pdf] ERROR:", err);
  } finally {
    process.exit(0);
  }
}

main();
