import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { islandView, withIsland } from "@/lib/game/island";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { checkDeposit } from "@/lib/stellar/gold";

export const dynamic = "force-dynamic";

/** GET /api/game/deposit — where Gold is sent to bring it into the game. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("game-deposit-cfg", clientIp(req), RATE_RULES.privateReadIp);
  const { stellar } = getConfig();
  return jsonPrivate({ ok: true, open: true, token: stellar.goldContract, depositTo: stellar.treasuryAddress, explorer: stellar.explorer });
});

/**
 * POST /api/game/deposit { txHash } — credits a Gold transfer to the captain's island, once it is in a ledger. 202 while
 * it isn't yet (the browser asks again); a transaction is credited only once, to the captain who sent it.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-deposit-ip", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  const user = session?.user;
  if (!user) throw new ApiError(401, "not_registered", "Sign in to bring Gold into the game.");
  enforceRateLimit("game-deposit-user", user.id, RATE_RULES.gameDepositUser);
  const { txHash } = await readJson(req, z.object({ txHash: z.string().regex(/^[0-9a-fA-F]{64}$/) }));
  const hash = txHash.toLowerCase();

  const done = await getDb().gameDeposit.findUnique({ where: { txHash: hash } });
  if (done) {
    if (done.userId !== user.id) throw new ApiError(409, "deposit_taken", "That transaction was already credited to another captain.");
    return jsonPrivate({ ok: true, credited: Number(done.gold), already: true, ...islandView(await withIsland(user, null)) });
  }

  const check = await checkDeposit(hash, user.walletAddress).catch(() => ({ status: "pending" as const }));
  if (check.status === "pending") return jsonPrivate({ ok: false, pending: true }, { status: 202 });
  if (check.status === "bad") throw new ApiError(400, "deposit_invalid", check.reason);
  const gold = check.amount;

  try {
    const out = await withIsland(user, { type: "deposit", gold: Number(gold) }, {
      before: async (tx) => {
        await tx.gameDeposit.create({ data: { userId: user.id, txHash: hash, fromAddress: check.from, amount: check.amount.toString(), gold } });
      },
    });
    return jsonPrivate({ ok: true, credited: Number(gold), ...islandView(out) });
  } catch (err) {
    // the same transaction checked twice at once: the other request credited it
    if (err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "P2002") {
      throw new ApiError(409, "deposit_taken", "That transaction is already being credited.");
    }
    throw err;
  }
});
