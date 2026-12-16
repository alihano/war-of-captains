import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { treasury, treasuryReady } from "@/lib/stellar/gold";

export const dynamic = "force-dynamic";

/** Test Gold a captain may take once a day, on testnet only. */
const FAUCET_GOLD = 2_000_000n;
const DAY_MS = 86_400_000;

/**
 * POST /api/game/faucet — testnet only: mints test Gold to the captain's own Stellar account, once a day. The Gold
 * lands in their account, not on the island: they bring it in at the Vault like any Gold.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-faucet-ip", clientIp(req), RATE_RULES.mutateIp);
  if (getConfig().stellar.network !== "testnet") throw new ApiError(404, "not_found", "Not found.");
  if (!treasuryReady()) throw new ApiError(503, "faucet_closed", "Test Gold is closed on this server for now: the treasury isn't set up.");
  const session = await getSession(req);
  const user = session?.user;
  if (!user) throw new ApiError(401, "not_registered", "Sign in first.");
  // claimed before the mint: two clicks at once can't both mint
  const since = new Date(Date.now() - DAY_MS);
  const claimed = await getDb().user.updateMany({
    where: { id: user.id, OR: [{ faucetAt: null }, { faucetAt: { lt: since } }] },
    data: { faucetAt: new Date() },
  });
  if (claimed.count !== 1) {
    const next = new Date((user.faucetAt?.getTime() ?? Date.now()) + DAY_MS);
    throw new ApiError(429, "faucet_wait", `You already took today's test Gold. Come back after ${next.toISOString().slice(11, 16)} UTC.`);
  }
  try {
    const tx = await treasury.mint(user.walletAddress, FAUCET_GOLD);
    await tx.broadcast();
    return jsonPrivate({ ok: true, gold: Number(FAUCET_GOLD), txHash: tx.hash });
  } catch (err) {
    await getDb().user.update({ where: { id: user.id }, data: { faucetAt: user.faucetAt } });
    console.warn("[faucet] mint failed:", err instanceof Error ? err.message : err);
    throw new ApiError(503, "faucet_failed", "The faucet couldn't send Gold right now. Please try again in a moment.");
  }
});
