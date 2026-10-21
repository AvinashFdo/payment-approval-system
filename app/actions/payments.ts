"use server";

import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { uploadReceipt } from "@/lib/upload";
import { sendEmail } from "@/lib/email";
import {
  paymentCompletedToRequester,
  recurringPaymentSetupToRequester,
} from "@/lib/email-templates";
import { createNotification } from "@/lib/notifications";
import { getExchangeRate, EXCHANGE_RATE_UNAVAILABLE_MESSAGE } from "@/lib/exchange-rate";
import { getCycleDueDate } from "@/lib/format";
import { getRequirePaymentReceipt } from "@/lib/settings";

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
    include: {
      requester: { select: { id: true, email: true, name: true, company: true } },
      creditCard: { select: { id: true, currency: true } },
    },
  });
  if (!request) return { ok: false, error: "Request not found." };
  if (request.assignedFinanceMemberId !== session.user.id)
    return { ok: false, error: "This request is not assigned to you." };
  if (request.status !== "PENDING_PAYMENT")
    return { ok: false, error: "Request is not in PENDING_PAYMENT status." };

  const isReimbursement = request.requestType === 'REIMBURSEMENT';
  const file = formData.get("receipt") as File | null;
  // The receipt is mandatory unless an Admin has switched the requirement off (/admin/settings).
  // Read here, at action time, so a form rendered before the switch flipped can't bypass it.
  if ((!file || file.size === 0) && (await getRequirePaymentReceipt())) {
    return { ok: false, error: "Proof of payment is required." };
  }

  const maxBytes = 10 * 1024 * 1024;
  if (file && file.size > 0 && file.size > maxBytes) return { ok: false, error: "File must be 10 MB or smaller." };

  const isRecurring = request.totalCycles !== null && (request.totalCycles ?? 0) > 1;
  const totalCycles = request.totalCycles ?? 1;

  // Recurring cycles 2..N auto-deduct from the card. If the card's currency differs from the
  // request's, they need a live exchange rate - looked up BEFORE the receipt upload or any other
  // write, so an unavailable rate blocks completion outright (no upload, no cycles, no status
  // change) instead of scheduling every future cycle at a made-up rate. One-time payments never
  // convert here, so they are unaffected.
  const cycleCardId = request.creditCard?.id;
  const cycleCardCurrency = request.creditCard?.currency ?? request.currency;
  let cycleRate = 1;
  if (isRecurring && cycleCardId && request.currency !== cycleCardCurrency) {
    const rate = await getExchangeRate(request.currency, cycleCardCurrency);
    if (rate === null) return { ok: false, error: EXCHANGE_RATE_UNAVAILABLE_MESSAGE };
    cycleRate = rate;
  }

  let url = '';
  let fileName = '';
  let fileSize = 0;
  if (file && file.size > 0) {
    const uploaded = await uploadReceipt(file, requestId);
    url = uploaded.url;
    fileName = uploaded.fileName;
    fileSize = uploaded.fileSize;
  }

  // Optional for both PAYMENT and REIMBURSEMENT - this is the first and only entry point
  // for it on these two request types (unlike SPV, which can already set it earlier at
  // Finance Verification), so it's always shown here rather than conditionally. A lone "-"
  // is a common habit for "nothing to put here" in an optional field - treat it exactly like
  // empty, not as a real reference value.
  const paymentReferenceRaw = (formData.get("paymentReference") as string | null)?.trim();
  const paymentReferenceInput = paymentReferenceRaw && paymentReferenceRaw !== "-" ? paymentReferenceRaw : undefined;

  if (isRecurring) {
    // Finance Team only processes Cycle 1. Remaining cycles auto-deduct from the card.
    const completionDate = new Date();

    // Build auto-deduct CardBalanceEntry records for cycles 2..N
    const cardId = cycleCardId;
    const cardCurrency = cycleCardCurrency;
    const autoEntries: Prisma.CardBalanceEntryCreateManyInput[] = [];

    if (cardId) {
      const requestCurrency = request.currency;
      const rate = cycleRate; // resolved before the upload above; 1 when currencies match

      for (let cycle = 2; cycle <= totalCycles; cycle++) {
        const cycleDate = getCycleDueDate(completionDate, request.billingCycle ?? "monthly", cycle);
        const originalAmount = new Prisma.Decimal(Number(request.amount));
        const convertedAmount = new Prisma.Decimal(Number(request.amount) * rate);
        autoEntries.push({
          cardId,
          type: "PAYMENT",
          amount: convertedAmount,
          originalAmount: requestCurrency !== cardCurrency ? originalAmount : null,
          originalCurrency: requestCurrency !== cardCurrency ? requestCurrency : null,
          exchangeRate: requestCurrency !== cardCurrency ? new Prisma.Decimal(rate) : null,
          month: cycleDate.getMonth() + 1,
          year: cycleDate.getFullYear(),
          note: `Auto-deducted - Cycle ${cycle} of ${totalCycles} - ${request.requestNumber ?? requestId}`,
          createdBy: session.user.id,
          createdAt: cycleDate,
        });
      }
    }

    // Mark Cycle 1 RecurringCycle complete, set request to COMPLETED
    const cycleUpsert = db.recurringCycle.upsert({
      where: { requestId_cycleNumber: { requestId, cycleNumber: 1 } },
      create: {
        requestId,
        cycleNumber: 1,
        status: "COMPLETED",
        completedAt: completionDate,
        fileUrl: url || null,
        fileName: fileName || null,
        fileSize: fileSize || null,
        uploadedById: session.user.id,
      },
      update: {
        status: "COMPLETED",
        completedAt: completionDate,
        fileUrl: url || null,
        fileName: fileName || null,
        fileSize: fileSize || null,
        uploadedById: session.user.id,
      },
    });

    const statusUpdate = db.paymentRequest.update({
      where: { id: requestId },
      data: {
        status: "COMPLETED",
        currentCycle: 1,
        ...(paymentReferenceInput ? { paymentReference: paymentReferenceInput } : {}),
      },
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
          cycle: 1,
          totalCycles,
          autoScheduledCycles: totalCycles - 1,
        },
      },
    });

    if (fileName) {
      await db.$transaction([
        cycleUpsert, statusUpdate, auditLog,
        db.receipt.create({
          data: { requestId, uploadedById: session.user.id, fileUrl: url, fileName, fileSize },
        }),
      ]);
    } else {
      await db.$transaction([cycleUpsert, statusUpdate, auditLog]);
    }

    // Create auto-deduct entries outside the transaction (createMany not supported in all Prisma $transaction forms)
    if (autoEntries.length > 0) {
      await db.cardBalanceEntry.createMany({ data: autoEntries });
    }

    revalidatePath(`/requests/${requestId}`);
    revalidatePath("/payments");
    revalidatePath("/dashboard");

    // Send recurring setup email to requester. FD no longer receives a completion
    // notification here (email or in-app) - he already approves every payment in the
    // chain, so a follow-up was redundant; confirmed directly with the FD.
    try {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
      const requestUrl = `${appUrl}/requests/${requestId}`;
      const amountStr = `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

      await sendEmail(
        request.requester.email,
        `Recurring payment set up - ${request.description}`,
        recurringPaymentSetupToRequester(
          request.description,
          amountStr,
          totalCycles,
          request.billingCycle ?? "recurring",
          request.requestNumber ?? requestId,
          requestUrl
        )
      );
      await createNotification(
        request.requester.id,
        "Recurring Payment Set Up",
        `Cycle 1 of ${totalCycles} for ${request.description} has been processed. ${totalCycles - 1} cycle(s) auto-scheduled.`,
        requestId,
        `/requests/${requestId}`
      );
    } catch (emailError) {
      console.error("Email notification failed:", emailError);
    }

    return { ok: true };
  }

  // ── One-time payment ──────────────────────────────────────────────────────────

  const statusUpdate = db.paymentRequest.update({
    where: { id: requestId },
    data: {
      status: "COMPLETED",
      ...(paymentReferenceInput ? { paymentReference: paymentReferenceInput } : {}),
    },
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

  // Email notification to requester - non-blocking. FD no longer receives a completion
  // notification here (email or in-app) - he already approves every payment in the chain,
  // so a follow-up was redundant; confirmed directly with the FD.
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${requestId}`;
    const amountStr = `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

    await sendEmail(
      request.requester.email,
      `${isReimbursement ? 'Expense reimbursement' : 'Payment'} completed for ${request.description}`,
      paymentCompletedToRequester(
        request.description,
        amountStr,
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
      requestId,
      `/requests/${requestId}`
    );
  } catch (emailError) {
    console.error("Email notification failed:", emailError);
  }

  return { ok: true };
}
