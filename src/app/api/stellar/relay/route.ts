import type { NextRequest } from "next/server";
import { z } from "zod";
import { getConfig } from "@/lib/env";
import { assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { checkRelayRequest, RelayRefused } from "@/lib/stellar/relay";

export const dynamic = "force-dynamic";

/**
 * POST /api/stellar/relay { func, auth } — the passkey kit's relayer endpoint. The public relayer that pays fees for
 * passkey accounts answers only browsers from origins on its own list, so the browser posts here and the server passes
 * the call on (rules in src/lib/stellar/relay.ts). The relayer's answer is returned unchanged, as the kit expects it.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("stellar-relay-ip", clientIp(req), RATE_RULES.relayIp);
  const { func, auth } = await readJson(req, z.object({ func: z.string().min(1), auth: z.array(z.string()) }));
  const { stellar } = getConfig();
  try {
    checkRelayRequest(func, auth, stellar);
  } catch (err) {
    // in the relayer's own shape, so the kit shows the reason
    if (err instanceof RelayRefused) return jsonPrivate({ success: false, error: `Not relayed: ${err.message}.` }, { status: 400 });
    throw err;
  }
  let res: Response;
  try {
    res = await fetch(stellar.relayerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ func, auth }),
      signal: AbortSignal.timeout(280_000),
    });
  } catch {
    return jsonPrivate({ success: false, error: "The fee relayer could not be reached. Please try again." }, { status: 502 });
  }
  const body: unknown = await res.json().catch(() => ({ success: false, error: `The fee relayer answered ${res.status}.` }));
  return jsonPrivate(body, { status: res.status });
});
