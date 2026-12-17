// The player's Stellar account in the browser: Varial (formerly Freighter). It signs the sign-in request and sends Gold;
// everything else happens on the server.
import * as freighter from "@stellar/freighter-api";
import { Address, authorizeEntry, contract, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import type { PublicConfig } from "@/lib/public-config";

export type StellarNet = PublicConfig["stellar"];
export type AccountKind = "freighter";

export interface StellarAccount {
  kind: AccountKind;
  address: string;
  /** Signs a sign-in authorization entry (base64 XDR), valid until `validUntilLedger`. */
  signAuthEntry(entry: string, validUntilLedger: number): Promise<string>;
  /** Sends `amount` Gold to `to`; resolves with the transaction hash once it is submitted. */
  sendGold(to: string, amount: bigint): Promise<string>;
  disconnect(): Promise<void>;
}

const LAST_KIND = "war-of-captains:account";

export class StellarError extends Error {}

// ---------------------------------------------------------------- freighter

export async function connectFreighter(net: StellarNet): Promise<StellarAccount> {
  if (!(await freighter.isConnected()).isConnected) throw new StellarError("Varial (formerly Freighter) isn't installed in this browser.");
  const access = await freighter.requestAccess();
  if (access.error) throw new StellarError(access.error.message ?? "Varial refused the connection.");
  const network = await freighter.getNetworkDetails();
  if (network.networkPassphrase !== net.networkPassphrase) {
    throw new StellarError(`Switch Varial to ${net.network === "testnet" ? "Testnet" : "Mainnet"} and try again.`);
  }
  // an account the network has never seen can't authorize the sign-in: on testnet Friendbot opens it first
  await ensureFunded(net, access.address);
  localStorage.setItem(LAST_KIND, "freighter");
  return freighterAccount(net, access.address);
}

function freighterAccount(net: StellarNet, address: string): StellarAccount {
  return {
    kind: "freighter",
    address,
    async signAuthEntry(entry, validUntilLedger) {
      const signed = await authorizeEntry(
        xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64"),
        async (preimage) => {
          const r = await freighter.signAuthEntry(preimage.toXdr("base64"), { networkPassphrase: net.networkPassphrase, address });
          if (r.error || !r.signedAuthEntry) throw new StellarError(r.error?.message ?? "Cancelled in Varial.");
          return { signature: Uint8Array.from(atob(r.signedAuthEntry), (c) => c.charCodeAt(0)), publicKey: address };
        },
        validUntilLedger,
        net.networkPassphrase,
      );
      return signed.toXdr("base64");
    },
    async sendGold(to, amount) {
      await ensureFunded(net, address);
      const tx = await goldCall(net, "transfer", [new Address(address).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })], {
        publicKey: address,
        async signTransaction(txXdr, opts) {
          const r = await freighter.signTransaction(txXdr, { networkPassphrase: opts?.networkPassphrase ?? net.networkPassphrase, address });
          if (r.error) throw new StellarError(r.error.message ?? "Cancelled in Varial.");
          return { signedTxXdr: r.signedTxXdr, signerAddress: r.signerAddress };
        },
      });
      const sent = await tx.signAndSend();
      const hash = sent.sendTransactionResponse?.hash;
      if (!hash) throw new StellarError("The network didn't accept the transaction.");
      return hash;
    },
    async disconnect() {
      localStorage.removeItem(LAST_KIND);
    },
  };
}

/** On testnet a new classic account needs XLM to exist and pay fees: Friendbot gives it some. */
async function ensureFunded(net: StellarNet, address: string) {
  if (!net.friendbot) return;
  try {
    await new rpc.Server(net.rpcUrl).getAccount(address);
  } catch {
    await fetch(`${net.friendbot}?addr=${encodeURIComponent(address)}`).catch(() => undefined);
  }
}

// ---------------------------------------------------------------- shared

type Signer = Pick<contract.ClientOptions, "publicKey" | "signTransaction">;

function goldCall(net: StellarNet, method: string, args: xdr.ScVal[], signer: Signer = {}) {
  return contract.AssembledTransaction.build<unknown>({
    method,
    args,
    contractId: net.goldContract,
    networkPassphrase: net.networkPassphrase,
    rpcUrl: net.rpcUrl,
    parseResultXdr: (v) => scValToNative(v) as unknown,
    ...signer,
  });
}

/** The Gold an account holds on the network (0 for an account that never held any). */
export async function goldBalance(net: StellarNet, address: string): Promise<bigint> {
  const tx = await goldCall(net, "balance", [new Address(address).toScVal()]);
  const v = tx.result;
  return typeof v === "bigint" ? v : BigInt(Number(v ?? 0));
}

/** Restores the account used last time without prompting, if possible. */
export async function restoreAccount(net: StellarNet): Promise<StellarAccount | null> {
  const kind = localStorage.getItem(LAST_KIND) as AccountKind | null;
  try {
    if (kind === "freighter" && (await freighter.isAllowed()).isAllowed) {
      const a = await freighter.getAddress();
      if (a.address) return freighterAccount(net, a.address);
    }
  } catch (err) {
    console.warn("Could not restore the last account", err);
  }
  return null;
}

/** Plain words for whatever a wallet threw. */
export function stellarErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (/NotAllowedError|cancel|denied|reject/i.test(msg)) return "Cancelled: nothing was signed.";
  if (err instanceof StellarError) return msg;
  return msg ? `Something went wrong: ${msg.slice(0, 160)}` : "Something went wrong. Please try again.";
}
