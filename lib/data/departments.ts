import { DEPARTMENTS } from "@/lib/constants/departments";

/** Returns department names. The company parameter is accepted for API compatibility but ignored — departments are defined in lib/constants/departments.ts. */
export async function getDepartments(_company?: unknown): Promise<string[]> {
  return [...DEPARTMENTS];
}
