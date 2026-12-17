import { Address, inspectAuthEntry, nativeToScVal, Operation, StrKey, xdr } from "@stellar/stellar-sdk";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getConfig } from "@/lib/env";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";
import { passkeysReady } from "@/lib/stellar/passkey-accounts";
import { sponsor } from "@/lib/stellar/sponsor";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const bodySchema = z.object({
  amount: z.string().regex(/^[1-9]\d{0,17}$/),
  authEntry: z.string().min(40).max(20_000).regex(/^[A-Za-z0-9+/=]+$/),
});

/**
 * POST /api/game/deposit/passkey { amount, authEntry } — sends a passkey captain's Gold to the treasury, the fee paid by
 * the game. The call is built here: `amount` Gold from the signed-in captain's own account to the treasury and nothing
 * else. The browser only adds the passkey's signature for it, and the network refuses one made for any other call.
 * Answers with the transaction's hash; POST /api/game/deposit then credits it like any deposit.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("deposit-passkey-ip", clientIp(req), RATE_RULES.mutateIp);
  const user = (await getSession(req))?.user;
  if (!user) throw new ApiError(401, "not_registered", "Sign in to bring Gold into the game.");
  enforceRateLimit("deposit-passkey-user", user.id, RATE_RULES.passkeyDepositUser);
  if (!passkeysReady() || !StrKey.isValidContract(user.walletAddress)) throw new ApiError(400, "not_a_passkey", "This captain doesn't sign with a passkey.");

  const { amount, authEntry } = await readJson(req, bodySchema);
  let auth: xdr.SorobanAuthorizationEntry;
  try {
    auth = xdr.SorobanAuthorizationEntry.fromXdr(authEntry, "base64");
    if (inspectAuthEntry(auth).address !== user.walletAddress) throw new Error("signed for another account");
  } catch {
    throw new ApiError(400, "deposit_malformed", "The deposit request was malformed. Please try again.");
  }
  const { stellar } = getConfig();
  const call = Operation.invokeContractFunction({
    contract: stellar.goldContract,
    function: "transfer",
    args: [new Address(user.walletAddress).toScVal(), new Address(stellar.treasuryAddress).toScVal(), nativeToScVal(BigInt(amount), { type: "i128" })],
    auth: [auth],
  });
  const txHash = await sponsor(call).catch((err) => {
    console.warn("[passkey] deposit failed:", err instanceof Error ? err.message : err);
    throw new ApiError(502, "deposit_not_sent", "The network didn't take this deposit: nothing was sent. Check your Gold and try again.");
  });
  return jsonPrivate({ ok: true, txHash });
});
