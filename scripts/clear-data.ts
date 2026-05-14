import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const [
    auditLogs,
    receipts,
    attachments,
    approvals,
    notifications,
    paymentRequests,
    departments,
    accounts,
    sessions,
    users,
  ] = await db.$transaction([
    db.auditLog.deleteMany(),
    db.receipt.deleteMany(),
    db.attachment.deleteMany(),
    db.approval.deleteMany(),
    db.notification.deleteMany(),
    db.paymentRequest.deleteMany(),
    db.department.deleteMany(),
    db.account.deleteMany(),
    db.session.deleteMany(),
    db.user.deleteMany(),
  ]);

  console.log("✓ Deleted rows:");
  console.log(`  AuditLog:       ${auditLogs.count}`);
  console.log(`  Receipt:        ${receipts.count}`);
  console.log(`  Attachment:     ${attachments.count}`);
  console.log(`  Approval:       ${approvals.count}`);
  console.log(`  Notification:   ${notifications.count}`);
  console.log(`  PaymentRequest: ${paymentRequests.count}`);
  console.log(`  Department:     ${departments.count}`);
  console.log(`  Account:        ${accounts.count}`);
  console.log(`  Session:        ${sessions.count}`);
  console.log(`  User:           ${users.count}`);

  // Verify zero rows
  const counts = await db.$transaction([
    db.auditLog.count(),
    db.receipt.count(),
    db.attachment.count(),
    db.approval.count(),
    db.notification.count(),
    db.paymentRequest.count(),
    db.department.count(),
    db.account.count(),
    db.session.count(),
    db.user.count(),
  ]);

  const tables = ["AuditLog", "Receipt", "Attachment", "Approval", "Notification", "PaymentRequest", "Department", "Account", "Session", "User"];
  console.log("\n✓ Row counts after deletion:");
  const allZero = counts.every((c) => c === 0);
  counts.forEach((c, i) => {
    console.log(`  ${tables[i].padEnd(15)}: ${c}`);
  });
  console.log(allZero ? "\n✅ All tables are empty." : "\n❌ Some tables still have rows!");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
