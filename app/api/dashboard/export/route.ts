import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/auth";
import { db } from "@/lib/db";
import { getPeriodRange } from "@/lib/data/dashboard";
import type { Company } from "@prisma/client";

const VALID_COMPANIES: Company[] = ["NEXT_EDUCATION_GROUP", "NEXT_CAMPUS"];

function parseCompany(v: string | null): Company | undefined {
  if (v && VALID_COMPANIES.includes(v as Company)) return v as Company;
  return undefined;
}

function escapeCSV(value: unknown): string {
  const str = String(value ?? "");
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function humanStatus(status: string): string {
  const map: Record<string, string> = {
    SUBMITTED:       "Submitted",
    LM_REVIEW:       "Awaiting LM Approval",
    EXEC_REVIEW:     "Awaiting Exec Approval",
    FD_REVIEW:       "Awaiting FD Approval",
    PENDING_PAYMENT: "Pending Payment",
    COMPLETED:       "Completed",
    REJECTED:        "Rejected",
    WITHDRAWN:       "Withdrawn",
  };
  return map[status] ?? status;
}

function humanCompany(company: string | null | undefined): string {
  if (company === "NEXT_EDUCATION_GROUP") return "NEXT Education Group";
  if (company === "NEXT_CAMPUS") return "NEXT Campus";
  return company ?? "—";
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const role = session.user.role;
  const allowed = ["FINANCE_DIRECTOR", "ADMIN", "CHAIRMAN", "CEO", "COO"];
  if (!allowed.includes(role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = req.nextUrl;
  const period     = searchParams.get("period") ?? "this_month";
  const dateFrom   = searchParams.get("dateFrom") ?? "";
  const dateTo     = searchParams.get("dateTo") ?? "";
  const company    = parseCompany(searchParams.get("company"));
  const department = searchParams.get("department") ?? undefined;

  const range = getPeriodRange(period, dateFrom, dateTo);

  const where = {
    ...(company    ? { company }                             : {}),
    ...(department ? { requester: { department } }          : {}),
    createdAt: { gte: range.start, lte: range.end },
  };

  const requests = await db.paymentRequest.findMany({
    where,
    select: {
      id: true,
      requestNumber: true,
      description: true,
      vendor: true,
      amount: true,
      currency: true,
      status: true,
      department: true,
      company: true,
      billingCycle: true,
      neededByDate: true,
      createdAt: true,
      updatedAt: true,
      requester:             { select: { name: true, email: true, company: true } },
      assignedFinanceMember: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const headers = [
    "Request Number",
    "Description",
    "Vendor",
    "Amount",
    "Currency",
    "Status",
    "Department",
    "Company",
    "Billing Cycle",
    "Needed By",
    "Submitted Date",
    "Last Updated",
    "Requester Name",
    "Requester Email",
    "Requester Company",
    "Assigned Finance Member",
  ];

  const rows = requests.map((r) => [
    r.requestNumber || r.id,
    r.description,
    r.vendor,
    Number(r.amount).toFixed(2),
    r.currency,
    humanStatus(r.status),
    r.department,
    humanCompany(r.company),
    r.billingCycle,
    r.neededByDate.toISOString().split("T")[0],
    r.createdAt.toISOString().split("T")[0],
    r.updatedAt.toISOString().split("T")[0],
    r.requester.name,
    r.requester.email,
    humanCompany(r.requester.company),
    r.assignedFinanceMember?.name ?? "",
  ]);

  const csv = [
    headers.map(escapeCSV).join(","),
    ...rows.map((row) => row.map(escapeCSV).join(",")),
  ].join("\r\n");

  const today = new Date().toISOString().split("T")[0];
  const filename = `pms-export-${today}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
