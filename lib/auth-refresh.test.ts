// Unit test for the session freshness logic, synthetic data only (no database).
// Run: npm run test:auth-refresh
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { refreshTokenUser, REFRESH_TTL_MS, GRACE_MS, isConnectionError, type AuthUserFields, type TokenLike } from "./auth-refresh";

const U: AuthUserFields = { id: "u1", role: "FINANCE_TEAM", company: "NEXT_CAMPUS", status: "ACTIVE", department: "NEXT Finance", lineManagerId: "m1" };
const mk = () => ({ cache: new Map(), inflight: new Map(), logs: [] as string[], t: 1_000_000, loads: 0, delay: 0, user: { ...U } as AuthUserFields | null, fail: null as unknown });
type Ctx = ReturnType<typeof mk>;
const deps = (c: Ctx) => ({
  cache: c.cache,
  inflight: c.inflight,
  now: () => c.t,
  log: (m: string) => c.logs.push(m),
  load: async () => { c.loads++; if (c.delay) await new Promise((r) => setTimeout(r, c.delay)); if (c.fail) throw c.fail; return c.user ? { ...c.user } : null; },
});
const run = (c: Ctx, token: TokenLike, trigger?: string) => refreshTokenUser(token, trigger, deps(c));
const connErr = (code: string) => new Prisma.PrismaClientKnownRequestError("conn", { code, clientVersion: "x" });

async function main() {
  // sign-in reads the database by email and fills the token
  let c = mk(); let tok: TokenLike = { email: "a@demo.local" };
  await run(c, tok, "signIn");
  assert.equal(c.loads, 1); assert.equal(tok.id, "u1"); assert.equal(tok.role, "FINANCE_TEAM"); assert.equal(tok.status, "ACTIVE");

  // ten calls inside one minute: only the sign-in query
  for (let i = 0; i < 10; i++) { c.t += 5_000; await run(c, { ...tok }); }
  assert.equal(c.loads, 1, "fresh entries must cost no query");

  // after the TTL: one query, and a changed role/department is picked up
  c.t += REFRESH_TTL_MS; c.user = { ...U, role: "LINE_MANAGER", department: "AA & SS" };
  const t2: TokenLike = { ...tok }; await run(c, t2);
  assert.equal(c.loads, 2); assert.equal(t2.role, "LINE_MANAGER"); assert.equal(t2.department, "AA & SS");

  // signIn never uses the cache
  c.loads = 0; await run(c, { id: "u1", email: "a@demo.local" }, "signIn"); assert.equal(c.loads, 1);

  // INACTIVE refused, cache entry dropped; missing user refused
  c.t += REFRESH_TTL_MS; c.user = { ...U, status: "INACTIVE" };
  await assert.rejects(run(c, { ...tok })); assert.equal(c.cache.size, 0);
  c.user = null; await assert.rejects(run(c, { ...tok }));

  // DB failure: entry < 5 min old is kept (values from the cache, not the token)
  c = mk(); tok = { email: "a@demo.local" }; await run(c, tok, "signIn");
  c.t += REFRESH_TTL_MS + 1; c.fail = connErr("P1001");
  const t3: TokenLike = { id: "u1", role: "STALE" }; await run(c, t3);
  assert.equal(t3.role, "FINANCE_TEAM"); assert.ok(c.logs.some((l) => l.includes("keeping last known good")));
  // still inside the 5 minute window, any of the three codes
  c.t += 60_000; c.fail = connErr("P1017"); await run(c, { id: "u1" });
  c.fail = new Prisma.PrismaClientInitializationError("init", "x", "P1002"); await run(c, { id: "u1" });

  // entry older than 5 minutes: refused
  c.t += GRACE_MS; c.fail = connErr("P1001");
  await assert.rejects(run(c, { id: "u1" })); assert.ok(c.logs.some((l) => l.includes("session refused")));

  // no cached entry: refused
  const c2 = mk(); c2.fail = connErr("P1001"); await assert.rejects(run(c2, { id: "u1" }));

  // a non-connection error is refused even with a fresh-enough cached entry
  const c3 = mk(); await run(c3, { email: "a@demo.local" }, "signIn");
  c3.t += REFRESH_TTL_MS + 1; c3.fail = new Error("boom"); await assert.rejects(run(c3, { id: "u1" }));
  c3.fail = connErr("P2002"); await assert.rejects(run(c3, { id: "u1" }));
  c3.fail = new Prisma.PrismaClientInitializationError("auth", "x", "P1000"); await assert.rejects(run(c3, { id: "u1" }));

  // signIn never takes the grace path
  const c4 = mk(); await run(c4, { email: "a@demo.local" }, "signIn");
  c4.t += REFRESH_TTL_MS + 1; c4.fail = connErr("P1001");
  await assert.rejects(run(c4, { id: "u1", email: "a@demo.local" }, "signIn"));

  // an ACTIVE existing user never throws (cold, warm and expired)
  const c5 = mk(); const t5: TokenLike = { email: "a@demo.local" };
  await run(c5, t5, "signIn"); await run(c5, { ...t5 }); c5.t += 10 * GRACE_MS; await run(c5, { ...t5 });


  // P2024 (pool timeout) and P1008 (timeout) use the grace path; P2024 with no entry or an expired one is refused
  for (const code of ["P2024", "P1008"]) {
    const g = mk(); await run(g, { email: "a@demo.local" }, "signIn");
    g.t += REFRESH_TTL_MS + 1; g.fail = connErr(code);
    const tg: TokenLike = { id: "u1", role: "STALE" }; await run(g, tg);
    assert.equal(tg.role, "FINANCE_TEAM", `${code} must use the grace path`);
    assert.ok(isConnectionError(connErr(code)));
    g.t += GRACE_MS; await assert.rejects(run(g, { id: "u1" }), `${code} with an expired entry must be refused`);
  }
  const g2 = mk(); g2.fail = connErr("P2024"); await assert.rejects(run(g2, { id: "u1" }), "P2024 with no entry must be refused");
  const g3 = mk(); await run(g3, { email: "a@demo.local" }, "signIn"); g3.t += REFRESH_TTL_MS + 1; g3.fail = connErr("P2024");
  await assert.rejects(run(g3, { id: "u1", email: "a@demo.local" }, "signIn"), "signIn never takes the grace path for P2024");
  // codes outside the list are still refused
  const g4 = mk(); await run(g4, { email: "a@demo.local" }, "signIn"); g4.t += REFRESH_TTL_MS + 1;
  for (const code of ["P1000", "P1003", "P2002", "P2025"]) { g4.fail = connErr(code); await assert.rejects(run(g4, { id: "u1" }), `${code} must be refused`); }

  // ten simultaneous lookups for one user produce one query, and the entry is removed afterwards
  const s1 = mk(); s1.delay = 30;
  await Promise.all(Array.from({ length: 10 }, () => run(s1, { id: "u1" })));
  assert.equal(s1.loads, 1, "ten simultaneous lookups must share one query"); assert.equal(s1.inflight.size, 0);
  // a different user id is not shared
  const s1b = mk(); s1b.delay = 20;
  await Promise.all([run(s1b, { id: "u1" }), run(s1b, { id: "u2" })]); assert.equal(s1b.loads, 2);

  // a failed shared lookup is shared by the simultaneous callers, then does not poison the next call
  const s2 = mk(); s2.delay = 30; s2.fail = connErr("P1001");
  const res = await Promise.allSettled(Array.from({ length: 5 }, () => run(s2, { id: "u1" })));
  assert.equal(s2.loads, 1); assert.ok(res.every((r) => r.status === "rejected")); assert.equal(s2.inflight.size, 0);
  s2.fail = null; s2.delay = 0; const t6: TokenLike = { id: "u1" }; await run(s2, t6);
  assert.equal(s2.loads, 2, "the next call must start a new query"); assert.equal(t6.role, "FINANCE_TEAM");

  // logs and thrown errors never contain a message, a stack, an email or a host
  const leak = mk(); await run(leak, { email: "person@secret-corp.example" }, "signIn");
  leak.t += REFRESH_TTL_MS + 1;
  const secretErr = (code: string) => new Prisma.PrismaClientKnownRequestError("Can't reach database server at `db.secret-host.internal:5432` where email person@secret-corp.example", { code, clientVersion: "x" });
  leak.fail = secretErr("P2024"); await run(leak, { id: "u1", email: "person@secret-corp.example" });      // fallback log
  leak.t += GRACE_MS; leak.fail = secretErr("P1001");
  const thrown: unknown[] = [];
  for (const tk of [{ id: "u1", email: "person@secret-corp.example" }, { email: "person@secret-corp.example" }]) {
    try { await run(leak, tk as TokenLike); } catch (e) { thrown.push(e); }
  }
  leak.fail = null; leak.user = { ...U, status: "INACTIVE" };
  try { await run(leak, { id: "u1", email: "person@secret-corp.example" }); } catch (e) { thrown.push(e); }
  leak.user = null; leak.cache.clear();
  try { await run(leak, { email: "person@secret-corp.example" }); } catch (e) { thrown.push(e); }
  const nobody = mk(); try { await run(nobody, {}); } catch (e) { thrown.push(e); }
  assert.ok(leak.logs.length >= 4 && thrown.length === 5);
  for (const text of [...leak.logs, ...thrown.map((e) => `${(e as Error).message}
${(e as Error).stack}`)]) {
    assert.ok(!/secret-corp|secret-host|5432|Can't reach|@/.test(text), `leaked: ${text}`);
  }
  assert.ok(leak.logs.some((l) => l.includes("P2024")) && leak.logs.some((l) => l.includes("u1")));
  assert.ok(thrown.every((e) => e instanceof Error && (e.stack ?? "").split(String.fromCharCode(10)).length === 1), "stack is one line");

  assert.ok(isConnectionError(connErr("P1001")) && !isConnectionError(new Error("x")));
  console.log("auth-refresh: all checks passed");
}
main().catch((e) => { console.error(e); process.exit(1); });
