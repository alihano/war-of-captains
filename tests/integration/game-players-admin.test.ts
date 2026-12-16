import { beforeEach, describe, expect, it } from "vitest";
import { GET as playersGET } from "@/app/api/admin/game-players/route";
import { POST as islandPOST } from "@/app/api/game/island/route";
import { getDb } from "@/lib/db/prisma";
import { resetConfigForTests } from "@/lib/env";
import { captain, signedIn } from "../helpers/account";
import { resetDb, testAccount } from "../helpers/db";

async function adminBrowser() {
  const address = testAccount();
  process.env.ADMIN_WALLET_ADDRESSES = address;
  resetConfigForTests();
  return (await signedIn(address)).browser;
}

describe("the admin's game players", () => {
  beforeEach(resetDb);

  it("lists every captain with an island, what they bought and the totals; admins only", async () => {
    const a = await captain();
    expect((await a.browser.json(playersGET, "GET", "/api/admin/game-players")).status).toBe(403);
    const act = (action: Record<string, unknown>) => a.browser.json(islandPOST, "POST", "/api/game/island", { json: { action } });
    await act({ type: "devGrant", gold: 600_000, wood: 0, food: 0 });
    await act({ type: "buildPort" });
    const user = await getDb().user.findFirstOrThrow();
    const row = await getDb().gameIsland.findUniqueOrThrow({ where: { userId: user.id } });
    const st = row.state as { construction: { endsAt: number } | null };
    if (st.construction) await getDb().gameIsland.update({ where: { userId: user.id }, data: { state: { ...(row.state as object), construction: { ...st.construction, endsAt: 0 } } } });
    expect((await act({ type: "chooseFirstShip", cls: "dinghy" })).body.result.ok).toBe(true);

    const r = await (await adminBrowser()).json(playersGET, "GET", "/api/admin/game-players");
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ players: 1, ships: 1, withShips: 1 });
    expect(r.body.players[0].ships).toEqual({ dinghy: 1 });
    expect(r.body.players[0].spent).toBeGreaterThan(0);
    expect(r.body.players[0].wallet).toBe(user.walletAddress);
  });

  it("leaves the admin's own island out of the list and the totals", async () => {
    const a = await captain();
    await a.browser.json(islandPOST, "POST", "/api/game/island", { json: { action: { type: "devGrant", gold: 100_000_000, wood: 0, food: 0 } } });
    const user = await getDb().user.findFirstOrThrow();
    const admin = await adminBrowser();
    // the captain's account is an admin account too
    process.env.ADMIN_WALLET_ADDRESSES = `${process.env.ADMIN_WALLET_ADDRESSES},${user.walletAddress}`;
    resetConfigForTests();
    const r = await admin.json(playersGET, "GET", "/api/admin/game-players");
    expect(r.status).toBe(200);
    expect(r.body.players).toEqual([]);
    expect(r.body.totals).toMatchObject({ players: 0, held: 0 });
    expect(r.body.ours).toBe(0);
  });
});
