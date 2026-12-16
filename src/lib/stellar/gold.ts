import "server-only";
import { Address, Keypair, nativeToScVal, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { getConfig } from "@/lib/env";
import { buildCall, stellarRpc } from "@/lib/stellar/network";

/**
 * The Gold token (contracts/gold) as the server uses it. One token is one Gold (the token has no decimals).
 *  - deposits: a `transfer` event from the captain's account to the treasury, read from the network;
 *  - withdrawals and the testnet faucet: transactions signed by the treasury key (it is also the token's minter).
 */

export const TOKEN_DECIMALS = 0;

export type DepositCheck = { status: "pending" } | { status: "bad"; reason: string } | { status: "ok"; amount: bigint; from: string };

const transferSym = xdr.ScVal.scvSymbol("transfer");

/** The Gold a transaction moved from `from` to the treasury, once it is in a ledger. */
export async function checkDeposit(txHash: string, from: string): Promise<DepositCheck> {
  const { stellar } = getConfig();
  const server = stellarRpc();
  const tx = await server.getTransaction(txHash);
  if (tx.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return { status: "pending" };
  if (tx.status === rpc.Api.GetTransactionStatus.FAILED) return { status: "bad", reason: "That transaction failed on the network." };
  const events = await server.getEvents({
    startLedger: tx.ledger,
    endLedger: tx.ledger + 1,
    filters: [{ type: "contract", contractIds: [stellar.goldContract], topics: [[transferSym.toXdr("base64"), "*", "*", "**"]] }],
    limit: 200,
  });
  let amount = 0n;
  for (const ev of events.events) {
    if (ev.txHash !== txHash) continue;
    const [, a, b] = ev.topic;
    if (!a || !b) continue;
    if (Address.fromScVal(a).toString() !== from) continue;
    if (Address.fromScVal(b).toString() !== stellar.treasuryAddress) continue;
    const v = scValToNative(ev.value) as unknown;
    const n = typeof v === "bigint" ? v : typeof v === "object" && v && "amount" in v ? (v as { amount: bigint }).amount : 0n;
    if (n > 0n) amount += BigInt(n);
  }
  if (amount <= 0n) return { status: "bad", reason: "That transaction didn't send Gold from your account to the game." };
  return { status: "ok", amount, from };
}

function treasuryKey(): Keypair | null {
  const secret = getConfig().stellar.treasurySecret;
  return secret ? Keypair.fromSecret(secret) : null;
}
export const treasuryReady = () => treasuryKey() !== null;

/** A contract call signed by the treasury, ready to send. `hash` is known before anything is broadcast. */
async function treasuryCall(fn: string, args: xdr.ScVal[]) {
  const key = treasuryKey();
  if (!key) throw new Error("no treasury key");
  const { stellar } = getConfig();
  const server = stellarRpc();
  const raw = await buildCall(key.publicKey(), stellar.goldContract, fn, args);
  const sim = await server.simulateTransaction(raw);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const tx = rpc.assembleTransaction(raw, sim).build();
  tx.sign(key);
  const xdrB64 = tx.toXDR();
  return {
    hash: Buffer.from(tx.hash()).toString("hex"),
    /** Unix seconds after which the transaction can never be included. */
    maxTime: Number(tx.timeBounds?.maxTime ?? 0),
    broadcast: async () => {
      const sent = await server.sendTransaction(TransactionBuilder.fromXDR(xdrB64, stellar.networkPassphrase));
      if (sent.status === "ERROR") throw new Error("the network rejected the transaction");
    },
  };
}

const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });

/** Pays `amount` Gold from the treasury to `to`. Overridable in tests. */
export const treasury = {
  transfer: (to: string, amount: bigint) =>
    treasuryCall("transfer", [new Address(getConfig().stellar.treasuryAddress).toScVal(), new Address(to).toScVal(), i128(amount)]),
  mint: (to: string, amount: bigint) => treasuryCall("mint", [new Address(to).toScVal(), i128(amount)]),
  async status(hash: string): Promise<"success" | "failed" | "unknown"> {
    const r = await stellarRpc().getTransaction(hash);
    if (r.status === rpc.Api.GetTransactionStatus.SUCCESS) return "success";
    if (r.status === rpc.Api.GetTransactionStatus.FAILED) return "failed";
    return "unknown";
  },
  async balance(): Promise<bigint> {
    const { stellar } = getConfig();
    const server = stellarRpc();
    const raw = await buildCall(stellar.treasuryAddress, stellar.goldContract, "balance", [new Address(stellar.treasuryAddress).toScVal()]);
    const sim = await server.simulateTransaction(raw);
    if (rpc.Api.isSimulationError(sim) || !sim.result) return 0n;
    return BigInt(scValToNative(sim.result.retval) as bigint);
  },
};
