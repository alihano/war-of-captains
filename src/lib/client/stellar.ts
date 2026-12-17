// The player's Stellar account in the browser: a smart account signed for by a passkey, or Varial (formerly Freighter).
// It signs the sign-in request and sends Gold; everything else happens on the server.
import * as freighter from "@stellar/freighter-api";
import { Address, authorizeEntry, contract, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { api, ClientApiError } from "@/lib/client/api";
import { choosePasskey, createPasskey, PasskeyError, rememberedPasskey, rememberPasskey, signWithPasskey, type RememberedPasskey } from "@/lib/client/passkey";
import type { PublicConfig } from "@/lib/public-config";
import { authDigest, fromBase64Url, withPasskeySignature } from "@/lib/shared/passkey";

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

/** What the captain is waiting for, shown while a passkey account connects. */
export type PasskeyStep = "create" | "open" | "choose" | "sign";
type OnStep = (step: PasskeyStep) => void;
type ReadyPasskey = Required<RememberedPasskey>;

/** About 5 minutes of ledgers: how long a passkey's signature for a transfer stays valid. */
const SIGNATURE_LEDGERS = 60;

/** Has the server make the account of a passkey (or give it back, if it is there already). */
async function openPasskeyAccount(p: RememberedPasskey): Promise<ReadyPasskey> {
  const { address } = await api<{ address: string }>("/api/auth/passkey/register", { json: { credentialId: p.credentialId, publicKey: p.publicKey } });
  const ready = { ...p, address };
  rememberPasskey(ready);
  return ready;
}

/** A new captain: makes a passkey on this device and a smart account for it. */
export async function createPasskeyAccount(net: StellarNet, onStep: OnStep): Promise<StellarAccount> {
  // a passkey made a moment ago whose account didn't open yet is finished, not left behind for a second one
  let passkey = rememberedPasskey();
  if (!passkey || passkey.address) {
    onStep("create");
    passkey = await createPasskey();
    rememberPasskey(passkey);
  }
  onStep("open");
  return passkeyAccount(net, await openPasskeyAccount(passkey), onStep);
}

/** Signs in with the passkey used last here, or with `another` one the captain chooses from their device. */
export async function connectPasskeyAccount(net: StellarNet, another: boolean, onStep: OnStep): Promise<StellarAccount> {
  let passkey = rememberedPasskey();
  if (another || !passkey) {
    onStep("choose");
    const credentialId = await choosePasskey();
    if (passkey?.credentialId !== credentialId) {
      onStep("open");
      const found = await api<{ address: string; publicKey: string }>("/api/auth/passkey/lookup", { json: { credentialId } });
      passkey = { credentialId, publicKey: found.publicKey, address: found.address };
      rememberPasskey(passkey);
    }
  }
  if (!passkey.address) onStep("open");
  const ready = passkey.address ? { ...passkey, address: passkey.address } : await openPasskeyAccount(passkey);
  return passkeyAccount(net, ready, onStep);
}

function passkeyAccount(net: StellarNet, passkey: ReadyPasskey, onStep: OnStep = () => undefined): StellarAccount {
  const { address } = passkey;
  localStorage.setItem(LAST_KIND, "passkey");
  async function sign(entry: xdr.SorobanAuthorizationEntry, validUntilLedger: number): Promise<string> {
    const digest = authDigest(entry, validUntilLedger, net.networkPassphrase, address);
    onStep("sign");
    const assertion = await signWithPasskey(passkey.credentialId, digest);
    const signer = { publicKey: fromBase64Url(passkey.publicKey), credentialId: fromBase64Url(passkey.credentialId) };
    return withPasskeySignature(entry, validUntilLedger, signer, assertion).toXdr("base64");
  }
  return {
    kind: "passkey",
    address,
    signAuthEntry: (entry, validUntilLedger) => sign(xdr.SorobanAuthorizationEntry.fromXdr(entry, "base64"), validUntilLedger),
    async sendGold(to, amount) {
      // the network says what the account must authorize; the game's server sends the signed call and pays its fee
      const tx = await goldCall(net, "transfer", [new Address(address).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })]);
      const [entry] = tx.simulationData.result.auth;
      if (!entry || !tx.simulation) throw new StellarError("The network didn't accept the transaction.");
      const authEntry = await sign(entry, tx.simulation.latestLedger + SIGNATURE_LEDGERS);
      const sent = await api<{ txHash: string }>("/api/game/deposit/passkey", { json: { amount: amount.toString(), authEntry } });
      return sent.txHash;
    },
    async disconnect() {
      localStorage.removeItem(LAST_KIND);
    },
  };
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
    if (kind === "passkey") {
      const passkey = rememberedPasskey();
      if (passkey?.address) return passkeyAccount(net, { ...passkey, address: passkey.address });
    }
  } catch (err) {
    console.warn("Could not restore the last account", err);
  }
  return null;
}

/** Plain words for whatever a wallet threw. */
export function stellarErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  if (err instanceof PasskeyError || err instanceof ClientApiError) return msg;
  if (/NotAllowedError|cancel|denied|reject/i.test(msg)) return "Cancelled: nothing was signed.";
  if (err instanceof StellarError) return msg;
  return msg ? `Something went wrong: ${msg.slice(0, 160)}` : "Something went wrong. Please try again.";
}
