// Deploys a private copy of the game's contracts on Stellar Testnet, from the WASM the project already uploaded,
// so anyone can run the full game (faucet and withdrawals included) without Rust, the Stellar CLI or our keys.
//
// The new key is a throwaway testnet key, funded by Friendbot. It owns the Gold token, is its minter and acts as
// the game's treasury. It has no value and must never be used on mainnet.
import { randomBytes } from "node:crypto";
import { Address, BASE_FEE, Keypair, nativeToScVal, Networks, Operation, rpc, scValToNative, TransactionBuilder } from "@stellar/stellar-sdk";

const RPC_URL = "https://soroban-testnet.stellar.org";
const FRIENDBOT = "https://friendbot.stellar.org";

/** WASM hashes of contracts/gold and contracts/web-auth as deployed by scripts/deploy.sh (see README → "On Stellar"). */
export const WASM = {
  gold: "cb9a790c909be4a86b82dda77970b22abf032e0b9455d21aa02878f474a55e8e",
  webAuth: "76f99414ce7dd91d6a6a684a2bdf7b4fe4f0c494857da1b17a3735bf59db9886",
};

async function submit(server, key, op) {
  const account = await server.getAccount(key.publicKey());
  const raw = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(60).build();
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
  const key = Keypair.random();
  const owner = new Address(key.publicKey());

  log("Funding a throwaway testnet account with Friendbot…");
  const res = await fetch(`${FRIENDBOT}/?addr=${key.publicKey()}`);
  if (!res.ok) throw new Error(`Friendbot answered ${res.status}`);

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
