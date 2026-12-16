// Keeps the game's testnet contracts live: extends the time to live (TTL) of both contracts' WASM and of each
// contract instance, so they are not archived. Anyone can do this, no key of ours is needed: the fees are paid by a
// throwaway Friendbot-funded key.
//
//   npm run keep-alive                      the project's shared contracts (README → "On Stellar")
//   npm run keep-alive -- C... C...         other contract ids, e.g. the copy `npm run demo` deployed
import { Contract, Operation, rpc, SorobanDataBuilder } from "@stellar/stellar-sdk";
import { fundedKey, RPC_URL, submit, WASM, wasmKey } from "./lib/testnet-deploy.mjs";

const SHARED = ["CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK", "CBSEF6TLSEN4BSPEXAMKNEEKU3AOBETQJC4ZDOEBRJLLNCGWNJUGQNK3"];
const contracts = process.argv.slice(2).length > 0 ? process.argv.slice(2) : SHARED;

// Ledgers close about every 5 s on testnet: about 115 days. Capped by the network's maximum entry TTL.
const EXTEND_TO = 2_000_000;


const server = new rpc.Server(RPC_URL);
const labels = ["gold WASM", "web_auth WASM", ...contracts];
const keys = [wasmKey(WASM.gold), wasmKey(WASM.webAuth), ...contracts.map((id) => new Contract(id).getFootprint())];
const key = await fundedKey();

const { hash } = await submit(
  server,
  key,
  Operation.extendFootprintTtl({ extendTo: EXTEND_TO }),
  new SorobanDataBuilder().setReadOnly(keys).build(),
);
const { sequence: latestLedger } = await server.getLatestLedger();
const days = (until) => Math.floor(((until - latestLedger) * 5) / 86_400);
console.log(`Extended in https://stellar.expert/explorer/testnet/tx/${hash}`);
for (const [i, k] of keys.entries()) {
  const { entries } = await server.getLedgerEntries(k);
  const until = entries[0]?.liveUntilLedgerSeq;
  console.log(`  ${labels[i]}: ${until ? `live until ledger ${until} (~${days(until)} days)` : "not found"}`);
}
