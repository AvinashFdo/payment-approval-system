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
  { name: "DXB Operations",           execApprover: "CEO"      },
  { name: "L3 - Pathway Program",     execApprover: "CEO"      },
  { name: "Professional Services",    execApprover: "CHAIRMAN" },
  { name: "AA & SS",                  execApprover: "COO"      },
  { name: "Professional Services (NC)", execApprover: "CHAIRMAN" },
  { name: "Student Services",         execApprover: "COO"      },
  { name: "Kenya Office",             execApprover: "CHAIRMAN" },
  { name: "NGES Sales",               execApprover: "CEO"      },
  { name: "NEXT Campus Sales",        execApprover: "COO"      },
];

export const DEPARTMENTS = DEPARTMENT_CONFIG.map((d) => d.name) as readonly string[];

export type Department = (typeof DEPARTMENTS)[number];

export function getExecApproverForDepartment(department: string): ExecApproverRole | null {
  return DEPARTMENT_CONFIG.find((d) => d.name === department)?.execApprover ?? null;
}

// --- Selectable departments (for dropdowns only) ---
// "L3 - Pathway Programme" is retired from selection - replaced by the two
// standalone departments "DXB Operations" and "L3 - Pathway Program" above.
// It stays in DEPARTMENT_CONFIG/SPV_EXEC_CONFIG (execApprover intact) as a
// harmless safety net for the one remaining user record still assigned to it.
const RETIRED_DEPARTMENTS = new Set<string>(["L3 - Pathway Programme"]);

export const SELECTABLE_DEPARTMENTS = DEPARTMENTS.filter(
  (d) => !RETIRED_DEPARTMENTS.has(d)
);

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
  "DXB Operations":          "CEO",
  "L3 - Pathway Program":    "CEO",
  "Professional Services":   "CEO",
  "AA & SS":                 "COO",
  "Professional Services (NC)": "COO",
  "Student Services":        "COO",
  "Kenya Office":            "CEO",
  "NGES Sales":              "CEO",
  "NEXT Campus Sales":       "COO",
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
const NO_EXEC_REVIEW_DEPARTMENTS = new Set<string>(["NGES Consultancy", "Professional Services", "Professional Services (NC)", "Kenya Office"]);

export function skipsExecReviewForDepartment(department: string, requestType: string): boolean {
  return requestType !== "SUPPLIER_PAYMENT" && NO_EXEC_REVIEW_DEPARTMENTS.has(department);
}

// --- SPV exec-route choice (SUPPLIER_PAYMENT only) ---
// Separate mechanism from NO_EXEC_REVIEW_DEPARTMENTS above - that one is PAYMENT/REIMBURSEMENT-only
// and is never touched by this. Departments listed here let the SPV creator choose, at submission
// time, whether the voucher routes to the CEO for exec sign-off or skips straight to the Finance
// Director. Departments NOT listed here get no choice - they're always auto-routed to FD.
// All entries below are NEG departments (SPV_EXEC_CONFIG maps each to "CEO"), so this can never
// apply to an NC/COO-routed request; NC is unaffected by construction, not by a runtime guard.
export const SPV_CEO_ELIGIBLE_DEPARTMENTS = new Set<string>([
  "NGES Development",
  "NGES Marketing",
  "DXB Operations",
  "NGES Finance",
  "Dubai Office",
  "NGES Sales",
]);

// --- Faculty Payments (Stage 2+) ---
// Departments whose SPV creators see "Faculty Payments" instead of the standard "DXB Requests
// (Route to CEO)" label as their second exec-route-modal option, and whose resulting
// spvExecRoute is "FACULTY" rather than "CEO". Currently DXB Operations only. Must remain a
// subset of SPV_CEO_ELIGIBLE_DEPARTMENTS - Faculty Payments still needs a real SPV_EXEC_CONFIG
// entry (CEO) for the temporary Stage 2 fallback, until Stage 3 replaces that executive step
// with Head of Academics approval.
export const FACULTY_PAYMENT_DEPARTMENTS = new Set<string>(["DXB Operations"]);

// --- NC Line Manager approval (SPV) ---
// Departments whose SPV creators get a new mandatory Line Manager approval stage
// (SPV_AWAITING_LM_APPROVAL, same status/signature role as Faculty Payments above) inserted
// before Finance Team verification. Deliberately a separate, NC-only set - NOT a reuse of
// FACULTY_PAYMENT_DEPARTMENTS or SPV_CEO_ELIGIBLE_DEPARTMENTS, both of which are NEG-only and
// keyed off the NEG-only spvExecRoute mechanism. This set has no relationship to spvExecRoute
// at all; NC vouchers never set that field (see the entity === "NEG" guard above).
// "NEXT Finance" is intentionally excluded: its Line Manager relationship structurally
// resolves to the Finance Director (who already signs at the end of the SPV chain), so
// inserting a separate LM-approval stage for them would just be the FD approving their own
// department's vouchers twice - redundant, not an oversight.
export const NC_LM_APPROVAL_DEPARTMENTS = new Set<string>([
  "AA & SS",
  "NEXT Campus Marketing",
  "NEXT Campus Development",
  "Professional Services (NC)",
  "Student Services",
  "NEXT Campus Sales",
]);
