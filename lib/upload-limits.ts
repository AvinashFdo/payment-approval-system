// Shared upload size limits - pure constants only, no AWS SDK, no env var reads. Safe to
// import from both server code (lib/s3-upload.ts, lib/upload.ts, server actions) and client
// components (lib/direct-upload.ts) without pulling S3 client setup into the browser bundle.
//
// MAX_DIRECT_UPLOAD_BYTES (50MB) is enforced twice: as a fast client-side pre-check before
// requesting a presigned URL, and as the REAL enforcement via S3's content-length-range
// policy condition (see getS3PresignedPost in lib/s3-upload.ts) - S3 rejects the upload
// itself if violated, regardless of what was declared.
//
// MAX_TOTAL_UPLOAD_BYTES (150MB) is a total-per-submission cap across every file in one
// create/update/resubmit call (all categories combined for SPV). Unlike the per-file limit,
// there is no S3-level mechanism for this (it spans multiple independent presigned uploads,
// not one policy) - the server-side check in lib/upload.ts's assertTotalUploadSize is the
// real enforcement here; the client-side pre-check in lib/direct-upload.ts is purely a fast,
// better-UX rejection before uploading anything.
//
// Neither number is ever surfaced in user-facing text - error messages stay generic.
export const MAX_DIRECT_UPLOAD_BYTES = 52428800; // 50MB per file
export const MAX_TOTAL_UPLOAD_BYTES = 157286400; // 150MB per submission
