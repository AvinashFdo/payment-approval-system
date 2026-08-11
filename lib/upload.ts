import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import { uploadToS3 } from "./s3-upload";
import { cropSignatureWhitespace } from "./image-crop";
import { MAX_TOTAL_UPLOAD_BYTES } from "./upload-limits";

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

export function isS3Configured(): boolean {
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

// Exported so app/actions/uploads.ts (direct-to-S3 presigned uploads) can build the exact
// same key shape/sanitization as the existing server-action-proxied upload path, without
// duplicating this logic.
export function buildKey(folder: string, requestId: string, originalName: string): string {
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

// ── Direct-to-S3 upload support (Stage 2/3 of the presigned-upload migration) ──────────────
// A file reference the client already uploaded to S3 itself (via getPresignedUploadUrl in
// app/actions/uploads.ts + a direct POST), sent back to a server action as JSON instead of
// a raw File. Shared here (not duplicated per action file) since createRequest,
// updateRequest, createSupplierPaymentRequest, and resubmitSupplierPaymentRequest all
// receive and validate these the same way.
export interface UploadedFileRef {
  key: string;
  fileName: string;
  fileSize: number;
  // SPV only - the Attachment category ("Invoice" | "Purchase Order" | "Goods Received
  // Note" | "Receipt" | "Other"). Undefined for Payment/Reimbursement, which have no
  // categories.
  docType?: string;
}

export function parseUploadedFileRefs(raw: string): UploadedFileRef[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    for (const item of parsed) {
      if (
        typeof item !== "object" || item === null ||
        typeof (item as Record<string, unknown>).key !== "string" || !(item as { key: string }).key.trim() ||
        typeof (item as Record<string, unknown>).fileName !== "string" || !(item as { fileName: string }).fileName.trim() ||
        typeof (item as Record<string, unknown>).fileSize !== "number" || (item as { fileSize: number }).fileSize <= 0 ||
        ((item as Record<string, unknown>).docType !== undefined &&
          (typeof (item as Record<string, unknown>).docType !== "string" || !(item as { docType: string }).docType.trim()))
      ) {
        return null;
      }
    }
    return parsed as UploadedFileRef[];
  } catch {
    return null;
  }
}

// Confirms every key was minted for THIS authenticated user via getPresignedUploadUrl,
// which always prefixes the S3 key's folder segment with the session's own user id (see
// app/actions/uploads.ts) - never client-controlled. A plain string-prefix check, no extra
// S3 call: nobody but this user could ever have obtained a presigned POST whose signed
// policy targets a key under this exact prefix, so a fabricated or borrowed key from
// another user's upload is rejected outright. This does NOT confirm the object was
// actually uploaded to S3 (that would need a HeadObject call per file) - a validly-minted
// key nobody ever wrote to just becomes a broken download link later, not a data exposure,
// since the prefix check already rules out ever accepting another user's real file.
//
// folder defaults to "attachments" since every current call site (Payment/Reimbursement
// creation and edit, SPV creation and resubmit) uses that one folder exclusively.
export function assertOwnedUploadKeys(refs: UploadedFileRef[], userId: string, folder = "attachments"): string | null {
  const requiredPrefix = `${folder}/${userId}-`;
  for (const ref of refs) {
    if (!ref.key.startsWith(requiredPrefix)) {
      return "Invalid or unauthorized file reference.";
    }
  }
  return null;
}

// Total-per-submission cap (Stage 4), shared by all 4 upload-accepting actions rather than
// duplicated. Unlike the per-file limit, there is no S3-level mechanism for this - it spans
// multiple independent presigned uploads, not one policy document - so THIS check is the
// real, authoritative enforcement (the client-side equivalent in lib/direct-upload.ts is
// purely a fast pre-check, same relationship as the per-file limit's client check vs S3's
// own content-length-range enforcement).
//
// Callers pass a flat list of every byte size that will count toward this submission's
// total: new file/ref sizes always; for edits/resubmits, ALSO the sizes of every KEPT
// existing Attachment row (already-persisted, excluding any about to be removed) - see
// updateRequest and resubmitSupplierPaymentRequest, where someone could have 140MB of
// existing attachments and add 20MB more, exceeding the total even though the new batch
// alone looks fine. Creation paths (createRequest, createSupplierPaymentRequest) have no
// existing attachments, so they simply never pass anything for that half.
export function assertTotalUploadSize(fileSizes: number[]): string | null {
  const total = fileSizes.reduce((sum, size) => sum + size, 0);
  if (total > MAX_TOTAL_UPLOAD_BYTES) {
    return "Total upload size is too large. Please reduce the number or size of files.";
  }
  return null;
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
