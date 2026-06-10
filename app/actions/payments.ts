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

  const isReimbursement = request.requestType === 'REIMBURSEMENT';
  const file = formData.get("receipt") as File | null;
  if (!isReimbursement && (!file || file.size === 0)) {
    return { ok: false, error: "Receipt file is required." };
  }

  const maxBytes = 10 * 1024 * 1024;
  if (file && file.size > 0 && file.size > maxBytes) return { ok: false, error: "File must be 10 MB or smaller." };

  let url = '';
  let fileName = '';
  let fileSize = 0;
  if (file && file.size > 0) {
    const uploaded = await uploadReceipt(file, requestId);
    url = uploaded.url;
    fileName = uploaded.fileName;
    fileSize = uploaded.fileSize;
  }

  const isRecurring = request.totalCycles !== null && (request.totalCycles ?? 0) > 1;
  const currentCycle = request.currentCycle ?? 1;
  const totalCycles = request.totalCycles ?? 1;

  if (isRecurring) {
    const isLastCycle = currentCycle >= totalCycles;

    if (isLastCycle) {
      // Final cycle — complete the request normally
      const cycleUpsert = db.recurringCycle.upsert({
        where: { requestId_cycleNumber: { requestId, cycleNumber: currentCycle } },
        create: {
          requestId,
          cycleNumber: currentCycle,
          status: "COMPLETED",
          completedAt: new Date(),
          fileUrl: url || null,
          fileName: fileName || null,
          fileSize: fileSize || null,
          uploadedById: session.user.id,
        },
        update: {
          status: "COMPLETED",
          completedAt: new Date(),
          fileUrl: url || null,
          fileName: fileName || null,
          fileSize: fileSize || null,
          uploadedById: session.user.id,
        },
      });

      const statusUpdate = db.paymentRequest.update({
        where: { id: requestId },
        data: { status: "COMPLETED" },
      });

      const auditLog = db.auditLog.create({
        data: {
          requestId,
          actorId: session.user.id,
          action: "PAYMENT_COMPLETED",
          metadata: {
            paymentDate: String(formData.get("paymentDate") ?? ""),
            notes: String(formData.get("notes") ?? ""),
            receiptFileName: fileName || null,
            cycle: currentCycle,
            totalCycles,
          },
        },
      });

      if (fileName) {
        const receiptCreate = db.receipt.create({
          data: {
            requestId,
            uploadedById: session.user.id,
            fileUrl: url,
            fileName,
            fileSize,
          },
        });
        await db.$transaction([cycleUpsert, receiptCreate, statusUpdate, auditLog]);
      } else {
        await db.$transaction([cycleUpsert, statusUpdate, auditLog]);
      }

      revalidatePath(`/requests/${requestId}`);
      revalidatePath("/payments");
      revalidatePath("/dashboard");

      // Send final completion emails
      try {
        const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
        const requestUrl = `${appUrl}/requests/${requestId}`;
        const amountStr = `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
        const financeTeamName = session.user.name ?? session.user.email ?? "Finance Team";

        await sendEmail(
          request.requester.email,
          `All cycles completed for ${request.description}`,
          paymentCompletedToRequester(
            request.description,
            amountStr,
            url,
            request.requestNumber,
            requestUrl,
            isReimbursement
          )
        );
        await createNotification(
          request.requester.id,
          "All Payment Cycles Completed",
          `All ${totalCycles} payment cycles for ${request.description} have been processed`,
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
            `All cycles completed for ${request.description}`,
            paymentCompletedToFD(
              request.requester.name,
              request.description,
              amountStr,
              financeTeamName,
              request.requestNumber,
              requestUrl,
              isReimbursement
            )
          );
        }
        await createNotificationForMany(
          fds.map((u) => u.id),
          "All Payment Cycles Completed",
          `${financeTeamName} has completed all ${totalCycles} cycles for ${request.description}`,
          requestId
        );
      } catch (emailError) {
        console.error("Email notification failed:", emailError);
      }

      return { ok: true };
    } else {
      // Not the last cycle — mark current cycle complete, advance to next
      await db.$transaction([
        db.recurringCycle.upsert({
          where: { requestId_cycleNumber: { requestId, cycleNumber: currentCycle } },
          create: {
            requestId,
            cycleNumber: currentCycle,
            status: "COMPLETED",
            completedAt: new Date(),
            fileUrl: url || null,
            fileName: fileName || null,
            fileSize: fileSize || null,
            uploadedById: session.user.id,
          },
          update: {
            status: "COMPLETED",
            completedAt: new Date(),
            fileUrl: url || null,
            fileName: fileName || null,
            fileSize: fileSize || null,
            uploadedById: session.user.id,
          },
        }),
        db.paymentRequest.update({
          where: { id: requestId },
          data: { currentCycle: currentCycle + 1 },
        }),
        db.recurringCycle.create({
          data: {
            requestId,
            cycleNumber: currentCycle + 1,
            status: "PENDING",
          },
        }),
        db.auditLog.create({
          data: {
            requestId,
            actorId: session.user.id,
            action: "CYCLE_COMPLETED",
            metadata: {
              paymentDate: String(formData.get("paymentDate") ?? ""),
              notes: String(formData.get("notes") ?? ""),
              receiptFileName: fileName || null,
              cycle: currentCycle,
              totalCycles,
            },
          },
        }),
      ]);

      revalidatePath(`/requests/${requestId}`);
      revalidatePath("/payments");

      // Notify requester of cycle completion
      try {
        await createNotification(
          request.requester.id,
          `Cycle ${currentCycle} of ${totalCycles} Completed`,
          `Cycle ${currentCycle} for ${request.description} has been processed. ${totalCycles - currentCycle} cycle(s) remaining.`,
          requestId
        );
      } catch (notifError) {
        console.error("Cycle notification failed:", notifError);
      }

      return { ok: true };
    }
  }

  // ── One-time payment ──────────────────────────────────────────────────────────

  const statusUpdate = db.paymentRequest.update({
    where: { id: requestId },
    data: { status: "COMPLETED" },
  });

  const auditLog = db.auditLog.create({
    data: {
      requestId,
      actorId: session.user.id,
      action: "PAYMENT_COMPLETED",
      metadata: {
        paymentDate: String(formData.get("paymentDate") ?? ""),
        notes: String(formData.get("notes") ?? ""),
        receiptFileName: fileName || null,
      },
    },
  });

  if (fileName) {
    const receiptCreate = db.receipt.create({
      data: {
        requestId,
        uploadedById: session.user.id,
        fileUrl: url,
        fileName,
        fileSize,
      },
    });
    await db.$transaction([receiptCreate, statusUpdate, auditLog]);
  } else {
    await db.$transaction([statusUpdate, auditLog]);
  }

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/payments");
  revalidatePath("/dashboard");

  // Email notifications — non-blocking
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${requestId}`;
    const amountStr = `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    const financeTeamName = session.user.name ?? session.user.email ?? "Finance Team";

    await sendEmail(
      request.requester.email,
      `${isReimbursement ? 'Expense reimbursement' : 'Payment'} completed for ${request.description}`,
      paymentCompletedToRequester(
        request.description,
        amountStr,
        url,
        request.requestNumber,
        requestUrl,
        isReimbursement
      )
    );
    await createNotification(
      request.requester.id,
      isReimbursement ? "Reimbursement Processed" : "Payment Completed",
      isReimbursement
        ? `Your expense reimbursement for ${request.description} has been processed`
        : `Your payment request for ${request.description} has been processed`,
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
        `${isReimbursement ? 'Expense reimbursement' : 'Payment'} completed for ${request.description}`,
        paymentCompletedToFD(
          request.requester.name,
          request.description,
          amountStr,
          financeTeamName,
          request.requestNumber,
          requestUrl,
          isReimbursement
        )
      );
    }
    await createNotificationForMany(
      fds.map((u) => u.id),
      isReimbursement ? "Reimbursement Processed" : "Payment Completed",
      `${financeTeamName} has ${isReimbursement ? 'processed reimbursement' : 'completed payment'} for ${request.description}`,
      requestId
    );
  } catch (emailError) {
    console.error("Email notification failed:", emailError);
  }

  return { ok: true };
}
