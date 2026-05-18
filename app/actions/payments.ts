"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { uploadReceipt } from "@/lib/upload";
import { sendEmail } from "@/lib/email";
import { paymentCompletedToRequester, paymentCompletedToFD } from "@/lib/email-templates";
import { createNotification, createNotificationForMany } from "@/lib/notifications";

export type PaymentResult = { ok: true } | { ok: false; error: string };

export async function completePayment(
  requestId: string,
  formData: FormData
): Promise<PaymentResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated." };
  if (session.user.role !== "FINANCE_TEAM") return { ok: false, error: "Not authorised." };

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: { select: { id: true, email: true, name: true, company: true } } },
  });
  if (!request) return { ok: false, error: "Request not found." };
  if (request.assignedFinanceMemberId !== session.user.id)
    return { ok: false, error: "This request is not assigned to you." };
  if (request.status !== "PENDING_PAYMENT")
    return { ok: false, error: "Request is not in PENDING_PAYMENT status." };

  const file = formData.get("receipt") as File | null;
  if (!file || file.size === 0) return { ok: false, error: "Receipt file is required." };

  const maxBytes = 10 * 1024 * 1024;
  if (file.size > maxBytes) return { ok: false, error: "File must be 10 MB or smaller." };

  const { url, fileName, fileSize } = await uploadReceipt(file, requestId);

  await db.$transaction([
    db.receipt.create({
      data: {
        requestId,
        uploadedById: session.user.id,
        fileUrl: url,
        fileName,
        fileSize,
      },
    }),
    db.paymentRequest.update({
      where: { id: requestId },
      data: { status: "COMPLETED" },
    }),
    db.auditLog.create({
      data: {
        requestId,
        actorId: session.user.id,
        action: "PAYMENT_COMPLETED",
        metadata: {
          paymentMethod: String(formData.get("paymentMethod") ?? ""),
          referenceNumber: String(formData.get("referenceNumber") ?? ""),
          paymentDate: String(formData.get("paymentDate") ?? ""),
          receiptFileName: fileName,
        },
      },
    }),
  ]);

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/payments");
  revalidatePath("/dashboard");

  // Email notifications — non-blocking
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${requestId}`;
    const receiptUrl = url;
    const amountStr = `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    const financeTeamName = session.user.name ?? session.user.email ?? "Finance Team";

    await sendEmail(
      request.requester.email,
      `Payment completed for ${request.description}`,
      paymentCompletedToRequester(
        request.description,
        amountStr,
        receiptUrl,
        requestId,
        requestUrl
      )
    );
    await createNotification(
      request.requester.id,
      "Payment Completed",
      `Your payment request for ${request.description} has been processed`,
      requestId
    );

    const fds = await db.user.findMany({
      where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
      select: { id: true, email: true },
    });
    const fdEmails = fds.map((u) => u.email);
    if (fdEmails.length > 0) {
      await sendEmail(
        fdEmails,
        `Payment completed for ${request.description}`,
        paymentCompletedToFD(
          request.requester.name,
          request.description,
          amountStr,
          financeTeamName,
          requestId,
          requestUrl
        )
      );
    }
    await createNotificationForMany(
      fds.map((u) => u.id),
      "Payment Completed",
      `${financeTeamName} has completed payment for ${request.description}`,
      requestId
    );
  } catch (emailError) {
    console.error("Email notification failed:", emailError);
  }

  return { ok: true };
}
