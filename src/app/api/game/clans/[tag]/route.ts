import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getClan, updateClan, updateClanSchema } from "@/lib/game/clans";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ tag: string }> };

/** GET /api/game/clans/:tag — a clan and its members (public identities). */
export const GET = withApi<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  enforceRateLimit("game-clan", clientIp(req), RATE_RULES.publicReadIp);
  const { tag } = await ctx.params;
  const session = await getSession(req);
  return jsonPrivate({ ok: true, ...(await getClan(tag, session?.user?.id)) });
});

/** PATCH /api/game/clans/:tag — the leader changes the description, flag or whether new captains may join. */
export const PATCH = withApi<Ctx>(async (req: NextRequest, ctx: Ctx) => {
  assertSameOrigin(req);
  enforceRateLimit("game-clan-update", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in first.");
  enforceRateLimit("game-clan-user", session.user.id, RATE_RULES.clanMutateUser);
  const { tag } = await ctx.params;
  await updateClan(session.user.id, tag, await readJson(req, updateClanSchema));
  return jsonPrivate({ ok: true });
});
