import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { publicCaptain } from "@/lib/game/captain-name";
import { myClan } from "@/lib/game/clans";
import { playerStanding } from "@/lib/game/leaderboard";
import { clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/** GET /api/game/me — whether the player is a signed-in captain, and their standing and clan. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("game-me", clientIp(req), RATE_RULES.privateReadIp);
  const session = await getSession(req);
  const user = session?.user;
  if (!user) return jsonPrivate({ ok: true, signedIn: false });
  const [standing, clan] = await Promise.all([playerStanding(user.id), myClan(user.id)]);
  return jsonPrivate({ ok: true, signedIn: true, captain: publicCaptain(user), standing, clan });
});
