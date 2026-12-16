import type { NextRequest } from "next/server";
import { z } from "zod";
import { getOrCreateSession, setSessionCookie } from "@/lib/auth/session";
import { issueChallenge } from "@/lib/auth/stellar-auth";
import { assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ address: z.string().regex(/^[GC][A-Z2-7]{55}$/) });

/**
 * POST /api/auth/stellar/challenge — a one-time sign-in request for the given Stellar account, bound to the caller's
 * session (created if needed). The account signs the returned authorization entry; nothing is submitted.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("nonce", clientIp(req), RATE_RULES.nonceIp);
  const { address } = await readJson(req, bodySchema);
  const issued = await getOrCreateSession(req);
  enforceRateLimit("nonce-session", issued.session.id, RATE_RULES.nonceSession);
  const challenge = await issueChallenge(issued.session.id, address);
  const res = jsonPrivate({ ok: true, challenge });
  if (issued.token) setSessionCookie(res, issued.token, issued.session.expiresAt);
  return res;
});
