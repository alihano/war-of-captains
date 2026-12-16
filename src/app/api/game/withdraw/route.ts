import { runAfterResponse } from "@/lib/background";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/prisma";
import { islandView } from "@/lib/game/island";
import { getConfig } from "@/lib/env";
import { FEE_BP, processWithdrawals, requestWithdrawal, withdrawalsOpen } from "@/lib/game/withdrawals";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const view = (w: { id: string; gold: bigint; feeGold: bigint; amount: string; status: string; txHash: string | null; createdAt: Date }) => ({
  id: w.id,
  gold: Number(w.gold),
  feeGold: Number(w.feeGold),
  amount: w.amount,
  status: w.status,
  txHash: w.txHash,
  at: w.createdAt.toISOString(),
});

/** GET /api/game/withdraw — whether withdrawals are open, their fee and limits, and the captain's own withdrawals. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("game-withdraw-read", clientIp(req), RATE_RULES.privateReadIp);
  const session = await getSession(req);
  const w = withdrawalsOpen();
  // (each look moves the queue along)
  runAfterResponse(processWithdrawals);
  const mine = session?.user ? await getDb().gameWithdrawal.findMany({ where: { userId: session.user.id }, orderBy: { createdAt: "desc" }, take: 20 }) : [];
  return jsonPrivate({
    ok: true,
    ...(w.open
      ? { open: true, feeBp: FEE_BP, minGold: w.limits.minGold, maxGold: w.limits.maxGold, userDailyGold: w.limits.userDailyGold, explorer: getConfig().stellar.explorer }
      : { open: false, reason: w.reason, feeBp: FEE_BP }),
    withdrawals: mine.map(view),
  });
});

/**
 * POST /api/game/withdraw { gold } — takes Gold out as the Gold token, to the Stellar account the captain signed in with
 * (less the claim fee, if one is set; there is none now). The Gold leaves the island now; the payout follows in seconds (or after the admin's approval above the
 * review size), and comes back if it can't be paid.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-withdraw-ip", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  const user = session?.user;
  if (!user) throw new ApiError(401, "not_registered", "Sign in to withdraw.");
  enforceRateLimit("game-withdraw-user", user.id, RATE_RULES.gameDepositUser);
  const { gold } = await readJson(req, z.object({ gold: z.number().int().positive().max(1e12) }));
  const { out, id } = await requestWithdrawal(user, gold);
  runAfterResponse(processWithdrawals);
  const row = await getDb().gameWithdrawal.findUnique({ where: { id } });
  return jsonPrivate({ ok: true, ...islandView(out), withdrawal: row ? view(row) : null });
});
