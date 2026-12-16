import type { NextRequest } from "next/server";
import { getSession, setSessionCookie } from "@/lib/auth/session";
import { buildSessionView } from "@/lib/auth/view";
import { getDb } from "@/lib/db/prisma";
import { joinWithWallet } from "@/lib/game/wallet-captain";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/** POST /api/game/join — a signed-in Stellar account without a captain gets one, to play. */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-join", clientIp(req), RATE_RULES.joinIp);
  const session = await getSession(req);
  if (!session) throw new ApiError(401, "session_missing", "Your session expired. Please sign in again.");
  const out = await joinWithWallet(session.id);
  const fresh = await getDb().session.findUniqueOrThrow({ where: { id: session.id }, include: { user: true } });
  const res = jsonPrivate({ ok: true, created: out.created, session: buildSessionView(fresh) });
  if (out.session) setSessionCookie(res, out.session.token, out.session.expiresAt);
  return res;
});
