import { db } from "@/lib/db";
import type { Company } from "@prisma/client";

export async function getLineManagers() {
  // All active LINE_MANAGERs and FINANCE_DIRECTORs regardless of company
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [{ role: "LINE_MANAGER" }, { role: "FINANCE_DIRECTOR" }],
    },
    select: { id: true, name: true, email: true, department: true, role: true },
    orderBy: { name: "asc" },
  });
}

export async function getSeniorUsers() {
  // All active LINE_MANAGERs and FINANCE_DIRECTORs regardless of company
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [{ role: "LINE_MANAGER" }, { role: "FINANCE_DIRECTOR" }],
    },
    select: { id: true, name: true, email: true, role: true },
    orderBy: { name: "asc" },
  });
}

export async function getExecUsers(company: Company | null) {
  // null or NGES → show all exec roles (CEO + COO + CHAIRMAN)
  if (!company || company === "NGES") {
    return db.user.findMany({
      where: {
        status: "ACTIVE",
        role: { in: ["CHAIRMAN", "CEO", "COO"] },
      },
      select: { id: true, name: true, email: true, role: true },
      orderBy: { name: "asc" },
    });
  }
  // NEXT_EDUCATION_GROUP → CEO + CHAIRMAN; NEXT_CAMPUS → COO + CHAIRMAN
  return db.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { role: "CHAIRMAN" },
        { role: company === "NEXT_EDUCATION_GROUP" ? "CEO" : "COO" },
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
