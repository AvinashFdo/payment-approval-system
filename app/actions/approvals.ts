"use server";

import { db } from "@/lib/db";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { revalidatePath } from "next/cache";
import { ApprovalDecision, ApprovalStage, RequestStatus, Prisma } from "@prisma/client";
import { getExecApproverForDepartment, skipsExecReviewForDepartment } from "@/lib/constants/departments";
import { getExchangeRate, EXCHANGE_RATE_UNAVAILABLE_MESSAGE } from "@/lib/exchange-rate";
import { sendEmail } from "@/lib/email";
import {
  lmRejectedToRequester,
  fdApprovedToFinanceTeam,
  fdRejectedToRequester,
  execApprovalRequired,
  execApprovedToFD,
  execRejectedToRequester,
  changesRequestedToRequester,
  lmApprovedSkipExecToFD,
} from "@/lib/email-templates";
import { createNotification, createNotificationForMany } from "@/lib/notifications";
import { generateApprovalPdf } from "@/lib/generate-approval-pdf";

const EXEC_ROLES = ["CEO", "COO", "CHAIRMAN"] as const;

export type ApprovalResult = { ok: true } | { ok: false; error: string };

export async function submitApproval(
  requestId: string,
  decision: ApprovalDecision,
  stage: ApprovalStage,
  comment: string,
  assignedFinanceMemberId?: string,
  assignedExecId?: string,
  creditCardId?: string,
  reimbursementMethod?: string,
): Promise<ApprovalResult> {
  const session = await getServerSession(authOptions);
  if (!session?.user) return { ok: false, error: "Not authenticated" };

  const { user } = session;

  const request = await db.paymentRequest.findUnique({
    where: { id: requestId },
    include: { requester: true },
  });
  if (!request) return { ok: false, error: "Request not found." };

  // Role guards
  if (stage === ApprovalStage.LINE_MANAGER && user.role !== "LINE_MANAGER")
    return { ok: false, error: "Not authorised for this stage." };
  if (stage === ApprovalStage.EXEC && !EXEC_ROLES.includes(user.role as typeof EXEC_ROLES[number]))
    return { ok: false, error: "Not authorised for this stage." };
  if (stage === ApprovalStage.FINANCE_DIRECTOR && user.role !== "FINANCE_DIRECTOR")
    return { ok: false, error: "Not authorised for this stage." };

  // Comment is required when requesting changes
  if (decision === ApprovalDecision.CHANGES_REQUESTED && !comment.trim()) {
    return { ok: false, error: "Please provide a reason when requesting changes." };
  }

  // Departments whose PAYMENT/REIMBURSEMENT chain skips Executive Review entirely -
  // LM approval goes straight to FD_REVIEW, no exec is assigned or required
  const skipsExec = skipsExecReviewForDepartment(request.department ?? "", request.requestType);

  // LM must provide an exec when approving - unless this department skips Executive Review
  if (stage === ApprovalStage.LINE_MANAGER && decision === ApprovalDecision.APPROVED && !assignedExecId && !skipsExec) {
    return { ok: false, error: "Executive approver could not be determined. Please contact Admin." };
  }

  // Verify exec role matches department mapping (tamper protection)
  if (stage === ApprovalStage.LINE_MANAGER && decision === ApprovalDecision.APPROVED && assignedExecId && !skipsExec) {
    const expectedRole = getExecApproverForDepartment(request.department ?? "");
    if (expectedRole) {
      const execUser = await db.user.findUnique({ where: { id: assignedExecId }, select: { role: true } });
      if (!execUser || execUser.role !== expectedRole) {
        return { ok: false, error: "Executive approver role does not match the required role for this department." };
      }
    }
  }

  // FD must assign a finance team member when approving
  if (stage === ApprovalStage.FINANCE_DIRECTOR && decision === ApprovalDecision.APPROVED && !assignedFinanceMemberId) {
    return { ok: false, error: "Please assign a Finance Team member." };
  }

  // FD must select a payment card when approving (not required for reimbursements unless CREDIT_CARD method chosen)
  if (stage === ApprovalStage.FINANCE_DIRECTOR && decision === ApprovalDecision.APPROVED && !creditCardId && request.requestType !== 'REIMBURSEMENT') {
    return { ok: false, error: "Please select a payment card." };
  }
  if (stage === ApprovalStage.FINANCE_DIRECTOR && decision === ApprovalDecision.APPROVED && request.requestType === 'REIMBURSEMENT' && reimbursementMethod === 'CREDIT_CARD' && !creditCardId) {
    return { ok: false, error: "Please select a credit card for this reimbursement." };
  }

  // An FD approval that charges a card in a different currency from the request needs a live
  // exchange rate. Looked up BEFORE any write, so an unavailable rate blocks the whole approval
  // (no approval row, no status change, no ledger entry) rather than recording a made-up rate.
  // Also fires for CREDIT_CARD reimbursements (card is charged on behalf of employee).
  const chargesCard =
    stage === ApprovalStage.FINANCE_DIRECTOR &&
    decision === ApprovalDecision.APPROVED &&
    !!creditCardId &&
    (request.requestType !== 'REIMBURSEMENT' || reimbursementMethod === 'CREDIT_CARD');
  let cardCurrency = "USD";
  let crossCurrencyRate: number | null = null; // stays null when no conversion is needed
  if (chargesCard) {
    const card = await db.creditCard.findUnique({
      where: { id: creditCardId },
      select: { currency: true },
    });
    cardCurrency = card?.currency ?? "USD";
    if (request.currency !== cardCurrency) {
      crossCurrencyRate = await getExchangeRate(request.currency, cardCurrency);
      if (crossCurrencyRate === null) return { ok: false, error: EXCHANGE_RATE_UNAVAILABLE_MESSAGE };
    }
  }

  await db.approval.create({
    data: {
      requestId,
      approverId: user.id,
      stage,
      decision,
      comment: comment.trim() || null,
    },
  });

  // State machine
  let newStatus: RequestStatus;
  if (decision === ApprovalDecision.REJECTED) {
    newStatus = RequestStatus.REJECTED;
  } else if (decision === ApprovalDecision.CHANGES_REQUESTED) {
    newStatus = RequestStatus.CHANGES_REQUESTED;
  } else if (stage === ApprovalStage.LINE_MANAGER) {
    newStatus = skipsExec ? RequestStatus.FD_REVIEW : RequestStatus.EXEC_REVIEW;
  } else if (stage === ApprovalStage.EXEC) {
    newStatus = RequestStatus.FD_REVIEW;
  } else {
    newStatus = RequestStatus.PENDING_PAYMENT;
  }

  await db.paymentRequest.update({
    where: { id: requestId },
    data: {
      status: newStatus,
      ...(assignedFinanceMemberId ? { assignedFinanceMemberId } : {}),
      ...(assignedExecId && stage === ApprovalStage.LINE_MANAGER && !skipsExec ? { assignedExecId } : {}),
      ...(decision === ApprovalDecision.CHANGES_REQUESTED ? { changesRequestedByStage: stage } : {}),
      ...(creditCardId && stage === ApprovalStage.FINANCE_DIRECTOR && decision === ApprovalDecision.APPROVED
        ? { creditCardId }
        : {}),
      ...(reimbursementMethod && stage === ApprovalStage.FINANCE_DIRECTOR && decision === ApprovalDecision.APPROVED && request.requestType === 'REIMBURSEMENT'
        ? { reimbursementMethod }
        : {}),
    },
  });

  await db.auditLog.create({
    data: {
      requestId,
      actorId: user.id,
      action: `APPROVAL_${decision}`,
      metadata: { stage, decision, newStatus, comment: comment.trim() || null },
    },
  });

  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/approvals");
  revalidatePath("/requests");

  // Create PAYMENT balance entry when FD approves - non-blocking for database errors. The card
  // currency and any needed exchange rate were already resolved above, before the first write.
  if (chargesCard && creditCardId) {
    try {
      const requestCurrency = request.currency;
      const requestAmount = Number(request.amount);

      let entryAmount: number;
      let originalAmount: number | null = null;
      let originalCurrency: string | null = null;
      let exchangeRate: number | null = null;

      if (crossCurrencyRate === null) {
        entryAmount = requestAmount;
      } else {
        entryAmount = requestAmount * crossCurrencyRate;
        originalAmount = requestAmount;
        originalCurrency = requestCurrency;
        exchangeRate = crossCurrencyRate;
      }

      const now = new Date();
      await db.cardBalanceEntry.create({
        data: {
          cardId: creditCardId,
          type: "PAYMENT",
          amount: new Prisma.Decimal(entryAmount),
          ...(originalAmount !== null && {
            originalAmount: new Prisma.Decimal(originalAmount),
            originalCurrency,
            exchangeRate: new Prisma.Decimal(exchangeRate!),
          }),
          month: now.getMonth() + 1,
          year: now.getFullYear(),
          note: requestId, // stored so statement page can enrich with request details
          createdBy: user.id,
        },
      });

      revalidatePath(`/finance/cards/${creditCardId}`);
      revalidatePath("/finance/cards");
    } catch (balanceErr) {
      console.error("Failed to create card balance entry on FD approval:", balanceErr);
      // Non-fatal - approval is already recorded
    }
  }

  // Email + notifications - non-blocking
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const requestUrl = `${appUrl}/requests/${requestId}`;
    const amountStr = `${request.currency} ${Number(request.amount).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    const approverName = user.name ?? user.email ?? "Unknown";
    const isReimbursement = request.requestType === 'REIMBURSEMENT';

    if (stage === ApprovalStage.LINE_MANAGER) {
      if (decision === ApprovalDecision.APPROVED && assignedExecId) {
        const exec = await db.user.findUnique({
          where: { id: assignedExecId },
          select: { id: true, email: true },
        });
        if (exec?.email) {
          await sendEmail(
            exec.email,
            `${isReimbursement ? 'Expense reimbursement' : 'Payment request'} requires your executive approval`,
            execApprovalRequired(
              request.requester.name,
              request.description,
              amountStr,
              request.requestNumber,
              requestUrl,
              isReimbursement
            )
          );
        }
        await createNotification(
          assignedExecId,
          "Executive Approval Required",
          `${request.requester.name}'s request for ${request.description} needs your sign-off`,
          requestId,
          `/approvals/${requestId}`
        );
      } else if (decision === ApprovalDecision.APPROVED && skipsExec) {
        // This department skips Executive Review - forward straight to Finance Director
        const fds = await db.user.findMany({
          where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
          select: { id: true, email: true },
        });
        if (fds.length > 0) {
          await sendEmail(
            fds.map((u) => u.email),
            `${isReimbursement ? 'Expense reimbursement' : 'Payment request'} approved by Line Manager - needs your review`,
            lmApprovedSkipExecToFD(
              request.requester.name,
              approverName,
              request.description,
              amountStr,
              request.requestNumber,
              requestUrl,
              isReimbursement
            )
          );
        }
        await createNotificationForMany(
          fds.map((u) => u.id),
          "Line Manager Approved - Your Review Required",
          `${request.requester.name}'s request for ${request.description} was approved by ${approverName}`,
          requestId,
          `/approvals/${requestId}`
        );
      } else if (decision === ApprovalDecision.REJECTED) {
        await sendEmail(
          request.requester.email,
          `Your ${isReimbursement ? 'expense reimbursement' : 'payment request'} was rejected`,
          lmRejectedToRequester(
            request.description,
            approverName,
            comment.trim() || null,
            request.requestNumber,
            requestUrl,
            isReimbursement
          )
        );
        await createNotification(
          request.requester.id,
          "Request Rejected",
          `Your request for ${request.description} was rejected by ${approverName}`,
          requestId,
          `/requests/${requestId}`
        );
      }
    } else if (stage === ApprovalStage.EXEC) {
      if (decision === ApprovalDecision.APPROVED) {
        const fds = await db.user.findMany({
          where: { role: "FINANCE_DIRECTOR", status: "ACTIVE" },
          select: { id: true, email: true },
        });
        if (fds.length > 0) {
          await sendEmail(
            fds.map((u) => u.email),
            `${isReimbursement ? 'Expense reimbursement' : 'Payment request'} approved by Executive - needs your review`,
            execApprovedToFD(
              request.requester.name,
              approverName,
              request.description,
              amountStr,
              request.requestNumber,
              requestUrl,
              isReimbursement
            )
          );
        }
        await createNotificationForMany(
          fds.map((u) => u.id),
          "Executive Approved - Your Review Required",
          `${request.requester.name}'s request for ${request.description} was approved by ${approverName}`,
          requestId,
          `/approvals/${requestId}`
        );
      } else if (decision === ApprovalDecision.REJECTED) {
        await sendEmail(
          request.requester.email,
          `Your ${isReimbursement ? 'expense reimbursement' : 'payment request'} was rejected`,
          execRejectedToRequester(
            request.description,
            approverName,
            comment.trim() || null,
            request.requestNumber,
            requestUrl,
            isReimbursement
          )
        );
        await createNotification(
          request.requester.id,
          "Request Rejected by Executive",
          `Your request for ${request.description} was rejected by ${approverName}`,
          requestId,
          `/requests/${requestId}`
        );
        if (request.requester.lineManagerId) {
          await createNotification(
            request.requester.lineManagerId,
            "Request Rejected by Executive",
            `${request.requester.name}'s request for ${request.description} was rejected`,
            requestId,
            `/requests/${requestId}`
          );
        }
      }
    } else if (stage === ApprovalStage.FINANCE_DIRECTOR) {
      if (decision === ApprovalDecision.APPROVED && assignedFinanceMemberId) {
        const assignee = await db.user.findUnique({
          where: { id: assignedFinanceMemberId },
          select: { email: true, name: true },
        });
        if (assignee?.email) {
          let pdfAttachment: import("@/lib/email").EmailAttachment | undefined;
          try {
            const pdfBuffer = await generateApprovalPdf(requestId);
            pdfAttachment = {
              filename: `${request.requestNumber ?? requestId}-assignment.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf",
            };
          } catch (pdfErr) {
            console.error("[PDF Generation Error]", pdfErr);
          }
          try {
            await sendEmail(
              assignee.email,
              `${isReimbursement ? 'Expense reimbursement' : 'Payment request'} assigned to you for processing`,
              fdApprovedToFinanceTeam(
                request.requester.name,
                request.description,
                amountStr,
                assignee.name ?? assignee.email,
                request.requestNumber,
                requestUrl,
                isReimbursement
              ),
              pdfAttachment ? [pdfAttachment] : undefined
            );
          } catch (emailSendErr) {
            console.error("[Email Send Error]", emailSendErr);
          }
        }
        await createNotification(
          assignedFinanceMemberId,
          isReimbursement ? "Reimbursement Request Assigned" : "Credit Card Payment Request Assigned",
          `You have been assigned to process ${isReimbursement ? 'reimbursement' : 'payment'} for ${request.description} - ${amountStr}`,
          requestId,
          `/payments/${requestId}`
        );
      } else if (decision === ApprovalDecision.REJECTED) {
        const emailRecipients: string[] = [request.requester.email];
        const notifRecipients: string[] = [request.requester.id];
        if (request.requester.lineManagerId) {
          const lm = await db.user.findUnique({
            where: { id: request.requester.lineManagerId },
            select: { id: true, email: true },
          });
          if (lm?.email) emailRecipients.push(lm.email);
          if (lm?.id) notifRecipients.push(lm.id);
        }
        await sendEmail(
          emailRecipients,
          `Your ${isReimbursement ? 'expense reimbursement' : 'payment request'} was rejected by Finance Director`,
          fdRejectedToRequester(
            request.description,
            approverName,
            comment.trim() || null,
            request.requestNumber,
            requestUrl,
            isReimbursement
          )
        );
        for (const uid of notifRecipients) {
          await createNotification(
            uid,
            "Request Rejected by Finance Director",
            `${uid === request.requester.id ? "Your" : `${request.requester.name}'s`} request for ${request.description} was rejected by ${approverName}`,
            requestId,
            `/requests/${requestId}`
          );
        }
      }
    }
    // Changes requested - notify the requester regardless of stage
    if (decision === ApprovalDecision.CHANGES_REQUESTED) {
      await sendEmail(
        request.requester.email,
        `Changes requested on your ${isReimbursement ? 'expense reimbursement' : 'payment request'}`,
        changesRequestedToRequester(
          request.description,
          approverName,
          user.role,
          comment.trim(),
          request.requestNumber,
          requestUrl,
          isReimbursement
        )
      );
      await createNotification(
        request.requester.id,
        "Changes Requested",
        `${approverName} has requested changes on your request for ${request.description}. Please review and resubmit.`,
        requestId,
        `/requests/${requestId}`
      );
    }
  } catch (emailError) {
    console.error("Email notification failed:", emailError);
  }

  return { ok: true };
}
