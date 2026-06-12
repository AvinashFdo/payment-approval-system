import { readFile } from "fs/promises";
import { join, extname } from "path";
import { NextResponse } from "next/server";

// Serves uploaded files from /tmp/uploads/ in production (Amplify Lambda).
// Files are ephemeral — lost between Lambda invocations.
// In development, files are served statically from /public/uploads/ instead.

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

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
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
