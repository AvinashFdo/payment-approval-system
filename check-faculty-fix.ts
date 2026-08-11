import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

const VOUCHER_NUMBERS = [
  "NEG-SPV-2608-0008",
  "NEG-SPV-2608-0009",
  "NEG-SPV-2608-0010",
  "NEG-SPV-2608-0011",
];

async function main() {
  for (const voucherNumber of VOUCHER_NUMBERS) {
    const request = await db.paymentRequest.findFirst({
      where: { requestNumber: voucherNumber },
      select: {
        id: true,
        requestNumber: true,
        requestType: true,
        status: true,
        spvExecRoute: true,
        department: true,
        requester: { select: { name: true, email: true, role: true } },
        voucherSignatures: { select: { role: true }, orderBy: { signedAt: "asc" } },
      },
    });

    console.log("========================================");
    console.log(voucherNumber);
    console.log("========================================");

    if (!request) {
      console.log("NOT FOUND");
      console.log();
      continue;
    }

    console.log("id:              ", request.id);
    console.log("requestType:     ", request.requestType);
    console.log("status:          ", request.status);
    console.log("spvExecRoute:    ", request.spvExecRoute);
    console.log("department:      ", request.department);
    console.log("requester:       ", request.requester.name, `(${request.requester.email}, ${request.requester.role})`);
    console.log("voucherSignatures:", request.voucherSignatures.length === 0
      ? "none"
      : request.voucherSignatures.map((s) => s.role).join(", "));
    console.log();
  }
}

main().finally(() => db.$disconnect());
