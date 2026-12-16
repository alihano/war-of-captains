import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { MEMBER_ACTIONS, memberAction } from "@/lib/game/clans";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ tag: string; key: string }> };
const bodySchema = z.object({ action: z.enum(MEMBER_ACTIONS) });

/** POST /api/game/clans/:tag/members/:key — promote | demote | kick | make_leader (by the leader; officers can kick members). */
export const POST = withApi<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  enforceRateLimit("game-clan-member", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in first.");
  enforceRateLimit("game-clan-user", session.user.id, RATE_RULES.clanMutateUser);
  const { tag, key } = await ctx.params;
  if (!/^[0-9a-f]{24}$/.test(key)) throw new ApiError(404, "member_not_found", "That captain isn't in this clan.");
  const { action } = await readJson(req, bodySchema);
  await memberAction(session.user.id, tag, key, action);
  return jsonPrivate({ ok: true });
});
