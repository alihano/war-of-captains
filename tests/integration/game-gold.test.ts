import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as faucetPOST } from "@/app/api/game/faucet/route";
import { POST as islandPOST } from "@/app/api/game/island/route";
import { GET as withdrawGET, POST as withdrawPOST } from "@/app/api/game/withdraw/route";
import { getDb } from "@/lib/db/prisma";
import { resetConfigForTests } from "@/lib/env";
import { processWithdrawals, reviewWithdrawal } from "@/lib/game/withdrawals";
import { treasury } from "@/lib/stellar/gold";
import { captain } from "../helpers/account";
import type { TestBrowser } from "../helpers/client";
import { resetDb } from "../helpers/db";

const act = (b: TestBrowser, action: Record<string, unknown>) => b.json(islandPOST, "POST", "/api/game/island", { json: { action } });
// (the route also starts the queue in the background: let that run finish before the test works the queue itself)
const withdraw = async (b: TestBrowser, gold: number) => {
  const r = await b.json(withdrawPOST, "POST", "/api/game/withdraw", { json: { gold } });
  await new Promise((res) => setTimeout(res, 100));
  return r;
};

// the network is not touched: the treasury's transactions are recorded here
const sent: { fn: "transfer" | "mint"; to: string; amount: bigint; hash: string }[] = [];
const net = { status: "success" as "success" | "failed" | "unknown", balance: 10n ** 12n, maxTime: 0 };
const real = { ...treasury };
const fakeTx = (fn: "transfer" | "mint", to: string, amount: bigint) => {
  const hash = (sent.length + 1).toString(16).padStart(64, "0");
  return Promise.resolve({ hash, maxTime: net.maxTime, broadcast: async () => void sent.push({ fn, to, amount, hash }) });
};
treasury.transfer = (to, amount) => fakeTx("transfer", to, amount);
treasury.mint = (to, amount) => fakeTx("mint", to, amount);
treasury.status = async () => net.status;
treasury.balance = async () => net.balance;
afterAll(() => {
  Object.assign(treasury, real);
});

const openTreasury = () => {
  process.env.STELLAR_TREASURY_SECRET = Keypair.random().secret();
  process.env.WITHDRAW_LIMITS = JSON.stringify({ open: true, minGold: 1000, maxGold: 100_000, userDailyGold: 150_000, totalDailyGold: 1_000_000, reviewAboveGold: 50_000 });
  resetConfigForTests();
};

describe("Gold withdrawals", () => {
  beforeEach(async () => {
    await resetDb();
    sent.length = 0;
    net.status = "success";
    net.balance = 10n ** 12n;
    net.maxTime = 0;
    openTreasury();
  });

  it("closed without the treasury key; then Gold leaves the island and the whole payout (no fee) goes to the signed-in account only", async () => {
    const a = await captain();
    delete process.env.STELLAR_TREASURY_SECRET;
    resetConfigForTests();
    expect((await withdraw(a.browser, 5000)).status).toBe(503);
    openTreasury();

    await act(a.browser, { type: "devGrant", gold: 200_000, wood: 0, food: 0 });
    expect((await withdraw(a.browser, 500)).status).toBe(400); // below the minimum
    expect((await withdraw(a.browser, 200_000)).status).toBe(400); // above one withdrawal's limit

    const r = await withdraw(a.browser, 10_000);
    expect(r.status).toBe(200);
    expect(r.body.state.wallet.gold).toBe(190_000);
    expect(r.body.withdrawal).toMatchObject({ gold: 10_000, feeGold: 0 });
    await processWithdrawals();
    expect(sent).toEqual([expect.objectContaining({ fn: "transfer", to: a.address, amount: 10_000n })]);
    await processWithdrawals(); // confirms it
    expect((await getDb().gameWithdrawal.findFirstOrThrow()).status).toBe("sent");
    await processWithdrawals(); // never sent twice
    expect(sent).toHaveLength(1);
    const list = await a.browser.json(withdrawGET, "GET", "/api/game/withdraw");
    expect(list.body).toMatchObject({ open: true, feeBp: 0 });
    expect(list.body.withdrawals[0]).toMatchObject({ status: "sent", gold: 10_000 });
  });

  it("can't take more than the island holds or the day allows; big ones wait for the admin; rejected or failed ones come back", async () => {
    const a = await captain();
    await act(a.browser, { type: "devGrant", gold: 300_000, wood: 0, food: 0 });
    const big = await withdraw(a.browser, 60_000);
    expect(big.body.withdrawal.status).toBe("review");
    await processWithdrawals();
    expect(sent).toHaveLength(0);
    await reviewWithdrawal(big.body.withdrawal.id, "approve", "");
    await processWithdrawals();
    expect(sent).toHaveLength(1);
    // the day's limit for this captain: 60k + 60k + 40k > 150k
    expect((await withdraw(a.browser, 60_000)).status).toBe(200);
    expect((await withdraw(a.browser, 40_000)).status).toBe(429);

    // rejected: the Gold comes back
    const second = (await getDb().gameWithdrawal.findFirstOrThrow({ where: { status: "review" } })).id;
    const before = (await act(a.browser, { type: "collectWood" })).body.state.wallet.gold as number;
    await reviewWithdrawal(second, "reject", "test");
    const after = (await act(a.browser, { type: "collectWood" })).body.state.wallet.gold as number;
    expect(after - before).toBe(60_000);

    // a payout that fails on the network: refunded once
    const small = await withdraw(a.browser, 20_000);
    expect(small.status).toBe(200);
    net.status = "failed";
    await processWithdrawals(); // sends
    await processWithdrawals(); // sees it failed
    expect((await getDb().gameWithdrawal.findUniqueOrThrow({ where: { id: small.body.withdrawal.id } })).status).toBe("failed");
    const gold = (await act(a.browser, { type: "collectWood" })).body.state.wallet.gold as number;
    await processWithdrawals();
    expect((await act(a.browser, { type: "collectWood" })).body.state.wallet.gold).toBe(gold);
  });

  it("a payout never seen after its deadline goes back in the queue; a low treasury keeps it waiting", async () => {
    const a = await captain();
    await act(a.browser, { type: "devGrant", gold: 50_000, wood: 0, food: 0 });
    net.balance = 0n;
    const r = await withdraw(a.browser, 10_000);
    await processWithdrawals();
    expect(sent).toHaveLength(0);
    expect((await getDb().gameWithdrawal.findUniqueOrThrow({ where: { id: r.body.withdrawal.id } })).status).toBe("pending");

    net.balance = 10n ** 12n;
    net.status = "unknown";
    net.maxTime = Math.floor(Date.now() / 1000) - 600; // already past its deadline
    await processWithdrawals();
    expect(sent).toHaveLength(1);
    await processWithdrawals(); // unseen and expired: queued again, sent with a new transaction
    const row = await getDb().gameWithdrawal.findUniqueOrThrow({ where: { id: r.body.withdrawal.id } });
    expect(sent).toHaveLength(2);
    expect(row.txHash).toBe(sent[1]!.hash);
  });
});

describe("the testnet faucet", () => {
  beforeEach(async () => {
    await resetDb();
    sent.length = 0;
    openTreasury();
  });

  it("mints test Gold to the captain's own account once a day", async () => {
    const a = await captain();
    const r = await a.browser.json(faucetPOST, "POST", "/api/game/faucet");
    expect(r.status).toBe(200);
    expect(sent).toEqual([expect.objectContaining({ fn: "mint", to: a.address, amount: 2_000_000n })]);
    expect((await a.browser.json(faucetPOST, "POST", "/api/game/faucet")).status).toBe(429);
    expect(sent).toHaveLength(1);
  });

  it("is not there on mainnet", async () => {
    const a = await captain();
    process.env.STELLAR_NETWORK = "mainnet";
    resetConfigForTests();
    expect((await a.browser.json(faucetPOST, "POST", "/api/game/faucet")).status).toBe(404);
    expect(sent).toHaveLength(0);
  });
});
