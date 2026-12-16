import { Address, authorizeEntry, authorizeInvocation, Keypair, Networks, xdr } from "@stellar/stellar-sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The network is not reached in tests: the contract call is "built" locally, and simulation answers what each test sets.
const net = vi.hoisted(() => ({
  lastCall: null as null | { contract: string; fn: string; args: unknown[] },
  enforce: "ok" as "ok" | "reject",
}));
vi.mock("@/lib/stellar/network", () => ({
  buildCall: vi.fn(async (_source: string, contract: string, fn: string, args: unknown[], auth: unknown[] = []) => {
    net.lastCall = { contract, fn, args };
    return { auth };
  }),
  stellarRpc: () => ({
    simulateTransaction: vi.fn(async (tx: { auth: unknown[] }, _r: unknown, mode?: string) => {
      if (mode === "enforce") return net.enforce === "ok" ? { latestLedger: 100, result: { auth: [] } } : { latestLedger: 100, error: "HostError: auth" };
      return { latestLedger: 100, result: { auth: [await requestFor(net.lastCall!)] } };
    }),
  }),
}));

import { POST as challengePOST } from "@/app/api/auth/stellar/challenge/route";
import { POST as verifyPOST } from "@/app/api/auth/stellar/verify/route";
import { POST as joinPOST } from "@/app/api/game/join/route";
import { getDb } from "@/lib/db/prisma";
import { TestBrowser } from "../helpers/client";
import { resetDb } from "../helpers/db";

const WEB_AUTH = "CBB3OF2GY52KOUM54WRLB2FHOEHTKXCM37RRYSTCH56N3L57TP5I26AP";
const GOLD = "CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5";

const invocation = (contract: string, fn: string, args: xdr.ScVal[]) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: fn, args }),
    ),
    subInvocations: [],
  });

/** The authorization request simulation would hand out for a call: unsigned (an empty signature the player replaces). */
async function requestFor(call: { contract: string; fn: string; args: unknown[] }) {
  const args = call.args as xdr.ScVal[];
  const who = Address.fromScVal(args[0]!).toString();
  return authorizeInvocation({
    signer: async () => ({ signatureScVal: xdr.ScVal.scvVoid(), address: who }),
    publicKey: who,
    validUntilLedgerSeq: 160,
    invocation: invocation(call.contract, call.fn, args),
    networkPassphrase: Networks.TESTNET,
  });
}

async function challenge(browser: TestBrowser, address: string) {
  const r = await browser.json(challengePOST, "POST", "/api/auth/stellar/challenge", { json: { address } });
  expect(r.status).toBe(200);
  return r.body.challenge as { authEntry: string; validUntilLedger: number; networkPassphrase: string };
}

async function sign(c: { authEntry: string; validUntilLedger: number; networkPassphrase: string }, key: Keypair) {
  const signed = await authorizeEntry(xdr.SorobanAuthorizationEntry.fromXdr(c.authEntry, "base64"), key, c.validUntilLedger, c.networkPassphrase);
  return signed.toXdr("base64");
}

const verify = (browser: TestBrowser, authEntry: string) => browser.json(verifyPOST, "POST", "/api/auth/stellar/verify", { json: { authEntry } });

describe("signing in with a Stellar account", () => {
  beforeEach(async () => {
    await resetDb();
    net.enforce = "ok";
  });

  it("challenges, verifies the signed request, and a captain can join", async () => {
    const key = Keypair.random();
    const browser = new TestBrowser();
    const c = await challenge(browser, key.publicKey());
    expect(c.networkPassphrase).toBe(Networks.TESTNET);
    expect(c.validUntilLedger).toBe(160);

    const v = await verify(browser, await sign(c, key));
    expect(v.status).toBe(200);
    expect(v.body.status).toBe("verified");
    expect(v.body.session.wallet.address).toBe(key.publicKey());
    expect(v.body.session.captain).toBeNull();

    const j = await browser.json(joinPOST, "POST", "/api/game/join");
    expect(j.status).toBe(200);
    expect(j.body.created).toBe(true);
    const user = await getDb().user.findUniqueOrThrow({ where: { walletAddress: key.publicKey() } });
    expect(j.body.session.captain).toEqual({ id: user.id, name: user.name });

    // the same account signing in again on another browser logs straight into its captain
    const other = new TestBrowser();
    const again = await verify(other, await sign(await challenge(other, key.publicKey()), key));
    expect(again.body.status).toBe("logged_in");
    expect(again.body.session.captain.id).toBe(user.id);
  });

  it("refuses a replayed, foreign or rejected signature", async () => {
    const key = Keypair.random();
    const browser = new TestBrowser();
    const signed = await sign(await challenge(browser, key.publicKey()), key);
    expect((await verify(browser, signed)).status).toBe(200);
    // replay
    expect((await verify(browser, signed)).body.error.code).toBe("signin_nonce_used");

    // another session can't use this session's challenge
    const a = new TestBrowser();
    const forA = await sign(await challenge(a, key.publicKey()), key);
    const b = new TestBrowser();
    await challenge(b, Keypair.random().publicKey());
    expect((await verify(b, forA)).body.error.code).toBe("signin_nonce_invalid");

    // a request for some other contract call is not a sign-in
    const transfer = await authorizeInvocation({
      signer: key,
      validUntilLedgerSeq: 160,
      invocation: invocation(GOLD, "transfer", [new Address(key.publicKey()).toScVal(), new Address(WEB_AUTH).toScVal(), xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: 0n, lo: 1n }))]),
      networkPassphrase: Networks.TESTNET,
    });
    expect((await verify(a, transfer.toXdr("base64"))).body.error.code).toBe("signin_malformed");

    // the network rejects the signature
    net.enforce = "reject";
    const c = new TestBrowser();
    const bad = await verify(c, await sign(await challenge(c, key.publicKey()), key));
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("signin_bad_signature");
  });

  it("only accepts Stellar addresses", async () => {
    const r = await new TestBrowser().json(challengePOST, "POST", "/api/auth/stellar/challenge", { json: { address: "0x0000000000000000000000000000000000000001" } });
    expect(r.status).toBe(400);
  });

  it("a banned captain can't sign in", async () => {
    const key = Keypair.random();
    const first = new TestBrowser();
    await verify(first, await sign(await challenge(first, key.publicKey()), key));
    await first.json(joinPOST, "POST", "/api/game/join");
    await getDb().user.update({ where: { walletAddress: key.publicKey() }, data: { isBanned: true } });
    const next = new TestBrowser();
    const r = await verify(next, await sign(await challenge(next, key.publicKey()), key));
    expect(r.status).toBe(403);
  });
});
