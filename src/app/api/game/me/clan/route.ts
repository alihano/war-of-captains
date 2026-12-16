import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { leaveClan } from "@/lib/game/clans";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/** DELETE /api/game/me/clan — leaves the clan (a leader hands over; the last captain out disbands it). */
export const DELETE = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-clan-leave", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in first.");
  enforceRateLimit("game-clan-user", session.user.id, RATE_RULES.clanMutateUser);
  await leaveClan(session.user.id);
  return jsonPrivate({ ok: true });
});
