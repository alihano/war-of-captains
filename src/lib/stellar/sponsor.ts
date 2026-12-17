import "server-only";
import { createHash } from "node:crypto";
import { type Account, Keypair, rpc, SorobanDataBuilder, TransactionBuilder, type xdr } from "@stellar/stellar-sdk";
import { getConfig } from "@/lib/env";
import { stellarRpc } from "@/lib/stellar/network";

/**
 * Transactions the game pays the network fee for, so a passkey captain never needs XLM: deploying their account, sending
 * their Gold to the treasury and keeping the account alive on the network. Callers build every operation themselves; nothing
 * a browser sends is ever submitted as it is.
 *
 * The fee payers are accounts of their own, not the treasury, so their sequence numbers never race its payouts. An account
 * has one transaction in a ledger at a time, so there are a few of them and a busy one is skipped for the next. Their keys
 * are derived from the treasury key (no further secret to keep), and on testnet Friendbot opens them when first needed.
 */
const FEE_PAYERS = 3;
const ATTEMPTS = 6;
/** The most we bid for a place in a ledger, in stroops (0.001 XLM); the network takes less when it isn't busy. */
const INCLUSION_FEE = "10000";

export class SponsorError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A key of the game's own for one purpose, derived from the treasury key; null without it. */
export function gameKey(purpose: string): Keypair | null {
  const secret = getConfig().stellar.treasurySecret;
  if (!secret) return null;
  return Keypair.fromRawEd25519Seed(createHash("sha256").update(`war-of-captains:${purpose}:`).update(secret).digest());
}

/** The account of one of the game's keys, opened by Friendbot the first time. */
export async function openAccount(address: string): Promise<Account> {
  const server = stellarRpc();
  const known = await server.getAccount(address).catch(() => null);
  if (known) return known;
  const { friendbot } = getConfig().stellar;
  if (!friendbot) throw new SponsorError(`the game's account ${address} is not funded`);
  // refused when another request opened it a moment ago: what counts is that it is there
  await fetch(`${friendbot}?addr=${address}`).catch(() => undefined);
  for (let i = 0; i < 10; i++) {
    const account = await server.getAccount(address).catch(() => null);
    if (account) return account;
    await sleep(1000);
  }
  throw new SponsorError(`the game's account ${address} could not be opened`);
}

/** The fee payers this process is using right now (other processes are noticed when a transaction doesn't go in). */
const inUse = new Set<number>();

async function takePayer(first: number): Promise<number> {
  for (;;) {
    for (let i = 0; i < FEE_PAYERS; i++) {
      const payer = (first + i) % FEE_PAYERS;
      if (inUse.has(payer)) continue;
      inUse.add(payer);
      return payer;
    }
    await sleep(200);
  }
}

type Outcome = "success" | "failed" | "dropped";

async function outcomeOf(hash: string): Promise<"success" | "failed" | "unknown"> {
  const { status } = await stellarRpc().getTransaction(hash);
  if (status === rpc.Api.GetTransactionStatus.SUCCESS) return "success";
  return status === rpc.Api.GetTransactionStatus.FAILED ? "failed" : "unknown";
}

/** Follows a sent transaction into a ledger, or until another one has taken its sequence number or its time is up. */
async function follow(hash: string, payer: string, sequence: bigint, expires: number): Promise<Outcome> {
  let overtaken = 0;
  for (;;) {
    await sleep(1000);
    const outcome = await outcomeOf(hash).catch(() => "unknown" as const);
    if (outcome !== "unknown") return outcome;
    const now = await stellarRpc().getAccount(payer).catch(() => null);
    if (now && BigInt(now.sequenceNumber()) >= sequence) overtaken += 1;
    // (a few looks, as the RPC's nodes don't all learn of a ledger at once)
    if (overtaken >= 4 || Date.now() > expires + 5000) return "dropped";
  }
}

/**
 * Sends `operation` with the fee paid by the game and waits until it is in a ledger; resolves with the hash. A
 * transaction the network drops is sent again from another payer. That can't do anything twice: what the operation is
 * allowed to do is signed with a nonce the network takes only once, and an account can be deployed only once.
 */
export async function sponsor(operation: xdr.Operation, footprint?: xdr.LedgerKey[]): Promise<string> {
  const server = stellarRpc();
  const { networkPassphrase } = getConfig().stellar;
  const first = Math.floor(Math.random() * FEE_PAYERS);
  const sentBefore: string[] = [];
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const payer = await takePayer(first + attempt);
    try {
      const key = gameKey(`fee-payer-${payer}`);
      if (!key) throw new SponsorError("the game has no treasury key");
      const builder = new TransactionBuilder(await openAccount(key.publicKey()), { fee: INCLUSION_FEE, networkPassphrase }).addOperation(operation).setTimeout(60);
      if (footprint) builder.setSorobanData(new SorobanDataBuilder().setReadOnly(footprint).build());
      const raw = builder.build();
      const sim = await server.simulateTransaction(raw);
      if (rpc.Api.isSimulationError(sim)) {
        // refused because an earlier try did go in after all?
        for (const hash of sentBefore) if ((await outcomeOf(hash)) === "success") return hash;
        throw new SponsorError(`the transaction would fail: ${sim.error.slice(0, 300)}`);
      }
      // (the authorization already on the operation is kept)
      const tx = rpc.assembleTransaction(raw, sim).build();
      tx.sign(key);
      const sent = await server.sendTransaction(tx);
      if (sent.status === "PENDING" || sent.status === "DUPLICATE") {
        const outcome = await follow(sent.hash, key.publicKey(), BigInt(tx.sequence), Number(tx.timeBounds?.maxTime ?? 0) * 1000);
        if (outcome === "success") return sent.hash;
        if (outcome === "failed") throw new SponsorError(`the transaction ${sent.hash} failed`);
        sentBefore.push(sent.hash);
      } else {
        // this payer has a transaction waiting elsewhere, or its sequence number moved on
        await sleep(500);
      }
    } finally {
      inUse.delete(payer);
    }
  }
  throw new SponsorError("the network is busy");
}
