import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { MAX_DIRECT_UPLOAD_BYTES } from "./upload-limits";

// S3 Bucket Setup:
// 1. Bucket: payment-approvals-uploads in ap-southeast-1
// 2. Block all public access: ON
// 3. IAM user with AmazonS3FullAccess policy
// 4. Add env vars to Amplify Console: S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_BUCKET_NAME
//    Note: AWS_ prefix is reserved by Amplify - use S3_ prefix instead.

const s3 = new S3Client({
  region: process.env.S3_REGION!,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID!,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
  },
});

export async function uploadToS3(
  file: Buffer,
  fileName: string,
  mimeType: string,
  folder: string = "uploads"
): Promise<string> {
  const key = folder ? `${folder}/${fileName}` : fileName;
  await s3.send(
    new PutObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME!,
      Key: key,
      Body: file,
      ContentType: mimeType,
    })
  );
  return key;
}

export async function getS3ObjectBytes(key: string): Promise<Buffer> {
  const res = await s3.send(
    new GetObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME!,
      Key: key,
    })
  );
  const bytes = await res.Body!.transformToByteArray();
  return Buffer.from(bytes);
}

// Builds a Content-Disposition header value that lets the browser open the file inline
// (PDFs/images render in a new tab via the browser's built-in viewer, which still offers
// its own save/download option) under its original name instead of the timestamp-prefixed
// storage key. Strips quotes/CR/LF from the ASCII fallback (header-injection safety) and
// adds the RFC 5987 UTF-8 form so non-ASCII original filenames still round-trip correctly.
// Types with no in-browser viewer (e.g. ZIP) still prompt to save regardless - that's
// standard browser behaviour, not something this header can override.
export function buildContentDisposition(originalFileName: string): string {
  const asciiFallback = originalFileName.replace(/["\r\n]/g, "");
  const encoded = encodeURIComponent(originalFileName);
  return `inline; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export async function getS3SignedUrl(key: string, downloadFileName?: string): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: process.env.S3_BUCKET_NAME!,
    Key: key,
    ...(downloadFileName ? { ResponseContentDisposition: buildContentDisposition(downloadFileName) } : {}),
  });
  return getSignedUrl(s3, command, { expiresIn: 3600 });
}

// MAX_DIRECT_UPLOAD_BYTES (50MB) now lives in lib/upload-limits.ts, shared with the
// client-safe direct-upload helpers (Stage 4) rather than defined here alone - re-exported
// so existing importers (app/actions/uploads.ts) don't need to change.
export { MAX_DIRECT_UPLOAD_BYTES };

export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
}

// Direct-to-S3 upload side (Stage 1 of the presigned-upload migration): the browser POSTs
// the file as multipart form data straight to this URL (using the returned `fields`
// alongside the file), bypassing the server action entirely - this is what avoids the
// Lambda payload-size ceiling that causes the 413 on large multi-file submissions.
//
// Presigned POST, not presigned PUT: a plain presigned PUT (PutObjectCommand +
// getSignedUrl) only lets S3 verify *who* can write to a key - it has no way to enforce
// *how much* they write, since there's no policy document attached to a PUT's signature.
// A presigned POST carries a signed policy with explicit Conditions, including
// content-length-range, which S3 evaluates and rejects the upload for if violated - this
// makes the 50MB limit a real S3-side enforcement, not just the caller's pre-check on a
// value the client could simply lie about. The 50MB check in app/actions/uploads.ts (on
// the *declared* size) still runs first, purely as a fast, better-UX rejection before
// bothering to generate a URL at all - this is now the actual enforcement.
//
// Short expiry relative to the 3600s download URL - this only needs to live long enough
// for the browser to start and finish a single POST (a few minutes covers slow connections
// up to the 50MB cap) rather than a full user session like a download link might get
// reused across.
export async function getS3PresignedPost(key: string, contentType: string): Promise<PresignedPost> {
  return createPresignedPost(s3, {
    Bucket: process.env.S3_BUCKET_NAME!,
    Key: key,
    Conditions: [
      ["content-length-range", 0, MAX_DIRECT_UPLOAD_BYTES],
      ["eq", "$Content-Type", contentType],
    ],
    Fields: {
      "Content-Type": contentType,
    },
    Expires: 300, // 5 minutes
  });
}

export async function deleteFromS3(key: string): Promise<void> {
  await s3.send(
    new DeleteObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME!,
      Key: key,
    })
  );
}
