import type { NextRequest } from "next/server";
import { getSession } from "@/lib/auth/session";
import { buildSessionView } from "@/lib/auth/view";
import { clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/** GET /api/auth/session — the caller's own sign-in state and captain. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("session", clientIp(req), RATE_RULES.privateReadIp);
  const session = await getSession(req);
  return jsonPrivate({ ok: true, session: buildSessionView(session) });
});
