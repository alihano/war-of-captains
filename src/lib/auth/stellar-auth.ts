import "server-only";
import { randomBytes } from "node:crypto";
import { Address, inspectAuthEntry, nativeToScVal, rpc, scValToNative, StrKey, xdr } from "@stellar/stellar-sdk";
import { getDb } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { ApiError } from "@/lib/http";
import { sha256Hex } from "@/lib/security/crypto";
import { runAfterResponse } from "@/lib/background";
import { buildCall, stellarRpc } from "@/lib/stellar/network";
import { keepAccountAlive } from "@/lib/stellar/passkey-accounts";

/**
 * Sign-in with a Stellar account.
 *
 * The server hands out a one-time challenge: an authorization request for the call
 * `web_auth.sign_in(account, domain, nonce)`. The player's account signs it: a classic account with its key in Varial, a
 * smart account with its passkey. The server checks that the signed request is exactly that call for this site and this
 * challenge, consumes the challenge (so it can never be replayed), and then lets the network judge the signature by
 * simulating the call with it. Nothing is ever submitted and nothing costs a fee.
 */

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
/** About 5 minutes of ledgers: how long the signature itself stays valid. */
const SIGNATURE_LEDGERS = 60;
const RETRY_MS = 1500;

export function isStellarAccount(address: string): boolean {
  return StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);
}

function fail(status: number, code: string, message: string): never {
  throw new ApiError(status, code, message);
}

const MSG = {
  malformed: "The sign-in request was malformed. Please try again.",
  expired: "The sign-in request expired. Please sign again.",
  nonce: "This sign-in request is not valid for your session. Please sign again.",
  used: "This signature was already used. Please sign again.",
  mismatch: "This sign-in request was made for a different site or account. Make sure you are on the official War of Captains site.",
  signature: "The network did not accept this signature. Please sign with the account you chose, and check that it has been opened with some XLM on this network.",
  passkey: "The network did not accept this passkey. Please try again, or use another passkey.",
  network: "The Stellar network did not answer. Please try again in a moment.",
};

function signInArgs(address: string, domain: string, nonce: Buffer): xdr.ScVal[] {
  return [new Address(address).toScVal(), nativeToScVal(domain, { type: "string" }), nativeToScVal(nonce, { type: "bytes" })];
}

export interface Challenge {
  /** The unsigned authorization entry (base64 XDR) the account must sign. */
  authEntry: string;
  /** The last ledger the signature may be valid for. */
  validUntilLedger: number;
  networkPassphrase: string;
  expiresAt: string;
}

export async function issueChallenge(sessionId: string, address: string): Promise<Challenge> {
  if (!isStellarAccount(address)) fail(400, "address_invalid", "That is not a Stellar account address.");
  const { stellar, authDomain } = getConfig();
  const nonce = randomBytes(32);
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

  let entry: xdr.SorobanAuthorizationEntry | undefined;
  let latestLedger: number;
  try {
    const tx = await buildCall(stellar.treasuryAddress, stellar.webAuthContract, "sign_in", signInArgs(address, authDomain, nonce));
    const sim = await stellarRpc().simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    entry = sim.result?.auth.find((a) => inspectAuthEntry(a).address === address);
    latestLedger = sim.latestLedger;
  } catch (err) {
    console.warn("[stellar-auth] challenge simulation failed:", err instanceof Error ? err.message : err);
    fail(503, "network_unavailable", MSG.network);
  }
  if (!entry) fail(503, "network_unavailable", MSG.network);

  await getDb().authNonce.create({
    data: { nonceHash: sha256Hex(nonce.toString("hex")), sessionId, walletAddress: address, expiresAt },
  });
  return {
    authEntry: entry.toXdr("base64"),
    validUntilLedger: latestLedger + SIGNATURE_LEDGERS,
    networkPassphrase: stellar.networkPassphrase,
    expiresAt: expiresAt.toISOString(),
  };
}

/** The account, domain and nonce a signed entry authorizes, if it is exactly a `sign_in` call on our contract. */
function readSignIn(entry: xdr.SorobanAuthorizationEntry) {
  const { stellar } = getConfig();
  const info = inspectAuthEntry(entry);
  if (info.credentialType === "sourceAccount" || !info.address || info.signatureExpirationLedger === null) return null;
  const root = info.invocation;
  if (root.subInvocations.length !== 0) return null;
  const fn = root.function;
  if (fn.type !== "sorobanAuthorizedFunctionTypeContractFn") return null;
  const call = fn.contractFn;
  if (Address.fromScAddress(call.contractAddress).toString() !== stellar.webAuthContract) return null;
  if (call.functionName.toString() !== "sign_in") return null;
  if (call.args.length !== 3) return null;
  const [who, domain, nonce] = call.args.map((a) => scValToNative(a) as unknown);
  const nonceBytes = nonce instanceof Uint8Array ? Buffer.from(nonce) : null;
  if (who !== info.address || typeof domain !== "string" || !nonceBytes || nonceBytes.length !== 32) return null;
  return { address: info.address, domain, nonce: nonceBytes, expirationLedger: info.signatureExpirationLedger };
}

/** Verifies a signed challenge for this session and returns the proven account. */
export async function verifySignIn(sessionId: string, signedEntry: string, now = new Date()): Promise<string> {
  const { stellar, authDomain } = getConfig();
  let entry: xdr.SorobanAuthorizationEntry;
  try {
    entry = xdr.SorobanAuthorizationEntry.fromXdr(signedEntry, "base64");
  } catch {
    fail(400, "signin_malformed", MSG.malformed);
  }
  const signIn = readSignIn(entry);
  if (!signIn) fail(400, "signin_malformed", MSG.malformed);
  if (signIn.domain !== authDomain) fail(401, "signin_domain_mismatch", MSG.mismatch);

  // One-time challenge bound to this session and account, consumed before the signature is judged.
  const db = getDb();
  const row = await db.authNonce.findUnique({ where: { nonceHash: sha256Hex(signIn.nonce.toString("hex")) } });
  if (!row || row.sessionId !== sessionId || row.walletAddress !== signIn.address) fail(401, "signin_nonce_invalid", MSG.nonce);
  if (row.usedAt) fail(401, "signin_nonce_used", MSG.used);
  if (row.expiresAt.getTime() <= now.getTime()) fail(401, "signin_expired", MSG.expired);
  const consumed = await db.authNonce.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  if (consumed.count !== 1) fail(401, "signin_nonce_used", MSG.used);

  // The network checks the signature: a classic account's key, or a smart account's own __check_auth.
  const smartAccount = StrKey.isValidContract(signIn.address);
  let sim: rpc.Api.SimulateTransactionResponse;
  try {
    const tx = await buildCall(
      stellar.treasuryAddress,
      stellar.webAuthContract,
      "sign_in",
      signInArgs(signIn.address, signIn.domain, signIn.nonce),
      [entry],
    );
    sim = await stellarRpc().simulateTransaction(tx, undefined, "enforce");
    // an account deployed a moment ago may not have reached the RPC node that answers: give it a ledger
    for (let i = 0; smartAccount && rpc.Api.isSimulationError(sim) && i < 3; i++) {
      await new Promise((r) => setTimeout(r, RETRY_MS));
      sim = await stellarRpc().simulateTransaction(tx, undefined, "enforce");
    }
  } catch (err) {
    console.warn("[stellar-auth] verify simulation failed:", err instanceof Error ? err.message : err);
    fail(503, "network_unavailable", MSG.network);
  }
  if (rpc.Api.isSimulationError(sim)) fail(401, "signin_bad_signature", smartAccount ? MSG.passkey : MSG.signature);
  if (signIn.expirationLedger > sim.latestLedger + SIGNATURE_LEDGERS + 10) fail(401, "signin_expired", MSG.expired);
  if (smartAccount) {
    const { readOnly, readWrite } = sim.transactionData.build().resources.footprint;
    runAfterResponse(() => keepAccountAlive(signIn.address, [...readOnly, ...readWrite]));
  }
  return signIn.address;
}
