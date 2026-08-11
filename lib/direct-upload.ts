import { getPresignedUploadUrl } from "@/app/actions/uploads";
import type { UploadedFileRef } from "@/lib/upload";
import { MAX_TOTAL_UPLOAD_BYTES } from "@/lib/upload-limits";

// Shared client-side direct-to-S3 upload helpers (Stage 2 built these inline in
// request-form.tsx; Stage 3 extracts them here since createRequest, updateRequest,
// createSupplierPaymentRequest, and resubmitSupplierPaymentRequest's forms all need the
// exact same behavior - no per-form reimplementation).

// One shared, client-generated placeholder for every file in a single form submission -
// the real PaymentRequest row may not exist yet at upload time (creation flows), so there's
// no real request id to key the S3 folder on for those. Never needs to match the eventual
// DB primary key; it only needs to be stable and collision-resistant for the lifetime of
// one submission. See app/actions/uploads.ts for how this gets combined with the
// authenticated user's own id server-side before being used as the actual S3 key segment.
export function newUploadSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// Direct-to-S3 upload for one file: request a presigned POST, then submit the file as
// multipart form data straight to S3 (per S3's presigned-POST requirements, "file" must be
// the last field). Throws with a user-safe message on any failure - never states the exact
// size limit, matching app/actions/uploads.ts's own generic error text.
export async function uploadFileDirectly(file: File, sessionId: string): Promise<UploadedFileRef> {
  const presign = await getPresignedUploadUrl({
    folder: "attachments",
    requestId: sessionId,
    fileName: file.name,
    contentType: file.type || "application/octet-stream",
    fileSize: file.size,
  });
  if (!presign.ok) {
    throw new Error(presign.error);
  }
  const body = new FormData();
  Object.entries(presign.fields).forEach(([field, value]) => body.append(field, value));
  body.append("file", file);
  const res = await fetch(presign.url, { method: "POST", body });
  if (!res.ok) {
    throw new Error("This file could not be uploaded. It may be too large.");
  }
  return { key: presign.key, fileName: file.name, fileSize: file.size };
}

// Fast, better-UX pre-check on the total size of everything about to be uploaded in this
// submission (all categories combined for SPV), BEFORE requesting even one presigned URL -
// avoids wasting time uploading files 1-9 only to fail on file 10. existingSizes is for
// edit/resubmit forms with already-persisted attachments being kept (see the callers in
// edit-request-form.tsx / spv-edit-form.tsx) - omit for creation forms, which have none.
// This is NOT the real enforcement - see assertTotalUploadSize in lib/upload.ts for that -
// so a mismatch between this and the server-side literal would only affect UX timing, never
// correctness; both read the same MAX_TOTAL_UPLOAD_BYTES constant regardless.
export function checkTotalUploadSize(files: File[], existingSizes: number[] = []): string | null {
  const total = files.reduce((sum, f) => sum + f.size, 0) + existingSizes.reduce((sum, s) => sum + s, 0);
  if (total > MAX_TOTAL_UPLOAD_BYTES) {
    return "Total upload size is too large. Please reduce the number or size of files.";
  }
  return null;
}

// Uploads a batch of files sequentially, reporting simple "N of M" progress via onProgress.
// Returns the uploaded refs on full success, or null on the first failure (via onError) -
// callers should abort the whole submission on null, leaving form state/staged files
// untouched so the user can retry without re-entering anything.
export async function uploadAllDirectly(
  files: File[],
  sessionId: string,
  onProgress: (done: number, total: number) => void,
  onError: (fileName: string, message: string) => void
): Promise<UploadedFileRef[] | null> {
  const uploaded: UploadedFileRef[] = [];
  onProgress(0, files.length);
  for (const file of files) {
    try {
      uploaded.push(await uploadFileDirectly(file, sessionId));
      onProgress(uploaded.length, files.length);
    } catch (err) {
      onError(file.name, err instanceof Error ? err.message : "Upload failed.");
      return null;
    }
  }
  return uploaded;
}
