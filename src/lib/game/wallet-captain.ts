import "server-only";
import { randomUUID } from "node:crypto";
import { writeAudit } from "@/lib/audit";
import { rotateSession } from "@/lib/auth/session";
import { getDb, type Tx } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { ApiError } from "@/lib/http";
import { pirateNameFor } from "@/lib/game/captain-name";

/**
 * Captains are Stellar accounts. Signing in proves the account (lib/auth/stellar-auth.ts); this module binds the proven
 * account to the session and, if it has no captain yet, makes one when the player first joins the game.
 */

export type SignInResult =
  | { status: "verified" }
  | { status: "logged_in"; userId: string; token: string; expiresAt: Date };

async function lockSession(tx: Tx, sessionId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
  if (!rows.length) throw new ApiError(401, "session_missing", "Your session expired. Please sign in again.");
  return tx.session.findUniqueOrThrow({ where: { id: sessionId }, include: { user: true } });
}

/** Records a freshly proven account on the session and logs into its captain, if there is one. */
export async function signInAccount(sessionId: string, address: string): Promise<SignInResult> {
  return getDb().$transaction(async (tx) => {
    const s = await lockSession(tx, sessionId);
    if (s.user && s.user.walletAddress !== address) {
      throw new ApiError(409, "session_bound_to_other_captain", "You're signed in as a different captain. Sign out first to use another account.");
    }
    await tx.session.update({ where: { id: s.id }, data: { walletAddress: address, walletVerifiedAt: new Date() } });
    if (s.user) return { status: "verified" } as const;
    const existing = await tx.user.findUnique({ where: { walletAddress: address } });
    if (!existing) return { status: "verified" } as const;
    if (existing.isBanned) throw new ApiError(403, "banned", "This captain has been barred from War of Captains.");
    const rotated = await rotateSession(s.id, { userId: existing.id }, tx);
    await writeAudit({ action: "SESSION_LOGIN", userId: existing.id, actor: "user" }, tx);
    return { status: "logged_in", userId: existing.id, ...rotated } as const;
  });
}

/** A signed-in account without a captain gets one, to play. */
export async function joinWithWallet(sessionId: string): Promise<{ userId: string; created: boolean; session: { token: string; expiresAt: Date } | null }> {
  if (getConfig().signupsPaused) throw new ApiError(503, "signups_paused", "New captains can't join right now. Please try again later.");
  return getDb().$transaction(async (tx) => {
    const s = await lockSession(tx, sessionId);
    if (s.userId) return { userId: s.userId, created: false, session: null };
    if (!s.walletAddress || !s.walletVerifiedAt) throw new ApiError(400, "wallet_not_verified", "Sign in with your Stellar account first.");
    const existing = await tx.user.findUnique({ where: { walletAddress: s.walletAddress } });
    if (existing) {
      if (existing.isBanned) throw new ApiError(403, "banned", "This captain has been barred from War of Captains.");
      const rotated = await rotateSession(s.id, { userId: existing.id }, tx);
      return { userId: existing.id, created: false, session: rotated };
    }
    const id = randomUUID();
    const user = await tx.user.create({ data: { id, walletAddress: s.walletAddress, name: pirateNameFor(id) } });
    await writeAudit({ action: "CAPTAIN_CREATED", userId: user.id, actor: "user" }, tx);
    const rotated = await rotateSession(s.id, { userId: user.id }, tx);
    return { userId: user.id, created: true, session: rotated };
  });
}
