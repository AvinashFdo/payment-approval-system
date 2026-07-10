import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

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

export async function deleteFromS3(key: string): Promise<void> {
  await s3.send(
    new DeleteObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME!,
      Key: key,
    })
  );
}
