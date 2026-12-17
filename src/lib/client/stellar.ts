// The player's Stellar account in the browser: a passkey smart account (no extension, no seed phrase, fees paid by the
// relayer) or Varial. It signs the sign-in request and sends Gold; everything else happens on the server.
import * as freighter from "@stellar/freighter-api";
import { Address, authorizeEntry, contract, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { IndexedDBStorage, SmartAccountKit, type IndexedWalletCandidate } from "smart-account-kit";
import type { PublicConfig } from "@/lib/public-config";

export type StellarNet = PublicConfig["stellar"];
export type AccountKind = "passkey" | "freighter";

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

// ---------------------------------------------------------------- passkey

let kit: SmartAccountKit | null = null;
function passkeyKit(net: StellarNet): SmartAccountKit {
  kit ??= new SmartAccountKit({
    rpcUrl: net.rpcUrl,
    networkPassphrase: net.networkPassphrase,
    accountWasmHash: net.accountWasmHash,
    webauthnVerifierAddress: net.webauthnVerifier,
    // the public relayer only answers listed origins, so the kit goes through our own server (api/stellar/relay)
    relayerUrl: `${window.location.origin}/api/stellar/relay`,
    rpName: "War of Captains",
    storage: new IndexedDBStorage(),
  });
  tolerateIncompleteIndex(kit);
  return kit;
}

/**
 * The testnet smart-account indexer sometimes flags a lookup as incomplete (its own "reducer_errors") although it
 * returns the account's whole birth record, and the kit then refuses to sign in. One account for the passkey, born
 * at a ledger the indexer has seen, is taken as found: the kit still checks that birth on chain itself (the creation
 * transaction, our deployer, the salt from the passkey's id, the passkey as the account's signer) before it connects.
 */
function tolerateIncompleteIndex(k: SmartAccountKit) {
  const indexer = k.indexer;
  if (!indexer) return;
  const lookup = indexer.lookupWalletCandidates.bind(indexer);
  indexer.lookupWalletCandidates = async (credentialId) => {
    const found = await lookup(credentialId);
    if (found.complete) return found;
    const [only, ...more] = found.candidates;
    if (!only || more.length || !whole(only) || only.collision || only.creationLedger > found.indexedThroughLedger) return found;
    return { schema: 2, complete: true, indexedThroughLedger: found.indexedThroughLedger, candidates: [only] };
  };
}

/** A candidate with its whole birth record (the kit drops any the indexer itself marks incomplete). */
function whole(c: Partial<IndexedWalletCandidate>): c is IndexedWalletCandidate {
  return (
    typeof c.contractId === "string" &&
    typeof c.birthWasmHash === "string" &&
    typeof c.creationTransactionHash === "string" &&
    typeof c.creationLedger === "number" &&
    typeof c.currentWasmHash === "string" &&
    typeof c.derivedAddress === "boolean" &&
    typeof c.collision === "boolean"
  );
}

function passkeyAccount(net: StellarNet, k: SmartAccountKit): StellarAccount {
  const address = k.contractId;
  if (!address) throw new StellarError("The passkey account isn't connected.");
  return {
    kind: "passkey",
    address,
    async signAuthEntry(entry, validUntilLedger) {
      // the kit signs only for the context rules the caller names: the passkey's own rule (0, the default rule the
      // account was deployed with, unless the stored credential says otherwise)
      const credential = (await k.credentials.getAll().catch(() => [])).find((c) => c.credentialId === k.credentialId);
      return k.signAuthEntry(entry, { expiration: validUntilLedger, contextRuleIds: [credential?.contextRuleId ?? 0] });
    },
    async sendGold(to, amount) {
      // a smart account can't be a transaction's source: the call is simulated from a placeholder and the relayer pays
      const tx = await goldCall(net, "transfer", [new Address(address).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })]);
      const result = await k.signAndSubmit(tx);
      if (!result.success) throw new StellarError(result.error.message);
      return result.hash;
    },
    async disconnect() {
      await k.disconnect();
      localStorage.removeItem(LAST_KIND);
    },
  };
}

/** Creates a passkey on this device and deploys a smart account for it. */
export async function createPasskeyAccount(net: StellarNet, name: string): Promise<StellarAccount> {
  const k = passkeyKit(net);
  // no XLM funding: the relayer pays the fees, and the account only ever holds Gold
  const created = await k.createWallet("War of Captains", name, { autoSubmit: true });
  if (created.submitResult && !created.submitResult.success) throw new StellarError(created.submitResult.error.message);
  if (!k.isConnected) await k.connectWallet({ contractId: created.contractId, credentialId: created.credentialId });
  localStorage.setItem(LAST_KIND, "passkey");
  return passkeyAccount(net, k);
}

/** Signs in with a passkey made before (on this device or synced to it). */
export async function connectPasskeyAccount(net: StellarNet): Promise<StellarAccount> {
  const k = passkeyKit(net);
  try {
    await k.connectWallet({ prompt: true });
  } catch (err) {
    // a passkey made on this device whose account never reached the chain (say the relayer failed): deploy it now
    const message = err instanceof Error ? err.message : "";
    const stuck = (await k.credentials.getPending().catch(() => [])).find((c) => message.includes(c.credentialId));
    if (!stuck) throw err;
    const deployed = await k.credentials.deploy(stuck.credentialId, { autoSubmit: true });
    if (deployed.submitResult && !deployed.submitResult.success) throw new StellarError(deployed.submitResult.error.message);
    if (!k.isConnected) await k.connectWallet({ contractId: deployed.contractId, credentialId: stuck.credentialId });
  }
  localStorage.setItem(LAST_KIND, "passkey");
  return passkeyAccount(net, k);
}

// ---------------------------------------------------------------- freighter

export async function connectFreighter(net: StellarNet): Promise<StellarAccount> {
  if (!(await freighter.isConnected()).isConnected) throw new StellarError("Varial (formerly Freighter) isn't installed in this browser.");
  const access = await freighter.requestAccess();
  if (access.error) throw new StellarError(access.error.message ?? "Varial refused the connection.");
  const network = await freighter.getNetworkDetails();
  if (network.networkPassphrase !== net.networkPassphrase) {
    throw new StellarError(`Switch Varial to ${net.network === "testnet" ? "Testnet" : "Mainnet"} and try again.`);
  }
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

/** On testnet a new classic account needs XLM for fees: Friendbot gives it some. */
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
    if (kind === "passkey") {
      const k = passkeyKit(net);
      const restored = await k.connectWallet();
      if (restored && k.contractId) return passkeyAccount(net, k);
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
