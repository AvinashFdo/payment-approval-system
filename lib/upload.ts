import { writeFile, mkdir } from "fs/promises";
import { join } from "path";

export interface UploadResult {
  url: string;
  fileName: string;
  fileSize: number;
}

// ── Local fallback ─────────────────────────────────────────────────────────────
// TODO: Replace with R2 upload once R2_ACCOUNT_ID / R2_ACCESS_KEY_ID /
//       R2_SECRET_ACCESS_KEY / R2_BUCKET_NAME / R2_PUBLIC_URL are configured
//       in .env.local. Install @aws-sdk/client-s3 (already done) and swap
//       isR2Configured() to return true after setting those env vars.
//
// Production note: In production (Amplify Lambda), only /tmp/ is writable.
// Files are served via /api/uploads/[...path] which reads from /tmp/uploads/.
// Files are ephemeral — lost between Lambda invocations. Migrate to S3/R2.

function isR2Configured(): boolean {
  return !!(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET_NAME &&
    process.env.R2_PUBLIC_URL
  );
}

function getUploadsDir(): string {
  if (process.env.NODE_ENV === "production") {
    return "/tmp/uploads";
  }
  return join(process.cwd(), "public", "uploads");
}

function getUploadUrl(fileName: string): string {
  if (process.env.NODE_ENV === "production") {
    return `/api/uploads/${fileName}`;
  }
  return `/uploads/${fileName}`;
}

async function uploadToR2(file: File, key: string): Promise<UploadResult> {
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3");

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID!}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
  });

  const buffer = Buffer.from(await file.arrayBuffer());

  await client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME!,
      Key: key,
      Body: buffer,
      ContentType: file.type || "application/octet-stream",
      ContentLength: buffer.byteLength,
    })
  );

  const publicUrl = `${process.env.R2_PUBLIC_URL!.replace(/\/$/, "")}/${key}`;
  return { url: publicUrl, fileName: file.name, fileSize: file.size };
}

async function saveLocally(file: File, key: string): Promise<UploadResult> {
  const uploadsDir = getUploadsDir();

  try {
    await mkdir(uploadsDir, { recursive: true });
  } catch {
    // Directory may already exist or be read-only — proceed and let writeFile surface real errors
  }

  const fileName = key.replace(/\//g, "-");
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(join(uploadsDir, fileName), buffer);
  return { url: getUploadUrl(fileName), fileName: file.name, fileSize: file.size };
}

export async function uploadReceipt(file: File, requestId: string): Promise<UploadResult> {
  const timestamp = Date.now();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `receipts/${requestId}/${timestamp}-${safeName}`;

  if (isR2Configured()) {
    return uploadToR2(file, key);
  }
  return saveLocally(file, key);
}

export async function uploadAttachment(file: File, requestId: string): Promise<UploadResult> {
  const timestamp = Date.now();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const key = `attachments/${requestId}/${timestamp}-${safeName}`;

  if (isR2Configured()) {
    return uploadToR2(file, key);
  }
  return saveLocally(file, key);
}
