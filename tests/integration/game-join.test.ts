import { beforeEach, describe, expect, it } from "vitest";
import { POST as joinPOST } from "@/app/api/game/join/route";
import { GET as islandGET } from "@/app/api/game/island/route";
import { getDb } from "@/lib/db/prisma";
import { signedIn } from "../helpers/account";
import { TestBrowser } from "../helpers/client";
import { resetDb } from "../helpers/db";

describe("joining the game", () => {
  beforeEach(resetDb);

  it("a signed-in account gets a captain and an island on the server; joining again finds the same captain", async () => {
    const anon = new TestBrowser();
    expect([400, 401]).toContain((await anon.json(joinPOST, "POST", "/api/game/join")).status);

    const { browser, address } = await signedIn();
    expect((await browser.json(islandGET, "GET", "/api/game/island")).status).toBe(401);
    const j = await browser.json(joinPOST, "POST", "/api/game/join");
    expect(j.status).toBe(200);
    expect(j.body.created).toBe(true);
    expect((await browser.json(islandGET, "GET", "/api/game/island")).status).toBe(200);
    const u = await getDb().user.findFirstOrThrow();
    expect(u.walletAddress).toBe(address);
    expect(u.name).toMatch(/\S/);
    expect(await getDb().audit.count({ where: { action: "CAPTAIN_CREATED", userId: u.id } })).toBe(1);

    const again = await browser.json(joinPOST, "POST", "/api/game/join");
    expect(again.body.created).toBe(false);

    // another browser, same account: the same captain
    const { browser: b2 } = await signedIn(address);
    expect((await b2.json(joinPOST, "POST", "/api/game/join")).body.created).toBe(false);
    expect(await getDb().user.count()).toBe(1);
  });

  it("new captains can be paused", async () => {
    process.env.SIGNUPS_PAUSED = "true";
    const { resetConfigForTests } = await import("@/lib/env");
    resetConfigForTests();
    const { browser } = await signedIn();
    expect((await browser.json(joinPOST, "POST", "/api/game/join")).status).toBe(503);
  });
});
