import { db } from "@/lib/db";
import type { Company } from "@prisma/client";

/** Returns department names, optionally filtered by company, alphabetically. */
export async function getDepartments(company?: Company): Promise<string[]> {
  const rows = await db.department.findMany({
    where: company ? { company } : {},
    select: { name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => r.name);
}
