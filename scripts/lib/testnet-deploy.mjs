// Deploys a private copy of the game's contracts on Stellar Testnet, from the WASM the project already uploaded,
// so anyone can run the full game (faucet and withdrawals included) without Rust, the Stellar CLI or our keys.
// If the WASM is no longer on chain (a testnet reset), it is uploaded first from contracts/wasm/, the same bytes.
//
// The new key is a throwaway testnet key, funded by Friendbot. It owns the Gold token, is its minter and acts as
// the game's treasury. It has no value and must never be used on mainnet.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Address, BASE_FEE, Keypair, nativeToScVal, Networks, Operation, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";

export const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";
const WASM_DIR = path.resolve(import.meta.dirname, "../../contracts/wasm");

/** WASM hashes of contracts/gold and contracts/web-auth as deployed by scripts/deploy.sh (see README → "On Stellar"). */
export const WASM = {
  gold: "cb9a790c909be4a86b82dda77970b22abf032e0b9455d21aa02878f474a55e8e",
  webAuth: "76f99414ce7dd91d6a6a684a2bdf7b4fe4f0c494857da1b17a3735bf59db9886",
};

/** The file in contracts/wasm/ holding each contract's WASM (fetched from chain, sha256 = the hash above). */
export const WASM_FILES = { gold: "gold.wasm", webAuth: "web_auth.wasm" };

/** Funds a new throwaway testnet key with Friendbot. */
export async function fundedKey() {
  const key = Keypair.random();
  const res = await fetch(`${FRIENDBOT}/?addr=${key.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot answered ${res.status}`);
  return key;
}

export function wasmKey(hash) {
  return xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, "hex") }));
}

/** Uploads a contract's WASM from contracts/wasm/ unless the network already holds it. */
async function ensureWasm(server, key, name, log) {
  const hash = WASM[name];
  const { entries, latestLedger } = await server.getLedgerEntries(wasmKey(hash));
  if (entries.length > 0 && entries[0].liveUntilLedgerSeq >= latestLedger) return;
  const code = fs.readFileSync(path.join(WASM_DIR, WASM_FILES[name]));
  if (createHash("sha256").update(code).digest("hex") !== hash) throw new Error(`contracts/wasm/${WASM_FILES[name]} does not match ${hash}`);
  log(`The ${name} WASM is not live on testnet; uploading it from contracts/wasm/…`);
  await submit(server, key, Operation.uploadContractWasm({ wasm: code }));
}

export async function submit(server, key, op, sorobanData) {
  const account = await server.getAccount(key.publicKey());
  const builder = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(60);
  if (sorobanData) builder.setSorobanData(sorobanData);
  const raw = builder.build();
  const tx = await server.prepareTransaction(raw);
  tx.sign(key);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") throw new Error(`the network rejected the transaction ${sent.hash}`);
  const done = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`transaction ${sent.hash} ended as ${done.status}`);
  return { hash: sent.hash, result: done.returnValue };
}

async function deploy(server, key, wasmHash, constructorArgs) {
  const { hash, result } = await submit(
    server,
    key,
    Operation.createCustomContract({
      address: new Address(key.publicKey()),
      wasmHash: Buffer.from(wasmHash, "hex"),
      salt: randomBytes(32),
      ...(constructorArgs ? { constructorArgs } : {}),
    }),
  );
  return { id: scValToNative(result), hash };
}

/**
 * @param {(msg: string) => void} log
 * @returns {Promise<{ gold: string, webAuth: string, treasury: string, secret: string, txs: Record<string, string> }>}
 */
export async function deployTestnetCopy(log = () => {}) {
  const server = new rpc.Server(RPC_URL);
  log("Funding a throwaway testnet account with Friendbot…");
  const key = await fundedKey();
  const owner = new Address(key.publicKey());

  await ensureWasm(server, key, "gold", log);
  await ensureWasm(server, key, "webAuth", log);

  log("Deploying the Gold token…");
  const gold = await deploy(server, key, WASM.gold, [
    owner.toScVal(),
    nativeToScVal("War of Captains Gold", { type: "string" }),
    nativeToScVal("GOLD", { type: "string" }),
  ]);
  log("Making the treasury the token's minter…");
  const minter = await submit(
    server,
    key,
    Operation.invokeContractFunction({ contract: gold.id, function: "set_minter", args: [owner.toScVal()] }),
  );
  log("Deploying the sign-in contract…");
  const webAuth = await deploy(server, key, WASM.webAuth);

  return {
    gold: gold.id,
    webAuth: webAuth.id,
    treasury: key.publicKey(),
    secret: key.secret(),
    txs: { gold: gold.hash, setMinter: minter.hash, webAuth: webAuth.hash },
  };
}
