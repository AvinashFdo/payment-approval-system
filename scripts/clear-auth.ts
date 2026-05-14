import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const [auditLogs, attachments, receipts, approvals] = await Promise.all([
    db.auditLog.deleteMany(),
    db.attachment.deleteMany(),
    db.receipt.deleteMany(),
    db.approval.deleteMany(),
  ]);

  const requests = await db.paymentRequest.deleteMany();

  const [accounts, sessions, verificationTokens] = await Promise.all([
    db.account.deleteMany(),
    db.session.deleteMany(),
    db.verificationToken.deleteMany(),
  ]);

  const users = await db.user.deleteMany();

  console.log(`Deleted ${auditLogs.count} audit log(s)`);
  console.log(`Deleted ${attachments.count} attachment(s)`);
  console.log(`Deleted ${receipts.count} receipt(s)`);
  console.log(`Deleted ${approvals.count} approval(s)`);
  console.log(`Deleted ${requests.count} payment request(s)`);
  console.log(`Deleted ${accounts.count} account(s)`);
  console.log(`Deleted ${sessions.count} session(s)`);
  console.log(`Deleted ${verificationTokens.count} verification token(s)`);
  console.log(`Deleted ${users.count} user(s)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
