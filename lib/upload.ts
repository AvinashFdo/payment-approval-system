import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { uploadToS3 } from "./s3-upload";
import { cropSignatureWhitespace } from "./image-crop";

export interface UploadResult {
  url: string;
  fileName: string;
  fileSize: number;
}

// File storage strategy:
//   S3 configured (S3_ACCESS_KEY_ID set) → upload to S3, store key, serve via signed URL
//   Not configured → save to local filesystem (dev: public/uploads, prod: /tmp/uploads)
//
// All stored URLs go through /api/uploads/[...path], which redirects to a signed URL
// (S3) or reads from disk (local). This means no call sites need to change.

function isS3Configured(): boolean {
  return !!(
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY &&
    process.env.S3_BUCKET_NAME
  );
}

function getUploadsDir(): string {
  return process.env.NODE_ENV === "production"
    ? "/tmp/uploads"
    : join(process.cwd(), "public", "uploads");
}

async function saveToS3(file: File, key: string): Promise<UploadResult> {
  // Split "folder/sub/filename.ext" → folder="folder/sub", fileName="filename.ext"
  const lastSlash = key.lastIndexOf("/");
  const folder = lastSlash >= 0 ? key.substring(0, lastSlash) : "";
  const fileName = lastSlash >= 0 ? key.substring(lastSlash + 1) : key;
  const buffer = Buffer.from(await file.arrayBuffer());
  const s3Key = await uploadToS3(buffer, fileName, file.type || "application/octet-stream", folder);
  return { url: `/api/uploads/${s3Key}`, fileName: file.name, fileSize: file.size };
}

async function saveLocally(file: File, key: string): Promise<UploadResult> {
  const uploadsDir = getUploadsDir();
  try {
    await mkdir(uploadsDir, { recursive: true });
  } catch {
    // Directory may already exist or parent is read-only - writeFile surfaces real errors
  }
  const fileName = key.replace(/\//g, "-");
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(join(uploadsDir, fileName), buffer);
  return { url: `/api/uploads/${fileName}`, fileName: file.name, fileSize: file.size };
}

function buildKey(folder: string, requestId: string, originalName: string): string {
  const timestamp = Date.now();
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
  return `${folder}/${requestId}/${timestamp}-${safeName}`;
}

export async function uploadReceipt(file: File, requestId: string): Promise<UploadResult> {
  const key = buildKey("receipts", requestId, file.name);
  return isS3Configured() ? saveToS3(file, key) : saveLocally(file, key);
}

export async function uploadAttachment(file: File, requestId: string): Promise<UploadResult> {
  const key = buildKey("attachments", requestId, file.name);
  return isS3Configured() ? saveToS3(file, key) : saveLocally(file, key);
}

// Signature images live under signatures/{userId}/... (no request id yet at signing time)
export async function uploadSignature(file: File, userId: string): Promise<UploadResult> {
  const key = buildKey("signatures", userId, file.name);
  const croppedFile = await cropSignatureFile(file);
  return isS3Configured() ? saveToS3(croppedFile, key) : saveLocally(croppedFile, key);
}

// Trims excess whitespace/transparent margin around the signature mark so it isn't
// tiny inside its display box. Falls back to the original file on any failure - never
// blocks the upload on a cropping error.
async function cropSignatureFile(file: File): Promise<File> {
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const cropped = await cropSignatureWhitespace(buffer);
    if (!cropped) return file;
    return new File([new Uint8Array(cropped)], file.name, { type: file.type });
  } catch {
    return file;
  }
}

// Server-generated PDF (e.g. the final signed voucher) - stored under vouchers/{requestId}/...
export async function uploadGeneratedPdf(buffer: Buffer, requestId: string, fileName: string): Promise<UploadResult> {
  const key = buildKey("vouchers", requestId, fileName);
  if (isS3Configured()) {
    const lastSlash = key.lastIndexOf("/");
    const folder = key.substring(0, lastSlash);
    const name = key.substring(lastSlash + 1);
    const s3Key = await uploadToS3(buffer, name, "application/pdf", folder);
    return { url: `/api/uploads/${s3Key}`, fileName, fileSize: buffer.length };
  }
  const uploadsDir = getUploadsDir();
  try {
    await mkdir(uploadsDir, { recursive: true });
  } catch {
    // Directory may already exist
  }
  const localName = key.replace(/\//g, "-");
  await writeFile(join(uploadsDir, localName), buffer);
  return { url: `/api/uploads/${localName}`, fileName, fileSize: buffer.length };
}
