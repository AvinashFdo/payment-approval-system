import { db } from "@/lib/db";
import type { Company } from "@prisma/client";

export async function getDepartmentsByCompany(company: Company): Promise<string[]> {
  const rows = await db.department.findMany({
    where: { company },
    select: { name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => r.name);
}
