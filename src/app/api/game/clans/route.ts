import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { createClan, createClanSchema, listClans } from "@/lib/game/clans";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, jsonPublic, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/** GET /api/game/clans?q=&page=N — clans to browse, by score. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("game-clans", clientIp(req), RATE_RULES.publicReadIp);
  const q = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 40);
  const pageParam = Number(req.nextUrl.searchParams.get("page") ?? "1");
  const page = Number.isInteger(pageParam) && pageParam > 0 && pageParam <= 200 ? pageParam : 1;
  return jsonPublic({ ok: true, page, clans: await listClans(q, page) }, 10);
});

/** POST /api/game/clans — a registered captain founds a clan (free) and becomes its leader. */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-clan-create", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in with your registered wallet and X account to found a clan.");
  enforceRateLimit("game-clan-user", session.user.id, RATE_RULES.clanMutateUser);
  const input = await readJson(req, createClanSchema);
  const tag = await createClan(session.user.id, input);
  return jsonPrivate({ ok: true, tag }, { status: 201 });
});
