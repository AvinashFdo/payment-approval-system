import { readFile } from "fs/promises";
import { join, extname } from "path";
import { NextResponse } from "next/server";
import { getS3SignedUrl } from "@/lib/s3-upload";

// Serves uploaded files.
// S3 configured → reconstruct the S3 key, generate a signed URL, redirect.
// Not configured  → read from local filesystem (dev: public/uploads, prod: /tmp/uploads).

const MIME: Record<string, string> = {
  ".pdf":  "application/pdf",
  ".png":  "image/png",
  ".jpg":  "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif":  "image/gif",
  ".webp": "image/webp",
  ".txt":  "text/plain",
  ".doc":  "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls":  "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function isS3Configured(): boolean {
  return !!(
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY &&
    process.env.S3_BUCKET_NAME
  );
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;

  if (isS3Configured()) {
    // path segments form the S3 key: ['receipts', 'reqId', 'timestamp-file.pdf']
    const key = path.join("/");
    try {
      const signedUrl = await getS3SignedUrl(key);
      return NextResponse.redirect(signedUrl);
    } catch {
      return new NextResponse("Not found", { status: 404 });
    }
  }

  // Local filesystem fallback (development or S3 not yet configured)
  const fileName = path.join("-");
  const filePath =
    process.env.NODE_ENV === "production"
      ? join("/tmp/uploads", fileName)
      : join(process.cwd(), "public", "uploads", fileName);

  try {
    const buffer = await readFile(filePath);
    const ext = extname(fileName).toLowerCase();
    const contentType = MIME[ext] ?? "application/octet-stream";
    return new NextResponse(buffer, {
      headers: { "Content-Type": contentType },
    });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
