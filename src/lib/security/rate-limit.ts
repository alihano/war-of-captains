import "server-only";

/**
 * In-process sliding-window-ish rate limiter (fixed window with per-key reset).
 *
 * War of Captains runs as a single Node process on one VPS, so process memory is the correct
 * scope. If you ever run multiple app replicas, move this to Postgres or Redis.
 * Keys are kept in memory only (never persisted), and the map is size-capped so a flood of
 * unique keys cannot exhaust RAM.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateRule {
  limit: number;
  windowMs: number;
}

export interface RateResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

const MAX_KEYS = 50_000;
// One store per process (on globalThis): Next.js bundles route handlers separately, and
// module-level state would otherwise be duplicated per bundle.
const g = globalThis as unknown as { __warOfCaptainsRateLimit?: { buckets: Map<string, Bucket>; lastSweep: number } };
const store = (g.__warOfCaptainsRateLimit ??= { buckets: new Map<string, Bucket>(), lastSweep: Date.now() });
const buckets = store.buckets;

function sweep(now: number) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  store.lastSweep = now;
}

export function consumeRateLimit(scope: string, key: string, rule: RateRule, now = Date.now()): RateResult {
  if (now - store.lastSweep > 60_000 || buckets.size >= MAX_KEYS) sweep(now);
  if (buckets.size >= MAX_KEYS) {
    // Still full after sweeping: evict the oldest insertion to stay bounded.
    const oldest = buckets.keys().next().value;
    if (oldest !== undefined) buckets.delete(oldest);
  }

  const id = `${scope}:${key}`;
  let bucket = buckets.get(id);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + rule.windowMs };
    buckets.delete(id);
    buckets.set(id, bucket);
  }
  bucket.count += 1;
  const ok = bucket.count <= rule.limit;
  return {
    ok,
    remaining: Math.max(0, rule.limit - bucket.count),
    retryAfterSec: ok ? 0 : Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

export function resetRateLimitsForTests() {
  buckets.clear();
}

/** Central policy so limits are reviewable in one place. */
export const RATE_RULES = {
  nonceIp: { limit: 20, windowMs: 60_000 },
  nonceSession: { limit: 30, windowMs: 60 * 60_000 },
  signInVerifyIp: { limit: 20, windowMs: 60_000 },
  passkeyLookupIp: { limit: 20, windowMs: 60_000 },
  /** New passkey accounts: the game deploys each one and pays for it. */
  passkeyRegisterIp: { limit: 6, windowMs: 10 * 60_000 },
  /** Joining the game: a captain is created once per account. */
  joinIp: { limit: 10, windowMs: 60_000 },
  publicReadIp: { limit: 120, windowMs: 60_000 },
  privateReadIp: { limit: 120, windowMs: 60_000 },
  mutateIp: { limit: 30, windowMs: 60_000 },
  /** The game reports a captain's island for the leaderboards (debounced in the client). */
  gameProfileUser: { limit: 12, windowMs: 60_000 },
  /** The island on the server: every tap is an action, so these are generous. */
  gameActionUser: { limit: 120, windowMs: 60_000 },
  gameActionIp: { limit: 300, windowMs: 60_000 },
  /** Gold deposits: a check of a transaction, retried while it confirms. */
  gameDepositUser: { limit: 30, windowMs: 60_000 },
  /** A passkey deposit: the game pays its fee. */
  passkeyDepositUser: { limit: 10, windowMs: 60_000 },
  clanMutateUser: { limit: 20, windowMs: 60_000 },
  adminIp: { limit: 120, windowMs: 60_000 },
} satisfies Record<string, RateRule>;
