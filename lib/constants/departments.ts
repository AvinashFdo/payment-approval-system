export type ExecApproverRole = "CEO" | "COO" | "CHAIRMAN";

interface DepartmentConfig {
  name: string;
  execApprover: ExecApproverRole;
}

const DEPARTMENT_CONFIG: DepartmentConfig[] = [
  { name: "NGES Consultancy",         execApprover: "CHAIRMAN" },
  { name: "NGES Development",         execApprover: "CEO"      },
  { name: "NGES Marketing",           execApprover: "CEO"      },
  { name: "L3 - Pathway Programme",   execApprover: "CEO"      },
  { name: "Partnerships",             execApprover: "CEO"      },
  { name: "NGES Finance",             execApprover: "CEO"      },
  { name: "NEXT Finance",             execApprover: "COO"      },
  { name: "NEXT Campus Development",  execApprover: "COO"      },
  { name: "NEXT Campus Marketing",    execApprover: "COO"      },
];

export const DEPARTMENTS = DEPARTMENT_CONFIG.map((d) => d.name) as readonly string[];

export type Department = (typeof DEPARTMENTS)[number];

export function getExecApproverForDepartment(department: string): ExecApproverRole | null {
  return DEPARTMENT_CONFIG.find((d) => d.name === department)?.execApprover ?? null;
}
