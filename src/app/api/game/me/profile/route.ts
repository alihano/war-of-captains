import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { withIsland } from "@/lib/game/island";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/game/me/profile — brings the captain's leaderboard numbers up to date from their island on the server
 *. Whatever the browser sends is ignored: the numbers are the server's.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-profile", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in first.");
  enforceRateLimit("game-profile-user", session.user.id, RATE_RULES.gameProfileUser);
  await withIsland(session.user, null);
  return jsonPrivate({ ok: true });
});
