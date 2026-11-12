/**
 * Demo user seed — LOCAL DEMO ONLY.
 *
 * Upserts a set of clearly-fake demo accounts (all @demo.local, status ACTIVE)
 * used by the localhost-only one-click demo login. The data itself is harmless,
 * but these accounts are only usable via the dev-login flow, which is gated on
 * NODE_ENV=development && ENABLE_DEV_LOGIN=true.
 *
 * Run:  npm run seed:demo    (idempotent — safe to re-run)
 *
 * PRODUCTION GUARD: this script (via "dotenv/config") loads DATABASE_URL from whatever .env
 * currently contains, and .env is sometimes temporarily swapped to the production RDS
 * connection string for one-off production SQL tasks (see CLAUDE.md §12). One such swap was
 * left in place by mistake earlier in this project's life and this script ran against it,
 * creating 20 demo accounts directly in production (since cleaned up). The check below is a
 * one-time safety measure so that mistake can't happen again — it refuses to run at all if
 * DATABASE_URL points at the known production RDS host.
 */
import "dotenv/config";
import { PrismaClient, Role, Company } from "@prisma/client";

// Known production RDS hostname (CLAUDE.md §3, "RDS Endpoint"). Deliberately a simple, exact
// substring check against this one known hostname - not a general "is this production?"
// heuristic - so it can't be fooled by unrelated changes but also can't accidentally block
// legitimate dev/Neon usage.
const PRODUCTION_RDS_HOSTNAME = "pms-database.clkmwm8q645a.ap-southeast-1.rds.amazonaws.com";

if (process.env.DATABASE_URL?.includes(PRODUCTION_RDS_HOSTNAME)) {
  console.error(
    `\nRefusing to run: DATABASE_URL points at the production RDS host (${PRODUCTION_RDS_HOSTNAME}).\n` +
    "prisma/seed-demo.ts must only ever run against the local dev database.\n" +
    "Check .env / .env.local and make sure DATABASE_URL points at the Neon dev database before retrying.\n"
  );
  process.exit(1);
}

const db = new PrismaClient();

interface DemoUser {
  email: string;
  name: string;
  role: Role;
  company: Company | null;
  department: string | null;
  lineManagerEmail?: string;
}

const DEMO_USERS: DemoUser[] = [
  // NEG — NEXT Education Group
  { email: "demo.lm.neg@demo.local",       name: "Demo Line Manager (NEG)", role: "LINE_MANAGER",    company: "NEXT_EDUCATION_GROUP", department: "NGES Development" },
  { email: "demo.employee.neg@demo.local", name: "Demo Employee (NEG)",     role: "EMPLOYEE",        company: "NEXT_EDUCATION_GROUP", department: "NGES Development", lineManagerEmail: "demo.lm.neg@demo.local" },
  { email: "demo.ceo@demo.local",          name: "Demo CEO",                role: "CEO",             company: "NEXT_EDUCATION_GROUP", department: "NGES Development" },
  { email: "demo.finance1.neg@demo.local", name: "Demo Finance Team 1 (NEG)", role: "FINANCE_TEAM",  company: "NEXT_EDUCATION_GROUP", department: "NGES Finance" },
  { email: "demo.finance2.neg@demo.local", name: "Demo Finance Team 2 (NEG)", role: "FINANCE_TEAM",  company: "NEXT_EDUCATION_GROUP", department: "NGES Finance" },

  // NC — NEXT Campus
  { email: "demo.lm.nc@demo.local",        name: "Demo Line Manager (NC)",  role: "LINE_MANAGER",    company: "NEXT_CAMPUS", department: "NEXT Campus Development" },
  { email: "demo.employee.nc@demo.local",  name: "Demo Employee (NC)",      role: "EMPLOYEE",        company: "NEXT_CAMPUS", department: "NEXT Campus Development", lineManagerEmail: "demo.lm.nc@demo.local" },
  { email: "demo.coo@demo.local",          name: "Demo COO",                role: "COO",             company: "NEXT_CAMPUS", department: "NEXT Campus Development" },
  { email: "demo.finance1.nc@demo.local",  name: "Demo Finance Team 1 (NC)", role: "FINANCE_TEAM",   company: "NEXT_CAMPUS", department: "NEXT Finance" },
  { email: "demo.finance2.nc@demo.local",  name: "Demo Finance Team 2 (NC)", role: "FINANCE_TEAM",   company: "NEXT_CAMPUS", department: "NEXT Finance" },

  // Global
  { email: "demo.fd@demo.local",           name: "Demo Finance Director",   role: "FINANCE_DIRECTOR", company: null, department: null },
  { email: "demo.md@demo.local",           name: "Demo Managing Director",  role: "CHAIRMAN",         company: null, department: null },

  // DXB Operations (NEG) — Faculty Payments testing. No existing demo/real user in this
  // department fits either role (checked: the only DXB Operations user found is an EMPLOYEE
  // with skipsLineManagerReview=true and a line manager in a different department), so these
  // are new accounts rather than reuses of anything already seeded above.
  { email: "demo.lm.dxb@demo.local",       name: "Demo Line Manager (DXB)", role: "LINE_MANAGER",     company: "NEXT_EDUCATION_GROUP", department: "DXB Operations" },
  { email: "demo.hoa.dxb@demo.local",      name: "Demo Head of Academics (DXB)", role: "HEAD_OF_ACADEMICS", company: "NEXT_EDUCATION_GROUP", department: "DXB Operations" },
  // Stage 2 addition: a DXB Operations team member reporting to demo.lm.dxb, needed to test the
  // Faculty Payments Line Manager approval stage (submitting as demo.lm.dxb itself always skips
  // straight past that stage, so a separate reporting employee is required to exercise it).
  { email: "demo.employee.dxb@demo.local", name: "Demo Employee (DXB)",     role: "EMPLOYEE",         company: "NEXT_EDUCATION_GROUP", department: "DXB Operations", lineManagerEmail: "demo.lm.dxb@demo.local" },

  // NC Line Manager approval (SPV) — needed departments had no users at all yet (checked:
  // AA & SS, NEXT Campus Marketing, Professional Services (NC)). NEXT Campus Development
  // already has demo.lm.nc/demo.employee.nc from above, reused as-is, not duplicated here.
  { email: "demo.lm.aass@demo.local",       name: "Demo Line Manager (AA & SS)", role: "LINE_MANAGER", company: "NEXT_CAMPUS", department: "AA & SS" },
  { email: "demo.employee.aass@demo.local", name: "Demo Employee (AA & SS)",     role: "EMPLOYEE",     company: "NEXT_CAMPUS", department: "AA & SS", lineManagerEmail: "demo.lm.aass@demo.local" },
  { email: "demo.lm.ncmkt@demo.local",       name: "Demo Line Manager (NC Marketing)", role: "LINE_MANAGER", company: "NEXT_CAMPUS", department: "NEXT Campus Marketing" },
  { email: "demo.employee.ncmkt@demo.local", name: "Demo Employee (NC Marketing)",     role: "EMPLOYEE",     company: "NEXT_CAMPUS", department: "NEXT Campus Marketing", lineManagerEmail: "demo.lm.ncmkt@demo.local" },
  // Professional Services (NC): per the real production setup, HR is the Line Manager for
  // this department. No employees exist in it yet (real or demo), so only the LM/HR account
  // is seeded here - enough to test routing structurally until a reporting employee exists.
  { email: "demo.hr.psnc@demo.local",       name: "Demo HR (Professional Services NC)", role: "LINE_MANAGER", company: "NEXT_CAMPUS", department: "Professional Services (NC)" },
  // Student Services: new NC department (NC_LM_APPROVAL_DEPARTMENTS) - same pattern as
  // AA & SS/NC Marketing above, seeded so the NC Line Manager SPV stage is testable here too.
  { email: "demo.lm.studentservices@demo.local",       name: "Demo Line Manager (Student Services)", role: "LINE_MANAGER", company: "NEXT_CAMPUS", department: "Student Services" },
  { email: "demo.employee.studentservices@demo.local", name: "Demo Employee (Student Services)",     role: "EMPLOYEE",     company: "NEXT_CAMPUS", department: "Student Services", lineManagerEmail: "demo.lm.studentservices@demo.local" },
  // Kenya Office: new NEG department, replicates NGES Consultancy's exact routing (skips
  // Exec Review for Payment/Reimbursement, SPV always skips straight to FD) - seeded so
  // both mechanisms are testable here too, same pattern as the other recently-added departments.
  { email: "demo.lm.kenya@demo.local",       name: "Demo Line Manager (Kenya Office)", role: "LINE_MANAGER", company: "NEXT_EDUCATION_GROUP", department: "Kenya Office" },
  { email: "demo.employee.kenya@demo.local", name: "Demo Employee (Kenya Office)",     role: "EMPLOYEE",     company: "NEXT_EDUCATION_GROUP", department: "Kenya Office", lineManagerEmail: "demo.lm.kenya@demo.local" },
  // NGES Sales (NEG, standard routing + CEO/FD choice for SPV) and NEXT Campus Sales (NC,
  // NC_LM_APPROVAL_DEPARTMENTS) - same LM + reporting employee pattern as the departments above.
  { email: "demo.lm.ngessales@demo.local",       name: "Demo Line Manager (NGES Sales)", role: "LINE_MANAGER", company: "NEXT_EDUCATION_GROUP", department: "NGES Sales" },
  { email: "demo.employee.ngessales@demo.local", name: "Demo Employee (NGES Sales)",     role: "EMPLOYEE",     company: "NEXT_EDUCATION_GROUP", department: "NGES Sales", lineManagerEmail: "demo.lm.ngessales@demo.local" },
  { email: "demo.lm.ncsales@demo.local",       name: "Demo Line Manager (NC Sales)", role: "LINE_MANAGER", company: "NEXT_CAMPUS", department: "NEXT Campus Sales" },
  { email: "demo.employee.ncsales@demo.local", name: "Demo Employee (NC Sales)",     role: "EMPLOYEE",     company: "NEXT_CAMPUS", department: "NEXT Campus Sales", lineManagerEmail: "demo.lm.ncsales@demo.local" },
];

async function main() {
  console.log("Seeding demo users…");

  // Pass 1 — upsert every user (without line-manager links yet)
  for (const u of DEMO_USERS) {
    await db.user.upsert({
      where: { email: u.email },
      update: {
        name: u.name,
        role: u.role,
        company: u.company,
        department: u.department,
        status: "ACTIVE",
      },
      create: {
        email: u.email,
        name: u.name,
        role: u.role,
        company: u.company,
        department: u.department,
        status: "ACTIVE",
      },
    });
  }

  // Pass 2 — wire up line-manager relations (LMs now exist)
  for (const u of DEMO_USERS) {
    if (!u.lineManagerEmail) continue;
    const lm = await db.user.findUnique({ where: { email: u.lineManagerEmail }, select: { id: true } });
    if (lm) {
      await db.user.update({ where: { email: u.email }, data: { lineManagerId: lm.id } });
    }
  }

  const count = await db.user.count({ where: { email: { endsWith: "@demo.local" } } });
  console.log(`Done. ${count} demo (@demo.local) users present.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await db.$disconnect(); });
