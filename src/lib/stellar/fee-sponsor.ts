import "server-only";
import { createHash } from "node:crypto";
import { BASE_FEE, Keypair, Operation, rpc, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { getConfig } from "@/lib/env";
import { stellarRpc } from "@/lib/stellar/network";

/**
 * Pays the network fee for a passkey account's Gold transfer (the public relayer sponsors only the tokens on its own
 * list, and Gold is not one of them). The fee payer is its own account, not the treasury, so its sequence numbers never
 * race the treasury's payouts. Its key is derived from the treasury key, so there is no further secret to keep, and on
 * testnet Friendbot funds it the first time it is needed. The call is only ever one that src/lib/stellar/relay.ts let
 * through; its auth entries are the captain's, signed by the passkey, and the fee payer signs only the envelope.
 */
function feePayerKey(): Keypair | null {
  const secret = getConfig().stellar.treasurySecret;
  if (!secret) return null;
  return Keypair.fromRawEd25519Seed(createHash("sha256").update("war-of-captains:fee-payer:").update(secret).digest());
}

async function feePayerAccount(key: Keypair) {
  const server = stellarRpc();
  try {
    return await server.getAccount(key.publicKey());
  } catch {
    const { friendbot } = getConfig().stellar;
    if (!friendbot) throw new Error("the fee payer account is not funded");
    await fetch(`${friendbot}?addr=${key.publicKey()}`);
    return await server.getAccount(key.publicKey());
  }
}

/** Submits `func` with its signed `auth` entries, the fee paid by the game. Resolves with the hash once it is sent. */
export async function sponsorInvoke(func: string, auth: string[]): Promise<string> {
  const key = feePayerKey();
  if (!key) throw new Error("the game has no fee payer configured");
  const { networkPassphrase } = getConfig().stellar;
  const server = stellarRpc();
  const raw = new TransactionBuilder(await feePayerAccount(key), { fee: BASE_FEE, networkPassphrase })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.fromXDR(func, "base64"),
        auth: auth.map((a) => xdr.SorobanAuthorizationEntry.fromXDR(a, "base64")),
      }),
    )
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(raw);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`the transfer would fail: ${sim.error.slice(0, 200)}`);
  // assembleTransaction keeps the auth entries already on the operation (the passkey's signatures)
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(key);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error("the network rejected the transaction");
  return sent.hash;
}
