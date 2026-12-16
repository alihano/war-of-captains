import type { NextRequest } from "next/server";
import { clearSessionCookie, destroySession, getSession } from "@/lib/auth/session";
import { assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/** POST /api/auth/signout — deletes the server session (wallet + X verification) and the cookie. */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("signout", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (session) await destroySession(session.id);
  const res = jsonPrivate({ ok: true });
  clearSessionCookie(res);
  return res;
});
