/**
 * Demo user seed — LOCAL DEMO ONLY.
 *
 * Upserts a set of clearly-fake demo accounts (all @demo.local, status ACTIVE)
 * used by the localhost-only one-click demo login. The data itself is harmless,
 * but these accounts are only usable via the dev-login flow, which is gated on
 * NODE_ENV=development && ENABLE_DEV_LOGIN=true.
 *
 * Run:  npm run seed:demo    (idempotent — safe to re-run)
 */
import "dotenv/config";
import { PrismaClient, Role, Company } from "@prisma/client";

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
