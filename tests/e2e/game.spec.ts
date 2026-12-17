import { expect, test, type Page } from "@playwright/test";
import * as THREE from "three";
import { mulberry } from "@/game/economy/simulate";
import { suppliesFor } from "@/game/rules";
import { CFG, chooseFirstShip, firstShipPrice, newGameState as freshIsland, startVoyage, trainRate, type GameState, type Result } from "@/components/game/game-state";
import { height, lay, SITES } from "@/components/game3d/terrain";
import { classicLayout, CLASSIC, islandMap } from "@/components/game3d/island-map";
import { joinAsCaptain, putIsland } from "./fixtures";
import { CELL, GRID, suggestSpot } from "@/game/placement";

// The island game signed out: state lives in localStorage, voyages and buildings run in real time.
const KEY = "woc-island-v1";
const fmt = (n: number) => n.toLocaleString("en-US");
const START_GOLD = CFG.starter.resources.gold ?? 0;
/** Gold the captain has brought in from Stellar: every first ship costs Gold. */
const FUNDS = 1_000_000;
const DINGHY = firstShipPrice("dinghy").gold ?? 0;
const AFTER_SUPPLIES = FUNDS - DINGHY - (suppliesFor(CFG, CFG.routes.coastal_2h, "dinghy").gold ?? 0);
const ok = (r: Result) => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
/** A new island with Gold brought in. */
const fundedIsland = (now: number): GameState => { const s = freshIsland(now); return { ...s, wallet: { ...s.wallet, gold: FUNDS } }; };
/** A funded new island with the first-time guide skipped (the new-island test walks through the guide). */
const blankIsland = (now: number): GameState => ({ ...fundedIsland(now), guide: { seen: ["intro"], off: true } });
/** A new island whose captain has restored the old harbour (the ship list is next). */
const restoredIsland = (now: number): GameState => ({ ...blankIsland(now), buildings: { ...blankIsland(now).buildings, harbor: 1 } });
/** An island whose captain restored the harbour and built every building's level 1. */
const LEVEL_ONE = { captains_house: 1, harbor: 1, shipyard: 1, vault: 1, fishery: 1, lumber_camp: 1, training_grounds: 1, marketplace: 1, tavern: 0 };
const builtIsland = (now: number): GameState => ({ ...blankIsland(now), buildings: { ...LEVEL_ONE }, layout: classicLayout(LEVEL_ONE, 1, 1) });
/** A built island whose captain already picked a Sloop (the first-visit dialogs are done). */
const newGameState = (now: number) => ok(chooseFirstShip(builtIsland(now), "sloop", now));
/** Puts a save in the browser before the page first loads (a reload keeps what the game saved since). */
const seed = (page: Page, state: GameState) => page.addInitScript(([key, value]) => window.localStorage.getItem(key) ?? window.localStorage.setItem(key, value), [KEY, JSON.stringify(state)] as const);

/**
 * Signed out, the game asks for the account's island and a 401 answers "no account": the island stays in this browser
 * (use-island-game.ts). That one expected answer, and the browser's console line about it, are not errors.
 */
const signedOutProbe = (url: string, status: number) => status === 401 && new URL(url).pathname === "/api/game/island";

/** Fails the test on uncaught page errors and console errors (Phaser, CSP, missing assets …). */
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (/status of 401/.test(m.text()) && m.location().url && signedOutProbe(m.location().url, 401)) return;
    errors.push(`console: ${m.text()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && !(r.request().method() === "GET" && signedOutProbe(r.url(), r.status()))) errors.push(`http ${r.status()}: ${r.url()}`);
  });
  return errors;
}

async function openIsland(page: Page, path = "/play") {
  await page.goto(path);
  await expect(page.locator(".g-root canvas")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: "Island" })).toBeVisible();
}

/** First visit: pick a ship in the dialog (the Dinghy is free; a bigger one needs Gold). */
async function pickFirstShip(page: Page, name = "Dinghy") {
  const dialog = page.getByRole("dialog", { name: "Choose your first ship" });
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await expect(dialog).toBeHidden();
}

/** Where the point (x, y, z) of the 3D island is on screen, as the starting /play camera sees it (see `views.play` in scene.ts). */
async function screenOf(page: Page, x: number, y: number, z: number) {
  await expect(page.getByText("Raising the sails…")).toBeHidden({ timeout: 30_000 });
  const box = (await page.locator('[data-renderer="3d"] canvas').boundingBox())!;
  const cam = new THREE.PerspectiveCamera(30, box.width / box.height, 1, 1200);
  const target = new THREE.Vector3(lay(4), 0, lay(7));
  cam.position.copy(target).add(new THREE.Vector3(0, lay(96), lay(89)));
  cam.lookAt(target);
  cam.updateMatrixWorld();
  const p = new THREE.Vector3(x, y, z).project(cam);
  return { x: box.x + ((p.x + 1) / 2) * box.width, y: box.y + ((1 - p.y) / 2) * box.height };
}
async function clickIsland(page: Page, x: number, y: number, z: number) {
  const at = await screenOf(page, x, y, z);
  await page.mouse.click(at.x, at.y);
}
const onGround = (x: number, z: number, up: number): [number, number, number] => [x, height(x, z) + up, z];

test.describe("island game", () => {
  test("loads the island with the starter resources and no errors", async ({ page }) => {
    const errors = watchErrors(page);
    await openIsland(page);
    // a new island opens with the quartermaster's welcome, then the ruined harbour
    const welcome = page.getByRole("dialog", { name: "Welcome to War of Captains" });
    await expect(welcome).toContainText("Ahoy, Captain!");
    await welcome.getByRole("button", { name: "Skip the guide" }).click();
    await expect(page.getByRole("dialog", { name: "Restore the old harbour" })).toContainText("the old harbour lies in ruins");
    const resources = page.getByLabel("Resources");
    await expect(resources).toContainText(fmt(START_GOLD));
    await expect(resources).toContainText(fmt(CFG.starter.resources.wood ?? 0));
    await expect(page.getByText("This island is kept only in this browser")).toBeVisible();
    await expect(page).toHaveTitle(/War of Captains/);
    const box = await page.locator(".g-root canvas").boundingBox();
    expect(box!.width).toBeGreaterThan(1000);
    await page.waitForTimeout(1500); // let Phaser finish loading atlases
    expect(errors).toEqual([]);
  });

  test("a new island: restore the ruined harbour (10 s), then a ship must be chosen before the game starts", async ({ page }) => {
    test.slow(); // waits out the real 10 s restoration
    const errors = watchErrors(page);
    await seed(page, fundedIsland(Date.now()));
    await openIsland(page);
    // the quartermaster's welcome says what the game is about
    const welcome = page.getByRole("dialog", { name: "Welcome to War of Captains" });
    await expect(welcome).toContainText("Your ships sail on voyages");
    await welcome.getByRole("button", { name: "Let's go" }).click();
    const restore = page.getByRole("dialog", { name: "Restore the old harbour" });
    await restore.getByRole("button", { name: "Restore the old harbour (10 s)" }).click();
    await expect(restore).toContainText("Restoring the old harbour…");
    await expect(page.getByLabel("Resources")).toContainText(fmt(FUNDS)); // no Gold taken
    const ships = page.getByRole("dialog", { name: "Choose your first ship" });
    await expect(ships).toBeVisible({ timeout: 60_000 });
    await expect(restore).toBeHidden();
    await expect(ships).toContainText(`${fmt(DINGHY)} Gold`);
    await expect(ships.getByRole("button", { name: /close/i })).toHaveCount(0); // no way round it
    await pickFirstShip(page, "Dinghy");
    // the guide's first step: what the Captain's House is for and how to build it
    const guide = page.getByRole("region", { name: "Guide" });
    await expect(guide).toContainText("Build the Captain's House");
    await expect(guide).toContainText("its level is your island level");
    // the Build button bottom right opens the build menu; a card starts placement
    await expect(page.getByLabel("Builders 1 of 1 free")).toBeVisible();
    await page.getByRole("button", { name: "Build", exact: true }).click();
    const menu = page.getByRole("dialog", { name: "Build menu" });
    await expect(menu.getByRole("button", { name: "Tavern" })).toContainText("Island Lv 1");
    await expect(menu.getByRole("button", { name: "Captain's House" })).toContainText("Next"); // the guide marks it
    await menu.getByRole("button", { name: "Captain's House" }).click();
    await expect(menu).toBeHidden();
    // free placement: a spot is suggested; turn it, then build there
    const bar = page.getByRole("region", { name: "Placement" });
    await expect(bar).toContainText("Place the Captain's House");
    await expect(bar).toContainText("It fits here.");
    await bar.getByRole("button", { name: "Build here" }).click();
    await expect(bar).toBeHidden();
    await expect(page.getByLabel("Builders 0 of 1 free")).toBeVisible();
    // the time left floats over the scaffolding
    await expect(page.getByTestId("construction-countdown")).toBeVisible();
    await expect(page.getByTestId("construction-countdown")).toContainText(/^\d+s$/);
    // the guide moves on to the next building while this one goes up
    await expect(guide).toContainText("Build the Lumber Camp");
    expect(errors).toEqual([]);
  });

  test("placing a building: a click sets the spot, and the pointer on its way to the button doesn't drag it along", async ({ page }) => {
    const now = Date.now();
    await seed(page, ok(chooseFirstShip(restoredIsland(now), "sloop", now)));
    await openIsland(page);
    await page.getByRole("button", { name: "Build", exact: true }).click();
    await page.getByRole("dialog", { name: "Build menu" }).getByRole("button", { name: "Captain's House" }).click();
    const bar = page.getByRole("region", { name: "Placement" });
    await expect(bar).toContainText("Click or tap the island to set the spot");
    // a spot that fits, away from the suggestion: the Vault's spot in the classic layout
    const want = suggestSpot(islandMap(), [], "captains_house", CLASSIC.vault, 0, "captains_house")!;
    // click the middle of the cell the footprint centres on (not a cell corner)
    const mid = { x: GRID.x0 + (want.c + 3.5) * CELL, z: GRID.z0 + (want.r + 3.5) * CELL };
    await clickIsland(page, mid.x, height(mid.x, mid.z), mid.z);
    await expect(bar).toContainText("Spot set");
    await expect(bar).toContainText("It fits here.");
    // the pointer crosses the island on its way to the button
    const away = await screenOf(page, ...onGround(SITES.lumber_camp.x, SITES.lumber_camp.z, 0));
    await page.mouse.move(away.x, away.y, { steps: 5 });
    await bar.getByRole("button", { name: "Build here" }).click();
    await expect(bar).toBeHidden();
    await expect
      .poll(async () => JSON.parse((await page.evaluate((key) => window.localStorage.getItem(key), KEY)) ?? "{}").layout?.find((p: { id: string }) => p.id === "captains_house"))
      .toMatchObject({ c: want.c, r: want.r, rot: 0 });
  });

  test("renders the 3D island (WebGL2 in the test browser); ?renderer=2d keeps the pixel island", async ({ page }) => {
    await openIsland(page);
    await expect(page.locator('[data-renderer="3d"] canvas')).toBeVisible();
    await openIsland(page, "/play?renderer=2d");
    await expect(page.locator('[data-renderer="2d"] canvas')).toBeVisible();
  });

  test("dock buttons open panels on their own routes; closing returns to the island", async ({ page }) => {
    await seed(page, restoredIsland(Date.now()));
    await openIsland(page);
    await pickFirstShip(page);
    const dock = page.getByRole("navigation", { name: "Island" });
    const cases = [
      ["Voyages", "/expeditions", "Voyages"],
      ["Fleet", "/fleet", "My Fleet"],
      ["Shipyard", "/shipyard", "Shipyard"],
      ["Vault", "/vault", "Treasure Vault"],
      ["Harbor", "/harbors", "Harbor"],
    ] as const;
    for (const [button, url, title] of cases) {
      await dock.getByRole("button", { name: button }).click();
      await expect(page).toHaveURL(new RegExp(`${url}$`));
      await expect(page.getByRole("complementary", { name: title })).toBeVisible();
    }
    await page.getByRole("button", { name: "Close panel" }).click();
    await expect(page).toHaveURL(/\/play$/);
    await expect(page.getByRole("complementary")).toHaveCount(0);
  });

  test("deep link opens its panel directly", async ({ page }) => {
    await openIsland(page, "/vault");
    await expect(page.getByRole("complementary", { name: "Treasure Vault" })).toBeVisible();
  });

  test("sending the first ship pays its supplies and starts the countdown", async ({ page }) => {
    await seed(page, restoredIsland(Date.now()));
    await openIsland(page, "/expeditions");
    await pickFirstShip(page);
    const panel = page.getByRole("complementary", { name: "Voyages" });
    await panel.getByRole("button", { name: "Send Sea Wren" }).first().click();
    await expect(page.getByLabel("Resources")).toContainText(fmt(AFTER_SUPPLIES));
    await expect(panel.getByText("Coastal Treasure Run").first()).toBeVisible();
    await expect(panel.getByText(/^(1:00|0:\d\d)$/).first()).toBeVisible(); // a captain's first voyage is back in a minute
    // progress survives a reload (local save)
    await page.reload();
    await expect(page.getByLabel("Resources")).toContainText(fmt(AFTER_SUPPLIES), { timeout: 30_000 });
  });

  test("a returned ship's chest opens and its loot lands in the vault", async ({ page }) => {
    const sentAt = Date.now() - 2 * 3_600_000 - 60_000; // the 2 h coastal voyage left two hours ago: already home
    const r = startVoyage(newGameState(sentAt - 1000), "s1", "coastal_2h", sentAt, mulberry(11));
    if (!r.ok) throw new Error(r.error);
    const loot = r.state.ships[0]!.voyage!.outcome.loot;
    await seed(page, r.state);

    await openIsland(page, "/expeditions");
    await page.getByRole("complementary", { name: "Voyages" }).getByRole("button", { name: "Collect" }).click();
    const chest = page.getByRole("dialog", { name: "Treasure chest" });
    await expect(chest).toContainText("Sea Wren is home!");
    await chest.getByRole("button", { name: "Open the chest" }).click();
    await chest.getByRole("button", { name: "Store in the Vault" }).click();
    await expect(chest).toBeHidden();
    await expect(page.getByLabel("Resources")).toContainText(fmt(r.state.wallet.gold + loot.gold));
  });

  test("every building on the island can be clicked: game buildings open their panels, decorations can be moved", async ({ page }) => {
    test.slow(); // six click → panel → close rounds on a software-rendered WebGL canvas
    await seed(page, builtIsland(Date.now()));
    await openIsland(page);
    await pickFirstShip(page);
    const cases = [
      [onGround(SITES.captain.x, SITES.captain.z, 3), "Captain's House"],
      [onGround(SITES.fishery.x - 3.4, SITES.fishery.z - 2.4, 1.5), "Fishery"],
      [onGround(SITES.training.x, SITES.training.z - 2.2, 2), "Training Grounds"],
      [onGround(SITES.houses[0].x, SITES.houses[0].z, 2.5), "Decoration"], // a home: move it or take it down
      [onGround(SITES.marketplace.x, SITES.marketplace.z, 2), "Marketplace"],
      [onGround(SITES.towerEast.x, SITES.towerEast.z, 4), "Decoration"],
    ] as const;
    for (const [[x, y, z], title] of cases) {
      await clickIsland(page, x, y, z);
      await expect(page.getByRole("complementary", { name: title })).toBeVisible();
      await page.getByRole("button", { name: "Close panel" }).click();
      await expect(page.getByRole("complementary")).toHaveCount(0);
    }
  });

  test("the fishery lands food, the lumber camp brings in wood, and the training grounds trains soldiers", async ({ page }) => {
    test.slow();
    const errors = watchErrors(page);
    const start = newGameState(Date.now() - 6 * 3_600_000); // six real hours of catch and chopping
    await seed(page, start);
    await openIsland(page);
    const resources = page.getByLabel("Resources");
    await clickIsland(page, ...onGround(SITES.captain.x, SITES.captain.z, 3));
    const house = page.getByRole("complementary", { name: "Captain's House" });
    await house.getByRole("button", { name: "Fishery" }).click();
    const fishery = page.getByRole("complementary", { name: "Fishery" });
    await fishery.getByRole("button", { name: "Bring the catch ashore" }).click();
    await expect(page.getByText(/Landed \d+ Food/).first()).toBeVisible();
    await expect(resources.getByTitle(/^Food/).locator(".g-num")).not.toHaveText(fmt(CFG.starter.resources.food ?? 0));

    await page.getByRole("button", { name: "Close panel" }).click();
    await clickIsland(page, ...onGround(SITES.captain.x, SITES.captain.z, 3));
    await page.getByRole("complementary", { name: "Captain's House" }).getByRole("button", { name: "Lumber Camp" }).click();
    await page.getByRole("complementary", { name: "Lumber Camp" }).getByRole("button", { name: "Haul the wood to the village" }).click();
    await expect(page.getByText(/Brought in \d+ Wood/).first()).toBeVisible();

    await page.getByRole("button", { name: "Close panel" }).click();
    await clickIsland(page, ...onGround(SITES.training.x, SITES.training.z - 2.2, 2));
    const training = page.getByRole("complementary", { name: "Training Grounds" });
    // six hours of training: the Sloop's crew + the recruits trained in that time, as many as the starter Food could feed
    const fed = Math.floor((CFG.starter.resources.food ?? 0) / CFG.soldiers.foodPerSoldier);
    const trained = Math.min(fed, 6 * trainRate(start));
    await expect(training).toContainText(`Pirate soldiers · ${CFG.ships.sloop.crew + trained} /`);
    expect(errors).toEqual([]);
  });

  test("clans and leaderboards: open to everyone; founding a clan needs a captain's account", async ({ page }) => {
    const errors = watchErrors(page);
    await seed(page, newGameState(Date.now()));
    await openIsland(page);
    await page.getByRole("navigation", { name: "Island" }).getByRole("button", { name: "Leaderboard" }).click();
    const panel = page.getByRole("complementary", { name: "Clans & leaderboard" });
    await expect(panel.getByRole("region", { name: "Leaderboard" })).toContainText("No captain has Diamonds this week yet");
    await panel.getByRole("button", { name: "Clans", exact: true }).click(); // the leaderboard's clan view
    await expect(panel).toContainText("No clans yet");
    await panel.getByRole("tab", { name: "Clans" }).click();
    await expect(panel).toContainText("Clans need a captain's account");
    expect(errors).toEqual([]);
  });

  test("the Tavern is where the clans meet: clicking it opens the clans and the leaderboards", async ({ page }) => {
    const errors = watchErrors(page);
    const levels = { ...LEVEL_ONE, tavern: 1 }; // island level 1 is enough
    const now = Date.now();
    await seed(page, ok(chooseFirstShip({ ...blankIsland(now), buildings: levels, layout: classicLayout(levels, 1, 1) }, "sloop", now)));
    await openIsland(page);
    await clickIsland(page, ...onGround(SITES.tavern.x, SITES.tavern.z, 2));
    const tavern = page.getByRole("complementary", { name: "Tavern · Clans & leaderboard" });
    await expect(tavern.getByRole("region", { name: "Leaderboard" })).toBeVisible();
    await expect(tavern.getByRole("tab", { name: "Clans" })).toBeVisible();
    await expect(tavern.getByRole("button", { name: /^Move it/ })).toBeVisible();
    await page.getByRole("button", { name: "Close panel" }).click();
    // once the Tavern stands, the Leaderboard button leads there
    await page.getByRole("navigation", { name: "Island" }).getByRole("button", { name: "Leaderboard" }).click();
    await expect(tavern).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("a signed-in captain founds a clan and leads it", async ({ page }) => {
    test.slow();
    const { name, address } = await joinAsCaptain(page);
    // a captain who has played a while (a built island and a Sloop): a new one meets the first-visit dialogs first
    await putIsland(address, newGameState(Date.now()));
    await openIsland(page);
    await page.getByRole("navigation", { name: "Island" }).getByRole("button", { name: "Leaderboard" }).click();
    const panel = page.getByRole("complementary", { name: "Clans & leaderboard" });
    await panel.getByRole("tab", { name: "Clans" }).click();
    const form = panel.getByRole("region", { name: "Found a clan" });
    await form.getByLabel("Name").fill("Kidd's Crew");
    await form.getByLabel("Tag (3–5 letters or numbers)").fill("kidd");
    await form.getByRole("button", { name: "Flag 3" }).click();
    await form.getByRole("button", { name: "Found the clan" }).click();
    await expect(panel.getByRole("tab", { name: "Your clan [KIDD]" })).toBeVisible();
    await expect(panel.getByRole("region", { name: "Your clan" })).toContainText("[KIDD] Kidd's Crew");
    await expect(panel.getByRole("region", { name: "Members" })).toContainText(`${name} (you)`);
  });

  test("the site header links to the game", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Play", exact: true }).click();
    await expect(page).toHaveURL(/\/play$/);
    await expect(page.locator(".g-root canvas")).toBeVisible({ timeout: 30_000 });
  });
});
