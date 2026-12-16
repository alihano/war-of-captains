import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { joinClan } from "@/lib/game/clans";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ tag: string }> };

/** POST /api/game/clans/:tag/join — joins an open clan with room (one clan per captain). */
export const POST = withApi<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  enforceRateLimit("game-clan-join", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in with your registered wallet and X account to join a clan.");
  enforceRateLimit("game-clan-user", session.user.id, RATE_RULES.clanMutateUser);
  const { tag } = await ctx.params;
  await joinClan(session.user.id, tag);
  return jsonPrivate({ ok: true });
});
