import type { NextRequest } from "next/server";
import { z } from "zod";
import { getConfig } from "@/lib/env";
import { assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { sponsorInvoke } from "@/lib/stellar/fee-sponsor";
import { checkRelayRequest, RelayRefused } from "@/lib/stellar/relay";

export const dynamic = "force-dynamic";

/**
 * POST /api/stellar/relay { func, auth } — the passkey kit's relayer endpoint (rules in src/lib/stellar/relay.ts). A new
 * passkey account's deploy is passed on to the public relayer, whose answer is returned unchanged; a Gold deposit is
 * sent with the game paying the fee. Answers are in the relayer's shape, as the kit expects.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("stellar-relay-ip", clientIp(req), RATE_RULES.relayIp);
  const { func, auth } = await readJson(req, z.object({ func: z.string().min(1), auth: z.array(z.string()) }));
  const { stellar } = getConfig();
  let kind: "deploy" | "deposit";
  try {
    kind = checkRelayRequest(func, auth, stellar);
  } catch (err) {
    // in the relayer's own shape, so the kit shows the reason
    if (err instanceof RelayRefused) return jsonPrivate({ success: false, error: `Not relayed: ${err.message}.` }, { status: 400 });
    throw err;
  }
  if (kind === "deposit") {
    try {
      return jsonPrivate({ success: true, hash: await sponsorInvoke(func, auth) });
    } catch (err) {
      return jsonPrivate({ success: false, error: `Could not send the transfer: ${(err as Error).message}.` }, { status: 502 });
    }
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
