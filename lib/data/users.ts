import { db } from "@/lib/db";
import type { Company } from "@prisma/client";

export async function getLineManagers(company: Company) {
  // LINE_MANAGERs are company-scoped; FINANCE_DIRECTORs are global (cover both companies)
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { role: "LINE_MANAGER", company },
        { role: "FINANCE_DIRECTOR" },
      ],
    },
    select: { id: true, name: true, email: true, department: true, role: true },
    orderBy: { name: "asc" },
  });
}

export async function getSeniorUsers(company?: Company) {
  // LINE_MANAGERs are company-scoped; FINANCE_DIRECTORs are global (cover both companies)
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      OR: company
        ? [{ role: "LINE_MANAGER", company }, { role: "FINANCE_DIRECTOR" }]
        : [{ role: "LINE_MANAGER" }, { role: "FINANCE_DIRECTOR" }],
    },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { name: "asc" },
  });
}

export async function getExecUsers(company: Company) {
  // CHAIRMAN is global; CEO for NEG, COO for NEXT_CAMPUS
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { role: "CHAIRMAN" },
        {
          role: company === "NEXT_EDUCATION_GROUP" ? "CEO" : "COO",
          company,
        },
      ],
    },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { name: "asc" },
  });
}

export async function getFinanceTeamMembers(company?: Company) {
  return db.user.findMany({
    where: {
      role: "FINANCE_TEAM",
      status: "ACTIVE",
      ...(company ? { company } : {}),
    },
    select: { id: true, name: true, email: true },
    orderBy: { name: "asc" },
  });
}
