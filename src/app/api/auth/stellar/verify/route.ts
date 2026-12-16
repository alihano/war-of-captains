import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession, setSessionCookie } from "@/lib/auth/session";
import { verifySignIn } from "@/lib/auth/stellar-auth";
import { buildSessionView } from "@/lib/auth/view";
import { getDb } from "@/lib/db/prisma";
import { signInAccount } from "@/lib/game/wallet-captain";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ authEntry: z.string().min(40).max(20_000).regex(/^[A-Za-z0-9+/=]+$/) });

/** POST /api/auth/stellar/verify — checks a signed sign-in request and attaches the account to the session. */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("signin-verify", clientIp(req), RATE_RULES.signInVerifyIp);
  const { authEntry } = await readJson(req, bodySchema);
  const session = await getSession(req);
  if (!session) throw new ApiError(401, "session_missing", "Your session expired. Please sign in again.");

  const address = await verifySignIn(session.id, authEntry);
  const result = await signInAccount(session.id, address);

  const fresh = await getDb().session.findUniqueOrThrow({ where: { id: session.id }, include: { user: true } });
  const res = jsonPrivate({ ok: true, status: result.status, session: buildSessionView(fresh) });
  if (result.status === "logged_in") setSessionCookie(res, result.token, result.expiresAt);
  return res;
});
