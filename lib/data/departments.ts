import { SELECTABLE_DEPARTMENTS } from "@/lib/constants/departments";

/** Returns selectable department names (retired departments excluded). The company parameter is accepted for API compatibility but ignored - departments are defined in lib/constants/departments.ts. */
export async function getDepartments(): Promise<string[]> {
  return [...SELECTABLE_DEPARTMENTS];
}
