import { Account, Address, authorizeInvocation, Keypair, Networks, scValToNative, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for the network: the accounts deployed on it, and what becomes of each transaction sent to it.
const net = vi.hoisted(() => ({
  accounts: new Map<string, unknown>(),
  sequences: new Map<string, bigint>(),
  sent: [] as string[],
  fate: [] as ("success" | "failed" | "dropped" | "busy")[],
  outcomes: new Map<string, string>(),
  onSuccess: (_xdr: string) => {},
}));
vi.mock("@/lib/stellar/network", () => ({
  stellarRpc: () => ({
    getLatestLedger: async () => ({ sequence: 1000 }),
    getAccount: async (id: string) => new Account(id, String(net.sequences.get(id) ?? 5n)),
    getLedgerEntries: async (key: xdr.LedgerKey) => {
      const id = key.type === "contractData" ? Address.fromScAddress(key.contractData.contract).toString() : "";
      if (!net.accounts.has(id)) return { entries: [], latestLedger: 1000 };
      const executable = { type: "contractExecutableWasm", wasmHash: { toBytes: () => Buffer.from(ACCOUNT_WASM_HASH, "hex") } };
      return { entries: [{ val: { type: "contractData", contractData: { val: { type: "scvContractInstance", instance: { executable } } } } }], latestLedger: 1000 };
    },
    simulateTransaction: async (tx: { operations: { func: xdr.HostFunction }[] }) => {
      const fn = tx.operations[0]!.func;
      const reading = fn.type === "hostFunctionTypeInvokeContract" && fn.invokeContract.functionName.toString() === "get_context_rule";
      const id = reading ? Address.fromScAddress(fn.invokeContract.contractAddress).toString() : "";
      const retval = reading ? xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signers"), val: xdr.ScVal.scvVec([net.accounts.get(id) as xdr.ScVal]) })]) : xdr.ScVal.scvVoid();
      return { _parsed: true, id: "1", latestLedger: 1000, minResourceFee: "100", events: [], transactionData: new SorobanDataBuilder(), result: { auth: [], retval } };
    },
    sendTransaction: async (tx: { toXdr(): string; hash(): Uint8Array; source: string; sequence: string }) => {
      const hash = Buffer.from(tx.hash()).toString("hex");
      const fate = net.fate.shift() ?? "success";
      if (fate === "busy") return { status: "TRY_AGAIN_LATER", hash };
      net.sent.push(tx.toXdr());
      net.sequences.set(tx.source, BigInt(tx.sequence));
      net.outcomes.set(hash, fate === "success" ? "SUCCESS" : fate === "failed" ? "FAILED" : "NOT_FOUND");
      if (fate === "success") net.onSuccess(tx.toXdr());
      return { status: "PENDING", hash };
    },
    getTransaction: async (hash: string) => ({ status: net.outcomes.get(hash) ?? "NOT_FOUND" }),
  }),
  buildCall: vi.fn(),
}));

import { POST as lookupPOST } from "@/app/api/auth/passkey/lookup/route";
import { POST as registerPOST } from "@/app/api/auth/passkey/register/route";
import { POST as depositPOST } from "@/app/api/game/deposit/passkey/route";
import { resetConfigForTests } from "@/lib/env";
import { ACCOUNT_WASM_HASH, signerScVal, toBase64Url } from "@/lib/shared/passkey";
import { accountAddress, KIT_DEPLOYER } from "@/lib/stellar/passkey-accounts";
import { gameKey } from "@/lib/stellar/sponsor";
import { captain } from "../helpers/account";
import { TestBrowser } from "../helpers/client";
import { resetDb } from "../helpers/db";
import { SoftPasskey } from "../helpers/passkey";

const register = (b: TestBrowser, p: SoftPasskey, publicKey = p.publicKey) =>
  b.json(registerPOST, "POST", "/api/auth/passkey/register", { json: { credentialId: toBase64Url(p.credentialId), publicKey: toBase64Url(publicKey) } });
const lookup = (b: TestBrowser, p: SoftPasskey) => b.json(lookupPOST, "POST", "/api/auth/passkey/lookup", { json: { credentialId: toBase64Url(p.credentialId) } });
const ourAddress = (p: SoftPasskey) => accountAddress(gameKey("passkey-deployer")!.publicKey(), p.credentialId, Networks.TESTNET);
const sources = () => net.sent.map((x) => (TransactionBuilder.fromXdr(x, Networks.TESTNET) as { source: string }).source);

beforeEach(async () => {
  await resetDb();
  process.env.STELLAR_TREASURY_SECRET = Keypair.random().secret();
  resetConfigForTests();
  net.accounts.clear();
  net.sequences.clear();
  net.sent.length = 0;
  net.fate.length = 0;
  net.outcomes.clear();
  net.onSuccess = () => undefined;
});

describe("passkey accounts on the server", () => {
  it("opens an account for a new passkey once, and finds it again from the passkey", async () => {
    const p = new SoftPasskey();
    const b = new TestBrowser();
    expect((await lookup(b, p)).body.error.code).toBe("passkey_unknown");

    net.onSuccess = () => void net.accounts.set(ourAddress(p), signerScVal(p.publicKey, p.credentialId));
    const made = await register(b, p);
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ address: ourAddress(p), publicKey: toBase64Url(p.publicKey) });
    // asking again (the first answer got lost) deploys nothing more
    expect((await register(b, p)).body.address).toBe(made.body.address);
    expect(net.sent).toHaveLength(1);
    expect((await lookup(new TestBrowser(), p)).body).toMatchObject({ address: made.body.address, publicKey: toBase64Url(p.publicKey) });
  });

  it("gives captains from before their old account back", async () => {
    const p = new SoftPasskey();
    const old = accountAddress(KIT_DEPLOYER, p.credentialId, Networks.TESTNET);
    net.accounts.set(old, signerScVal(p.publicKey, p.credentialId));
    expect((await lookup(new TestBrowser(), p)).body.address).toBe(old);
  });

  it("refuses a passkey id that belongs to another key, a key that is no key, and everything without the treasury key", async () => {
    const p = new SoftPasskey();
    net.accounts.set(ourAddress(p), signerScVal(p.publicKey, p.credentialId));
    expect((await register(new TestBrowser(), p, new SoftPasskey().publicKey)).body.error.code).toBe("passkey_taken");
    const offCurve = new Uint8Array(65).fill(7);
    offCurve[0] = 4;
    expect((await register(new TestBrowser(), new SoftPasskey(), offCurve)).body.error.code).toBe("passkey_invalid");
    delete process.env.STELLAR_TREASURY_SECRET;
    resetConfigForTests();
    expect((await register(new TestBrowser(), p)).body.error.code).toBe("passkeys_off");
    expect((await lookup(new TestBrowser(), p)).body.error.code).toBe("passkeys_off");
    expect(net.sent).toHaveLength(0);
  });

  it("no new accounts while sign-ups are paused, but captains can still come back", async () => {
    process.env.SIGNUPS_PAUSED = "true";
    resetConfigForTests();
    const p = new SoftPasskey();
    expect((await register(new TestBrowser(), p)).body.error.code).toBe("signups_paused");
    net.accounts.set(ourAddress(p), signerScVal(p.publicKey, p.credentialId));
    expect((await lookup(new TestBrowser(), p)).status).toBe(200);
  });

  it("sends a transaction the network dropped, or was too busy for, again from another payer", async () => {
    const p = new SoftPasskey();
    net.fate = ["busy", "dropped", "success"];
    net.onSuccess = () => void net.accounts.set(ourAddress(p), signerScVal(p.publicKey, p.credentialId));
    expect((await register(new TestBrowser(), p)).status).toBe(200);
    expect(new Set(sources()).size).toBe(2);
  });
});

describe("a passkey captain's deposit", () => {
  const treasury = "GC2CAHAXY3AN2XP74W3DQTJYWOBK2ICH6LTWVVXZG7XQDMNPHRJVQVCP";
  const gold = "CAWAFVV3URQ5NMV4VLOT3EOZE7OPLLKAC4OS5COINL6GWTYDNPGGMQMK";
  const someEntry = async (address: string) =>
    (
      await authorizeInvocation({
        signer: async () => ({ signatureScVal: xdr.ScVal.scvVoid(), address }),
        publicKey: address,
        validUntilLedgerSeq: 1,
        invocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({ contractAddress: new Address(gold).toScAddress(), functionName: "burn", args: [] }),
          ),
          subInvocations: [],
        }),
        networkPassphrase: Networks.TESTNET,
      })
    ).toXdr("base64");
  const deposit = (b: TestBrowser, json: unknown) => b.json(depositPOST, "POST", "/api/game/deposit/passkey", { json });

  it("is always the captain's own Gold to the treasury, whatever the browser signed", async () => {
    const address = ourAddress(new SoftPasskey());
    const { browser } = await captain(address);
    const res = await deposit(browser, { amount: "1234", authEntry: await someEntry(address) });
    expect(res.status).toBe(200);
    expect(res.body.txHash).toMatch(/^[0-9a-f]{64}$/);
    const [op] = (TransactionBuilder.fromXdr(net.sent[0]!, Networks.TESTNET) as unknown as { operations: { func: xdr.HostFunction }[] }).operations;
    if (op!.func.type !== "hostFunctionTypeInvokeContract") throw new Error(op!.func.type);
    const call = op!.func.invokeContract;
    expect(Address.fromScAddress(call.contractAddress).toString()).toBe(gold);
    expect(call.functionName.toString()).toBe("transfer");
    expect(call.args.map((a) => scValToNative(a) as unknown)).toEqual([address, treasury, 1234n]);
  });

  it("needs a signed-in passkey captain and a sane amount, and says so when the network refuses", async () => {
    const address = ourAddress(new SoftPasskey());
    const entry = await someEntry(address);
    expect((await deposit(new TestBrowser(), { amount: "1", authEntry: entry })).status).toBe(401);
    expect((await deposit((await captain()).browser, { amount: "1", authEntry: entry })).body.error.code).toBe("not_a_passkey");
    const { browser } = await captain(address);
    for (const amount of ["0", "-5", "1.5", "", "1e9", "9".repeat(30)]) expect((await deposit(browser, { amount, authEntry: entry })).status, amount).toBe(400);
    expect((await deposit(browser, { amount: "1", authEntry: "A".repeat(80) })).body.error.code).toBe("deposit_malformed");
    net.fate = ["failed"];
    expect((await deposit(browser, { amount: "1", authEntry: entry })).body.error.code).toBe("deposit_not_sent");
  });
});
