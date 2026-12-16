import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { clanLeaderboard, playerLeaderboard, weeklyLeaderboard } from "@/lib/game/leaderboard";
import { clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/game/leaderboard?type=weekly|players|clans&page=N — this week's Diamond race, captains by all-time Diamonds,
 * clans by their members' total.
 */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("game-leaderboard", clientIp(req), RATE_RULES.publicReadIp);
  const t = req.nextUrl.searchParams.get("type");
  const type = t === "clans" ? "clans" : t === "weekly" ? "weekly" : "players";
  const pageParam = Number(req.nextUrl.searchParams.get("page") ?? "1");
  const page = Number.isInteger(pageParam) && pageParam > 0 && pageParam <= 200 ? pageParam : 1;
  if (type === "clans") return jsonPrivate({ ok: true, type, page, entries: await clanLeaderboard(page) });
  // the viewer's own row is highlighted, so this response is per-viewer (not cached publicly)
  const session = await getSession(req);
  if (type === "weekly") return jsonPrivate({ ok: true, type, page, ...(await weeklyLeaderboard(page, session?.user?.id)) });
  return jsonPrivate({ ok: true, type, page, entries: await playerLeaderboard(page, session?.user?.id) });
});
