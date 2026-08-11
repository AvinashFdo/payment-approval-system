"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { z } from "zod";
import { buildKey, isS3Configured } from "@/lib/upload";
import { getS3PresignedPost, MAX_DIRECT_UPLOAD_BYTES, type PresignedPost } from "@/lib/s3-upload";

// Stage 1 of the direct-to-S3 presigned-upload migration - backend infrastructure only.
// Stage 2 wires this into createRequest (Payment + Reimbursement creation) - see that
// action for the first real caller. This action only hands back a presigned POST (url +
// fields) + the S3 key the caller will eventually persist as Attachment.fileUrl (via the
// existing `/api/uploads/<key>` format) - it never receives or touches file bytes itself,
// which is exactly what sidesteps the Lambda payload-size ceiling causing the production
// 413.
//
// Per-file cap only, this stage - a separate 150MB total-per-submission cap is a later
// stage and is NOT enforced here.
//
// This is a fast, better-UX pre-check on the client's *claimed* size only - reject before
// even generating a URL. The REAL enforcement is the content-length-range condition baked
// into the presigned POST policy (see getS3PresignedPost in lib/s3-upload.ts), which S3
// itself evaluates against the actual bytes received, so this constant must match
// MAX_DIRECT_UPLOAD_BYTES exactly - reusing that export rather than a separate literal so
// the two can never drift apart.
const MAX_FILE_SIZE = MAX_DIRECT_UPLOAD_BYTES; // never surfaced in user-facing error text

// The three folders used by buildKey() for browser-uploaded (not server-generated) files.
// "vouchers" (the generated signed PDF) is deliberately excluded - that's never a browser
// upload.
const UPLOAD_FOLDERS = ["attachments", "receipts", "signatures"] as const;

const presignSchema = z.object({
  folder: z.enum(UPLOAD_FOLDERS),
  // A caller-supplied context id for buildKey()'s second parameter - an existing
  // PaymentRequest id for post-creation call sites (attachments/receipts), a User id for
  // signatures, OR, for pre-creation flows like createRequest (Stage 2), a client-generated
  // placeholder (e.g. crypto.randomUUID()) shared by every file in one submission, since the
  // real PaymentRequest row doesn't exist yet at upload time. This placeholder never needs
  // to match the eventual DB primary key - it's purely a stable, collision-resistant string
  // to group a submission's files under one S3 "folder". See the userId-prefixing below for
  // why an arbitrary/guessed value here can't be used to reference another user's files.
  requestId: z.string().trim().min(1, "Missing request context."),
  fileName: z.string().trim().min(1, "Missing file name."),
  contentType: z.string().trim().min(1, "Missing content type."),
  fileSize: z.number().int().positive("Invalid file size."),
});

export type PresignInput = z.infer<typeof presignSchema>;

// The caller performs a multipart POST to `url`, submitting `fields` as form fields
// alongside the file itself (field name "file", appended last) - not a raw-body PUT.
export type PresignResult =
  | { ok: true; url: string; fields: PresignedPost["fields"]; key: string }
  | { ok: false; error: string };

export async function getPresignedUploadUrl(input: PresignInput): Promise<PresignResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated." };

  const parsed = presignSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid upload request." };
  }
  const { folder, requestId, fileName, contentType, fileSize } = parsed.data;

  // Fast, better-UX rejection on the client's claimed size - see the comment above
  // MAX_FILE_SIZE. Generic message: the exact limit is never stated to the user.
  if (fileSize > MAX_FILE_SIZE) {
    return { ok: false, error: "This file is too large." };
  }

  // Reuse the exact same gate the existing upload path uses, so local dev (no S3
  // credentials configured) never attempts to presign against a real bucket that doesn't
  // exist for it - this action simply isn't usable there yet, same as it isn't called from
  // anywhere yet in this stage.
  if (!isS3Configured()) {
    return { ok: false, error: "Direct upload is not available in this environment." };
  }

  // The folder segment is always prefixed with the AUTHENTICATED session's own user id -
  // server-derived, never the client-supplied value - so the resulting key can only ever
  // live under this user's own namespace. This is what lets a downstream consumer (e.g.
  // createRequest) cheaply verify a submitted key was genuinely minted for the current user
  // (a plain string-prefix check, no extra S3 call) rather than fabricated to reference, or
  // collide with, another user's upload - nobody but this authenticated session could have
  // obtained a presigned POST whose signed policy targets a key under this exact prefix.
  const scopedContextId = `${session.user.id}-${requestId}`;
  const key = buildKey(folder, scopedContextId, fileName);
  const { url, fields } = await getS3PresignedPost(key, contentType);
  return { ok: true, url, fields, key };
}
