import type { NextRequest } from "next/server";
import { z } from "zod";
import { getConfig } from "@/lib/env";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { fromBase64Url, sameBytes, toBase64Url } from "@/lib/shared/passkey";
import { credentialIdSchema, publicKeySchema } from "@/lib/stellar/passkey-request";
import { deployPasskeyAccount, findPasskeyAccount, isPublicKey, passkeysReady } from "@/lib/stellar/passkey-accounts";

export const dynamic = "force-dynamic";
/** The deploy waits for a ledger or two, and for a new game its fee accounts are opened first. */
export const maxDuration = 120;

/**
 * POST /api/auth/passkey/register { credentialId, publicKey } — makes the Stellar account of a new passkey, the fee paid
 * by the game. Asking again for the same passkey gives the same account, so a lost answer is safe to retry.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("passkey-register", clientIp(req), RATE_RULES.passkeyRegisterIp);
  if (!passkeysReady()) throw new ApiError(503, "passkeys_off", "Passkeys are not available here. Sign in with Varial.");
  const body = await readJson(req, z.object({ credentialId: credentialIdSchema, publicKey: publicKeySchema }));
  const credentialId = fromBase64Url(body.credentialId);
  const publicKey = fromBase64Url(body.publicKey);
  if (!(await isPublicKey(publicKey))) throw new ApiError(400, "passkey_invalid", "This device made a kind of passkey the game can't use. Sign in with Varial.");

  try {
    let account = await findPasskeyAccount(credentialId);
    if (!account) {
      if (getConfig().signupsPaused) throw new ApiError(503, "signups_paused", "New captains are paused for now. Please try again later.");
      account = await deployPasskeyAccount(credentialId, publicKey);
    }
    if (!sameBytes(account.publicKey, publicKey)) throw new ApiError(409, "passkey_taken", "This passkey already belongs to another account.");
    return jsonPrivate({ ok: true, address: account.address, publicKey: toBase64Url(account.publicKey) });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    console.warn("[passkey] register failed:", err instanceof Error ? err.message : err);
    throw new ApiError(503, "passkey_deploy_failed", "Your passkey is made, but the network was slow to open its account. Tap “I have a passkey” to finish.");
  }
});
