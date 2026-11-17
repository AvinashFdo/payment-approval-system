// Keeps the signed-in user's status, role, company, department and Line Manager fresh in the JWT.
//
// Why this exists: getServerSession() (RSC and server-action mode) discards the cookie that the
// session route re-issues, so a timestamp stored in the token can never advance. The throttle
// therefore lives in a per-server-instance, in-memory cache keyed by user id.
//
// Rules (see CLAUDE.md, "Session freshness"):
//   - trigger "signIn": always read the database, never use the cache or the grace period.
//   - fresh cache entry (< 60 s): no query, apply the cached values.
//   - stale or missing entry: read the six fields from the database.
//       - user missing or not ACTIVE: throw (the session becomes null), drop the cache entry.
//       - clear connection error (Prisma P1001, P1002, P1008, P1017, P2024) and an entry last verified < 5 min ago:
//         keep the last known good values and log the fallback.
//       - any other error, an entry older than 5 min, or no entry: throw (refuse), log it.
//
// This file has no next-auth imports so it can be unit tested (npm run test:auth-refresh).

import { Prisma } from "@prisma/client";

export const REFRESH_TTL_MS = 60_000;
export const GRACE_MS = 5 * 60_000;
const MAX_ENTRIES = 2000;

export interface AuthUserFields {
  id: string;
  role: string;
  company: string | null;
  status: string;
  department: string | null;
  lineManagerId: string | null;
}

export interface TokenLike {
  id?: unknown;
  email?: string | null;
  role?: unknown;
  company?: unknown;
  status?: unknown;
  department?: unknown;
  lineManagerId?: unknown;
  [k: string]: unknown;
}

interface CacheEntry {
  checkedAt: number;
  data: AuthUserFields;
}

const g = globalThis as unknown as {
  __authUserCache?: Map<string, CacheEntry>;
  __authUserInflight?: Map<string, Promise<AuthUserFields | null>>;
};
const defaultCache = (): Map<string, CacheEntry> => (g.__authUserCache ??= new Map());

export type UserLoader = (where: { id: string } | { email: string }) => Promise<AuthUserFields | null>;

export interface RefreshDeps {
  load: UserLoader;
  now?: () => number;
  cache?: Map<string, CacheEntry>;
  inflight?: Map<string, Promise<AuthUserFields | null>>;
  log?: (msg: string) => void;
}

// One database lookup per user id at a time. Callers that arrive while a lookup is running await the
// same promise instead of starting another query. The entry is removed when the lookup settles,
// success or failure, so a failed lookup is never reused by a later call.
const defaultInflight = (): Map<string, Promise<AuthUserFields | null>> => (g.__authUserInflight ??= new Map());

// Clear connection and connection-pool errors count as transient. Everything else is refused.
//   P1001 can't reach the database server, P1002 server reached but timed out,
//   P1008 operation timed out, P1017 server closed the connection, P2024 timed out fetching a
//   connection from the pool.
const TRANSIENT_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);

export function isConnectionError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) return TRANSIENT_CODES.has(err.code);
  if (err instanceof Prisma.PrismaClientInitializationError) {
    return !!err.errorCode && TRANSIENT_CODES.has(err.errorCode);
  }
  return false;
}

// The only part of a database error that is ever logged: a short Prisma-style code such as "P2024".
// Never the message (it can contain the database host and query arguments), never the stack.
export function errorCodeOf(err: unknown): string {
  const e = err as { code?: unknown; errorCode?: unknown } | null | undefined;
  const raw = typeof e?.code === "string" ? e.code : typeof e?.errorCode === "string" ? e.errorCode : "";
  return /^[A-Z0-9_]{2,16}$/.test(raw) ? raw : "unknown";
}

// What is thrown when a session is refused. Its message holds only a fixed reason and a code, and its
// stack is cut to one line, so NextAuth's own JWT_SESSION_ERROR log (which prints message and stack of
// whatever the jwt callback throws) can never contain a Prisma message, an email or a database host.
export class AuthRefusedError extends Error {
  constructor(reason: string) {
    super(`[AUTH] session refused: ${reason}`);
    this.name = "AuthRefusedError";
    this.stack = `${this.name}: ${this.message}`;
  }
}

export function applyFields(token: TokenLike, u: AuthUserFields): void {
  token.id = u.id;
  token.role = u.role;
  token.company = u.company ?? undefined;
  token.status = u.status;
  token.department = u.department ?? undefined;
  token.lineManagerId = u.lineManagerId ?? undefined;
}

// Updates `token` in place. Throws an AuthRefusedError when the session must be refused.
// Logs carry only the user id and a code, never a message, stack, email or host.
export async function refreshTokenUser(
  token: TokenLike,
  trigger: string | undefined,
  deps: RefreshDeps,
): Promise<void> {
  const now = (deps.now ?? Date.now)();
  const cache = deps.cache ?? defaultCache();
  const inflight = deps.inflight ?? defaultInflight();
  const log = deps.log ?? ((m: string) => console.warn(m));

  const tokenId = typeof token.id === "string" ? token.id : undefined;
  const email = typeof token.email === "string" ? token.email : undefined;
  const isSignIn = trigger === "signIn";
  const who = tokenId ?? "no-id";

  if (!tokenId && !email) {
    log("[AUTH] session refused: token has neither user id nor email");
    throw new AuthRefusedError("token has no user identity");
  }

  // A fresh cached entry costs no query. Never used at sign-in.
  if (!isSignIn && tokenId) {
    const hit = cache.get(tokenId);
    if (hit && now - hit.checkedAt < REFRESH_TTL_MS) {
      applyFields(token, hit.data);
      return;
    }
  }

  let user: AuthUserFields | null;
  try {
    if (!isSignIn && tokenId) {
      // Share one in-flight lookup per user id.
      let p = inflight.get(tokenId);
      if (!p) {
        p = deps.load({ id: tokenId }).finally(() => {
          inflight.delete(tokenId);
        });
        inflight.set(tokenId, p);
      }
      user = await p;
    } else {
      // Sign-in always performs its own read.
      user = await deps.load(tokenId ? { id: tokenId } : { email: email! });
    }
  } catch (err) {
    const prior = tokenId ? cache.get(tokenId) : undefined;
    const code = errorCodeOf(err);
    if (!isSignIn && isConnectionError(err) && prior && now - prior.checkedAt < GRACE_MS) {
      log(`[AUTH] database unreachable (${code}); keeping last known good values for user ${who} (checked ${Math.round((now - prior.checkedAt) / 1000)}s ago)`);
      applyFields(token, prior.data);
      return;
    }
    log(`[AUTH] session refused: database read failed (${code}) and no usable cached entry for user ${who} (signIn=${isSignIn})`);
    throw new AuthRefusedError(`database read failed (${code})`);
  }

  if (!user || user.status !== "ACTIVE") {
    if (tokenId) cache.delete(tokenId);
    const reason = user ? `status ${user.status}` : "user no longer exists";
    log(`[AUTH] session refused: user ${who} (${reason})`);
    throw new AuthRefusedError(reason);
  }

  if (cache.size >= MAX_ENTRIES) {
    cache.forEach((v, k) => { if (now - v.checkedAt > GRACE_MS) cache.delete(k); });
    if (cache.size >= MAX_ENTRIES) cache.clear();
  }
  cache.set(user.id, { checkedAt: now, data: user });
  applyFields(token, user);
}
