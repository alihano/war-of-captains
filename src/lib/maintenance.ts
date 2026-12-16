import "server-only";
import { getDb } from "@/lib/db/prisma";

/**
 * Removes short-lived auth state: expired sessions (cascades to their challenges), plus spent or expired sign-in
 * challenges older than an hour. Run every 15 min from src/instrumentation.ts and on demand via `npm run admin -- purge`.
 */
export async function purgeExpiredAuthState(now = new Date()) {
  const db = getDb();
  const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
  const [sessions, nonces] = await Promise.all([
    db.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.authNonce.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { lt: hourAgo } }] } }),
  ]);
  return { sessions: sessions.count, nonces: nonces.count };
}
