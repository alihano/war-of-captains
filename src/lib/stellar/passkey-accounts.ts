import "server-only";
import { webcrypto } from "node:crypto";
import { Account, Address, authorizeInvocation, BASE_FEE, hash, Keypair, Operation, rpc, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { getConfig } from "@/lib/env";
import { ACCOUNT_WASM_HASH, DEFAULT_RULE, PUBLIC_KEY_BYTES, sameBytes, signerScVal, WEBAUTHN_VERIFIER } from "@/lib/shared/passkey";
import { stellarRpc } from "@/lib/stellar/network";
import { gameKey, openAccount, sponsor, SponsorError } from "@/lib/stellar/sponsor";

/**
 * Passkey captains' Stellar accounts: OpenZeppelin smart accounts whose only signer is the captain's passkey.
 *
 * An account's address follows from who deployed it and a salt, and the salt is the hash of the passkey's id. Only the game
 * can deploy from its deployer key, so the account at that address is the one it made for that passkey, and it is found
 * again from the passkey alone: no indexer, no relayer and no table to look it up in. The public key that signs is read
 * back from the account itself. (The deployer follows from the treasury key: change that key and passkey captains would
 * get new accounts.)
 */

/** Accounts made before 2026-12-17 came from Smart Account Kit's deployer, whose key is public by design. */
export const KIT_DEPLOYER = Keypair.fromRawEd25519Seed(hash(new TextEncoder().encode("openzeppelin-smart-account-kit"))).publicKey();

const LEDGERS_PER_DAY = 17_280;
/** An account's entries are kept on the network this long, and renewed when a sign-in finds less than half of it left. */
const LIFETIME = 120 * LEDGERS_PER_DAY;

export interface PasskeyAccount {
  address: string;
  publicKey: Uint8Array;
}

export const passkeysReady = () => getConfig().passkeys;

function deployerKey(): Keypair {
  const key = gameKey("passkey-deployer");
  if (!key) throw new SponsorError("the game has no treasury key");
  return key;
}

function contractPreimage(deployer: string, credentialId: Uint8Array) {
  return xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({ address: new Address(deployer).toScAddress(), salt: hash(credentialId) }),
  );
}

/** The address of the account `deployer` makes for a passkey. */
export function accountAddress(deployer: string, credentialId: Uint8Array, networkPassphrase: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(new TextEncoder().encode(networkPassphrase)),
      contractIdPreimage: contractPreimage(deployer, credentialId),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXdr()));
}

/** The passkey's account at `address`, if one is there: it must run the account code we know and hold this passkey. */
async function readAccount(address: string, credentialId: Uint8Array): Promise<PasskeyAccount | null> {
  const server = stellarRpc();
  const { treasuryAddress, networkPassphrase } = getConfig().stellar;
  const instanceKey = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(address).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const { entries } = await server.getLedgerEntries(instanceKey);
  const data = entries[0]?.val;
  if (data?.type !== "contractData" || data.contractData.val.type !== "scvContractInstance") return null;
  const { executable } = data.contractData.val.instance;
  if (executable.type !== "contractExecutableWasm" || Buffer.from(executable.wasmHash.toBytes()).toString("hex") !== ACCOUNT_WASM_HASH) return null;

  const tx = new TransactionBuilder(new Account(treasuryAddress, "0"), { fee: BASE_FEE, networkPassphrase })
    .addOperation(Operation.invokeContractFunction({ contract: address, function: "get_context_rule", args: [xdr.ScVal.scvU32(DEFAULT_RULE)] }))
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim) || !sim.result) throw new Error("the passkey account could not be read");
  const rule = sim.result.retval;
  const signers = rule.type === "scvMap" ? rule.map?.find((e) => e.key.type === "scvSymbol" && e.key.sym.toString() === "signers")?.val : undefined;
  for (const signer of signers?.type === "scvVec" ? (signers.vec ?? []) : []) {
    const [tag, verifier, key] = signer.type === "scvVec" ? (signer.vec ?? []) : [];
    if (tag?.type !== "scvSymbol" || tag.sym.toString() !== "External" || !verifier || key?.type !== "scvBytes") continue;
    if (Address.fromScVal(verifier).toString() !== WEBAUTHN_VERIFIER) continue;
    const bytes = new Uint8Array(key.bytes.toBytes());
    if (sameBytes(bytes.subarray(PUBLIC_KEY_BYTES), credentialId)) return { address, publicKey: bytes.slice(0, PUBLIC_KEY_BYTES) };
  }
  return null;
}

/** The account made for a passkey, by us or (before) by Smart Account Kit; null if it has none. */
export async function findPasskeyAccount(credentialId: Uint8Array): Promise<PasskeyAccount | null> {
  const { networkPassphrase } = getConfig().stellar;
  const [ours, kits] = await Promise.all(
    [deployerKey().publicKey(), KIT_DEPLOYER].map((deployer) => readAccount(accountAddress(deployer, credentialId, networkPassphrase), credentialId)),
  );
  return ours ?? kits ?? null;
}

export async function isPublicKey(bytes: Uint8Array): Promise<boolean> {
  if (bytes.length !== PUBLIC_KEY_BYTES || bytes[0] !== 4) return false;
  return webcrypto.subtle.importKey("raw", new Uint8Array(bytes), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]).then(
    () => true,
    () => false,
  );
}

/** Deploys the account of a new passkey and waits until it is on the network. */
export async function deployPasskeyAccount(credentialId: Uint8Array, publicKey: Uint8Array): Promise<PasskeyAccount> {
  const server = stellarRpc();
  const { networkPassphrase } = getConfig().stellar;
  const deployer = deployerKey();
  // its signature authorizes the deploy, so the network must know the account
  await openAccount(deployer.publicKey());
  const create = new xdr.CreateContractArgsV2({
    contractIdPreimage: contractPreimage(deployer.publicKey(), credentialId),
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.from(ACCOUNT_WASM_HASH, "hex")),
    // signers, policies
    constructorArgs: [xdr.ScVal.scvVec([signerScVal(publicKey, credentialId)]), xdr.ScVal.scvMap([])],
  });
  const { sequence } = await server.getLatestLedger();
  const auth = await authorizeInvocation({
    signer: deployer,
    validUntilLedgerSeq: sequence + 120,
    networkPassphrase,
    invocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(create),
      subInvocations: [],
    }),
  });
  const address = accountAddress(deployer.publicKey(), credentialId, networkPassphrase);
  let failure: unknown;
  try {
    await sponsor(Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeCreateContractV2(create), auth: [auth] }));
  } catch (err) {
    failure = err;
  }
  // the answer is on the network: the same request sent twice deploys once, and both find the account
  for (let i = 0; i < 5; i++) {
    const account = await readAccount(address, credentialId).catch(() => null);
    if (account) return account;
    if (failure) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw failure ?? new SponsorError("the new account is not visible on the network yet");
}

/**
 * Renews an account's own entries on the network when they are running out. `footprint` is what the network read to check
 * the account's signature, so it holds everything the account needs to sign.
 */
export async function keepAccountAlive(address: string, footprint: xdr.LedgerKey[]) {
  const own = footprint.filter(
    (k) =>
      k.type === "contractData" &&
      k.contractData.durability.name === xdr.ContractDataDurability.persistent.name &&
      Address.fromScAddress(k.contractData.contract).toString() === address,
  );
  if (own.length === 0) return;
  const { entries, latestLedger } = await stellarRpc().getLedgerEntries(...own);
  if (entries.every((e) => (e.liveUntilLedgerSeq ?? Infinity) - latestLedger > LIFETIME / 2)) return;
  await sponsor(Operation.extendFootprintTtl({ extendTo: LIFETIME }), own);
}
