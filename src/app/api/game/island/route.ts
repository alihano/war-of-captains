import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { actionSchema, islandView, withIsland } from "@/lib/game/island";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

async function captain(req: NextRequest) {
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in to keep your island on your account.");
  return session.user;
}

/** GET /api/game/island — the signed-in captain's island, kept on the server. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("game-island-ip", clientIp(req), RATE_RULES.gameActionIp);
  const user = await captain(req);
  enforceRateLimit("game-island-user", user.id, RATE_RULES.gameActionUser);
  return jsonPrivate({ ok: true, ...islandView(await withIsland(user, null)) });
});

/**
 * POST /api/game/island { action } — the server applies one of the captain's actions to their island with its own clock
 * and dice, and answers with the island as it now stands (and the action's result: an error, a toast, a chest).
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("game-island-ip", clientIp(req), RATE_RULES.gameActionIp);
  const user = await captain(req);
  enforceRateLimit("game-island-user", user.id, RATE_RULES.gameActionUser);
  const { action } = await readJson(req, z.object({ action: actionSchema }));
  const out = await withIsland(user, action);
  const r = out.result;
  return jsonPrivate({
    ok: true,
    ...islandView(out),
    result: r ? (r.ok ? { ok: true, message: r.message, info: r.info, chest: r.chest, banked: r.banked } : { ok: false, error: r.error }) : null,
  });
});
