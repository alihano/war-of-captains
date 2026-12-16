import { beforeEach, describe, expect, it, vi } from "vitest";

// the network is not read in tests: a deposit's check answers what each test sets
const chain = vi.hoisted(() => ({ next: { status: "pending" } as { status: "pending" } | { status: "bad"; reason: string } | { status: "ok"; amount: bigint; from: string } }));
vi.mock("@/lib/stellar/gold", async (orig) => {
  const real = await orig<typeof import("@/lib/stellar/gold")>();
  return { ...real, checkDeposit: vi.fn(async () => chain.next) };
});

import { GET as depositGET, POST as depositPOST } from "@/app/api/game/deposit/route";
import { GET as islandGET, POST as islandPOST } from "@/app/api/game/island/route";
import { CHEST, TRIBUTE_PER_DAY } from "@/game/battle/rules";
import { CFG } from "@/components/game/game-state";
import { getDb } from "@/lib/db/prisma";
import { captain } from "../helpers/account";
import { TestBrowser } from "../helpers/client";
import { resetDb } from "../helpers/db";

const act = (b: TestBrowser, action: Record<string, unknown>) => b.json(islandPOST, "POST", "/api/game/island", { json: { action } });
const TX = (n: number) => n.toString(16).padStart(64, "0");

describe("the island on the server", () => {
  beforeEach(resetDb);

  it("needs an account; a captain's island is made on the server and changed only by the server's rules", async () => {
    expect((await new TestBrowser().json(islandGET, "GET", "/api/game/island")).status).toBe(401);
    const a = await captain();
    const first = await a.browser.json(islandGET, "GET", "/api/game/island");
    expect(first.status).toBe(200);
    expect(first.body.state.buildings.harbor).toBe(0);
    expect(typeof first.body.now).toBe("number");

    // a made-up action or numbers are refused
    expect((await act(a.browser, { type: "giveMeGold", gold: 1e9 })).status).toBe(400);
    expect((await act(a.browser, { type: "send", shipId: "s1", routeId: "nowhere" })).status).toBe(400);

    const port = await act(a.browser, { type: "buildPort" });
    expect(port.body.result.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 10));
    const settled = await getDb().gameIsland.findUniqueOrThrow({ where: { userId: (await getDb().user.findFirstOrThrow()).id } });
    expect(settled.rev).toBeGreaterThan(1);
  });

  it("battle treasure and tribute are banked only up to a day's honest haul; a battle can only take hull away", async () => {
    const a = await captain();
    await act(a.browser, { type: "devGrant", gold: 0, wood: 1000, food: 0 });
    await act(a.browser, { type: "buildPort" });
    // the harbour takes seconds: let the server's clock pass it
    const user = await getDb().user.findFirstOrThrow();
    const row = await getDb().gameIsland.findUniqueOrThrow({ where: { userId: user.id } });
    const st = row.state as { construction: { endsAt: number } | null };
    if (st.construction) await getDb().gameIsland.update({ where: { userId: user.id }, data: { state: { ...(row.state as object), construction: { ...st.construction, endsAt: 0 } } } });
    // nothing is free: no Gold, no ship; with the Dinghy's price in Gold, a Dinghy
    expect((await act(a.browser, { type: "chooseFirstShip", cls: "dinghy" })).body.result.ok).toBe(false);
    await act(a.browser, { type: "devGrant", gold: CFG.ships.dinghy.cost.gold!, wood: 0, food: 0 });
    expect((await act(a.browser, { type: "chooseFirstShip", cls: "galleon" })).body.result.ok).toBe(false);
    const ship = await act(a.browser, { type: "chooseFirstShip", cls: "dinghy" });
    expect(ship.body.state.wallet.gold).toBe(0);
    expect(ship.body.result.ok).toBe(true);
    const shipId = ship.body.state.ships[0].id as string;

    const chests = await act(a.browser, { type: "bankChests", diamonds: 999_999 });
    expect(chests.body.result.banked).toBe(CHEST.perDay * CHEST.maxDiamonds);
    expect((await act(a.browser, { type: "bankChests", diamonds: 100 })).body.result.ok).toBe(false);
    const tribute = await act(a.browser, { type: "bankTribute", diamonds: 10_000 });
    expect(tribute.body.result.banked).toBe(TRIBUTE_PER_DAY);
    const profile = await getDb().gameProfile.findUniqueOrThrow({ where: { userId: user.id } });
    expect(profile.diamondsTotal).toBe(BigInt(CHEST.perDay * CHEST.maxDiamonds + TRIBUTE_PER_DAY));

    // a battle report can lower a hull, never raise it
    const hurt = await act(a.browser, { type: "battleHulls", hulls: { [shipId]: 0.5 } });
    expect(hurt.body.state.ships[0].durability).toBe(Math.round(CFG.ships.dinghy.durability * 0.5));
    const healed = await act(a.browser, { type: "battleHulls", hulls: { [shipId]: 1 } });
    expect(healed.body.result.ok).toBe(false);
    expect(healed.body.state.ships[0].durability).toBe(Math.round(CFG.ships.dinghy.durability * 0.5));
  });

  it("deposits: a confirmed transfer to the treasury is credited once, as Gold, to the captain who sent it", async () => {
    const a = await captain();
    expect((await new TestBrowser().json(depositGET, "GET", "/api/game/deposit")).body).toMatchObject({
      open: true,
      token: "CAXV7O4ZSPPYSMM3SOS2AA5YGRQELK4JILGOMJT2R4FTVHOVWWZYK4V5",
      depositTo: "GDPL37BXWASPGBCU72S7ZMUW55VOT7RK6CNL772J4EHMP2JROHTJSWJC",
    });
    expect((await new TestBrowser().json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: TX(1) } })).status).toBe(401);
    expect((await a.browser.json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: "0x" + TX(1).slice(2) } })).status).toBe(400);

    chain.next = { status: "pending" };
    expect((await a.browser.json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: TX(1) } })).status).toBe(202);
    chain.next = { status: "bad", reason: "nope" };
    expect((await a.browser.json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: TX(1) } })).status).toBe(400);

    chain.next = { status: "ok", amount: 250n, from: a.address };
    const credited = await a.browser.json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: TX(1) } });
    expect(credited.status).toBe(200);
    expect(credited.body.credited).toBe(250);
    expect(credited.body.state.wallet.gold).toBe(250);
    // the same transaction again: nothing more
    const again = await a.browser.json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: TX(1).toUpperCase() } });
    expect(again.body).toMatchObject({ already: true });
    expect(again.body.state.wallet.gold).toBe(250);
    // and never to another captain
    const b = await captain();
    expect((await b.browser.json(depositPOST, "POST", "/api/game/deposit", { json: { txHash: TX(1) } })).status).toBe(409);
    expect(await getDb().gameDeposit.count()).toBe(1);
  });

});
