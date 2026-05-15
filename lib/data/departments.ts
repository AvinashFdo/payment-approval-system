import { db } from "@/lib/db";

/** Returns all department names across all companies, alphabetically. */
export async function getDepartments(): Promise<string[]> {
  const rows = await db.department.findMany({
    select: { name: true },
    orderBy: { name: "asc" },
  });
  return rows.map((r) => r.name);
}
