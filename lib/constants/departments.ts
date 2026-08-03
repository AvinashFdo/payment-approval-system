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
  { name: "Dubai Office",             execApprover: "CEO"      },
];

export const DEPARTMENTS = DEPARTMENT_CONFIG.map((d) => d.name) as readonly string[];

export type Department = (typeof DEPARTMENTS)[number];

export function getExecApproverForDepartment(department: string): ExecApproverRole | null {
  return DEPARTMENT_CONFIG.find((d) => d.name === department)?.execApprover ?? null;
}

// --- Supplier Payment Voucher (SPV) mappings ---
// SPV uses a SEPARATE exec mapping from the standard approval chain.
// Note: NGES Consultancy routes to CEO here (NOT Managing Director); MD is never used for SPV.

type SpvExecRole = "CEO" | "COO";
type Entity = "NEG" | "NC";

const SPV_EXEC_CONFIG: Record<string, SpvExecRole> = {
  "NGES Consultancy":        "CEO",
  "NGES Development":        "CEO",
  "NGES Marketing":          "CEO",
  "L3 - Pathway Programme":  "CEO",
  "Partnerships":            "CEO",
  "NGES Finance":            "CEO",
  "NEXT Finance":            "COO",
  "NEXT Campus Development": "COO",
  "NEXT Campus Marketing":   "COO",
  "Dubai Office":            "CEO",
};

export function getSpvExecApprover(department: string): SpvExecRole | null {
  return SPV_EXEC_CONFIG[department] ?? null;
}

export function getEntityForDepartment(department: string): Entity | null {
  const exec = SPV_EXEC_CONFIG[department];
  if (!exec) return null;
  return exec === "CEO" ? "NEG" : "NC";
}

// --- Executive Review skip (Payment Requests / Reimbursements only) ---
// Departments listed here skip Executive Review entirely for PAYMENT/REIMBURSEMENT
// requests, going straight from Line Manager to Finance Director. This is a routing
// rule only - it does NOT change what getExecApproverForDepartment returns (still
// used for display/historical purposes), and it never applies to SUPPLIER_PAYMENT,
// which always uses the separate SPV exec mapping above.
const NO_EXEC_REVIEW_DEPARTMENTS = new Set<string>(["NGES Consultancy"]);

export function skipsExecReviewForDepartment(department: string, requestType: string): boolean {
  return requestType !== "SUPPLIER_PAYMENT" && NO_EXEC_REVIEW_DEPARTMENTS.has(department);
}
