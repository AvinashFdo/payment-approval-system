export const DEPARTMENTS = [
  "NGES Consultancy",
  "NGES Development",
  "NGES Marketing",
  "L3 - Pathway Programme",
  "Partnerships",
  "Finance",
  "NEXT Campus Development",
  "NEXT Campus Marketing",
] as const;

export type Department = typeof DEPARTMENTS[number];
