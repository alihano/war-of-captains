import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { fromBase64Url, toBase64Url } from "@/lib/shared/passkey";
import { credentialIdSchema } from "@/lib/stellar/passkey-request";
import { findPasskeyAccount, passkeysReady } from "@/lib/stellar/passkey-accounts";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/passkey/lookup { credentialId } — the Stellar account of a passkey and the public key it signs with, as
 * the network has them. Both are public; holding the passkey is proven afterwards, by signing in.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("passkey-lookup", clientIp(req), RATE_RULES.passkeyLookupIp);
  if (!passkeysReady()) throw new ApiError(503, "passkeys_off", "Passkeys are not available here. Sign in with Varial.");
  const { credentialId } = await readJson(req, z.object({ credentialId: credentialIdSchema }));
  const account = await findPasskeyAccount(fromBase64Url(credentialId)).catch((err) => {
    console.warn("[passkey] lookup failed:", err instanceof Error ? err.message : err);
    throw new ApiError(503, "network_unavailable", "The Stellar network did not answer. Please try again in a moment.");
  });
  if (!account) throw new ApiError(404, "passkey_unknown", "This passkey has no captain yet. Create a new captain instead.");
  return jsonPrivate({ ok: true, address: account.address, publicKey: toBase64Url(account.publicKey) });
});
