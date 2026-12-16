import { describe, expect, it } from "vitest";
import { paid } from "../helpers/first-ship";
import { classicLayout, CLASSIC, islandMap } from "@/components/game3d/island-map";
import { suggestSpot } from "@/game/placement";
import { RESOURCE_IDS, ROUTE_IDS } from "@/game/config/types";
import { mulberry } from "@/game/economy/simulate";
import { suppliesFor } from "@/game/rules";
import {
  bankBattleChests,
  depositGold,
  earnedGoldOf,
  settleEarnedGold,
  withdrawableGold,
  withdrawGold,
  berths,
  buildPort,
  buildShip,
  CFG,
  chooseFirstShip,
  claimVoyage,
  goldCap,
  isGameState,
  level,
  newGameState as blankIsland,
  pendingCatch,
  placeBuilding,
  pendingWood,
  gameMs,
  estimateGold,
  estimateDiamonds,
  poolNow,
  totalPowerAtSea,
  routeLock,
  settle,
  SLICE_BUILDINGS,
  startVoyage,
  trainRate,
  upgradeBuilding,
  type GameState,
  type Result,
} from "@/components/game/game-state";

const T0 = 1_700_000_000_000;
/** An island whose captain has deposited PP. */
const funded = (s: ReturnType<typeof newGameState>) => ({ ...s, wallet: { ...s.wallet, gold: 200_000 } });
const ok = (r: Result): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
/** The island after the captain picked their first ship (it comes with the starter soldiers). */
/** An island whose captain restored the harbour and built every building's level 1 (the classic start). */
const LEVEL_ONE = { captains_house: 1, harbor: 1, shipyard: 1, vault: 1, fishery: 1, lumber_camp: 1, training_grounds: 1, marketplace: 1, tavern: 0 };
const builtIsland = (now: number): GameState => ({ ...blankIsland(now), buildings: { ...LEVEL_ONE }, layout: classicLayout(LEVEL_ONE, 1, 1) });
const STARTER = "sloop" as const;
const newGameState = (now: number) => ok(chooseFirstShip(paid(builtIsland(now), STARTER), STARTER, now));
const rich = (s: GameState): GameState => ({ ...s, wallet: { ...s.wallet, gold: 400_000, wood: 1_500, food: 400 } });

describe("game state", () => {
  it("a new island has only a ruined harbour: restore it (free, 10 s), then pick a ship — it comes with the starter soldiers", () => {
    const blank = blankIsland(T0);
    expect(isGameState(blank)).toBe(true);
    expect(blank.ships).toHaveLength(0);
    expect(blank.wallet.gold).toBe(CFG.starter.resources.gold);
    expect(blank.wallet.wood).toBe(CFG.starter.resources.wood);
    expect(blank.wallet.food).toBe(CFG.starter.resources.food);
    expect(Object.values(blank.buildings)).toEqual(SLICE_BUILDINGS.map(() => 0));
    expect(berths(blank)).toBe(0);
    expect(level(blank)).toBe(0);
    expect(chooseFirstShip(blank, "galleon", T0).ok).toBe(false); // no berth yet
    const restoring = ok(buildPort(blank, T0));
    expect(restoring.construction).toMatchObject({ building: "harbor", toLevel: 1, endsAt: T0 + 10_000 });
    expect(restoring.wallet).toEqual(blank.wallet);
    expect(settle(restoring, T0 + 9_999).buildings.harbor).toBe(0);
    const restored = settle(restoring, T0 + 10_000);
    expect(berths(restored)).toBe(2);
    const s = ok(chooseFirstShip(paid(restored, "galleon"), "galleon", T0 + 10_000));
    expect(s.ships).toHaveLength(1);
    expect(s.ships[0]).toMatchObject({ cls: "galleon", berth: 0, voyage: null });
    expect(s.soldiers).toBe(CFG.ships.galleon.crew); // the ship comes with its crew
    expect(chooseFirstShip(s, "dinghy", T0).ok).toBe(false);
  });

  it("every building's level 1 is built by the player: no Gold, a little Wood, 10 seconds — and nothing works before it stands", () => {
    const others = SLICE_BUILDINGS.filter((b) => b !== "harbor");
    for (const id of others) expect(CFG.buildings[id].levels[0]).toMatchObject({ level: 1, buildSeconds: 10 });
    expect(others.map((id) => CFG.buildings[id].levels[0]!.cost.gold ?? 0)).toEqual(others.map(() => 0));
    const wood = others.reduce((a, id) => a + (CFG.buildings[id].levels[0]!.cost.wood ?? 0), 0);
    expect(wood).toBeLessThanOrEqual(CFG.starter.resources.wood!); // the starting Wood builds all of them
    const s = ok(chooseFirstShip(paid(settle(ok(buildPort(blankIsland(T0), T0)), T0 + 15_000), "dinghy"), "dinghy", T0 + 15_000));
    // nothing is landed, felled or trained before the buildings exist
    expect(pendingCatch(s, T0 + 10 * 3_600_000)).toBe(0);
    expect(pendingWood(s, T0 + 10 * 3_600_000)).toBe(0);
    expect(trainRate(s)).toBe(0);
    expect(buildShip(s, "dinghy", T0 + 15_000).ok).toBe(false); // no Shipyard yet
    expect(upgradeBuilding(s, "fishery", T0 + 15_000).ok).toBe(false); // it needs a place first
    let t = T0 + 15_000;
    let built = s;
    // the Captain's House comes first; the Tavern needs island level 1 like the Marketplace
    for (const id of others) {
      const spot = suggestSpot(islandMap(), built.layout, id, CLASSIC[id], 0, id)!;
      built = ok(placeBuilding(built, id, spot, t));
      expect(built.layout.find((p) => p.id === id)).toMatchObject({ kind: id, c: spot.c, r: spot.r, rot: spot.rot });
      expect(built.wallet.gold).toBe(s.wallet.gold);
      t += 15_000;
      built = settle(built, t);
      expect(built.buildings[id]).toBe(1);
    }
    expect(level(built)).toBe(1);
    expect(built.wallet.wood).toBe(s.wallet.wood - wood);
    expect(trainRate(built)).toBeGreaterThan(0);
  });

  it("reward pool: a voyage earns its ship's share of the pool against the (simulated) ships at sea", () => {
    const s = funded(newGameState(T0));
    expect(poolNow()).toBe(400_000_000);
    expect(totalPowerAtSea(s)).toBe(CFG.assumedNetworkPower); // nobody of ours at sea yet
    const est = estimateGold(s, s.ships[0]!, CFG.routes.coastal_2h);
    const sent = ok(startVoyage(s, "s1", "coastal_2h", T0, mulberry(4)));
    const v = sent.ships[0]!.voyage!;
    expect(v.power).toBeGreaterThan(0);
    expect(totalPowerAtSea(sent)).toBeCloseTo(CFG.assumedNetworkPower + v.power, 6);
    if (!v.outcome.hazard && !v.rations) expect(v.outcome.loot.gold).toBe(est);
    expect(sent.spentGold - s.spentGold).toBe(CFG.routes.coastal_2h.supplies.gold! * (CFG.ships.sloop.priceUnits / 5)); // the Sloop's supplies (scaled like its price)
  });

  it("banks Sea Battle treasure as Diamonds for the week, with game Gold that can't be withdrawn", () => {
    const s = newGameState(T0);
    const r = bankBattleChests(s, 400, T0);
    expect(r.ok && r.banked).toBe(400);
    expect(ok(r).diamonds).toBe((s.diamonds ?? 0) + 400);
    expect(ok(r).wallet.gold).toBe(s.wallet.gold + 400 * CFG.season.goldPerDiamond);
    expect(earnedGoldOf(ok(r))).toBe(400 * CFG.season.goldPerDiamond);
    expect(withdrawableGold(ok(r))).toBe(s.wallet.gold);
    expect(bankBattleChests(s, 0, T0).ok).toBe(false);
  });

  it("earned Gold is never withdrawn; Gold brought in is spent first", () => {
    const s = { ...newGameState(T0), wallet: { ...newGameState(T0).wallet, gold: 0 } };
    const paid = ok(depositGold(s, 5_000, T0)); // Gold brought in from Stellar
    const earned = ok(bankBattleChests(paid, 30, T0)); // + 3,000 game Gold
    expect(withdrawableGold(earned)).toBe(5_000);
    expect(withdrawGold(earned, 5_001, T0).ok).toBe(false);
    expect(withdrawGold(earned, 5_000, T0).ok).toBe(true);
    // a spend of 6,000 leaves 2,000 Gold: all of it counts as earned (the Gold brought in went first), so none can be withdrawn
    const spent = settleEarnedGold({ ...earned, wallet: { ...earned.wallet, gold: 2_000 } });
    expect(earnedGoldOf(spent)).toBe(2_000);
    expect(withdrawableGold(spent)).toBe(0);
    // Gold brought in afterwards can be taken out again
    expect(withdrawableGold(settleEarnedGold(ok(depositGold(spent, 1_000, T0))))).toBe(1_000);
  });

  it("runs in real time: a 2 h voyage takes two real hours, a 24 h voyage a day", () => {
    expect(gameMs(2 * 3600)).toBe(7_200_000);
    expect(gameMs(24 * 3600)).toBe(86_400_000);
    expect(ROUTE_IDS.map((r) => CFG.routes[r].durationSeconds / 3600)).toEqual([2, 6, 8, 12, 24]);
  });

  it("sends a voyage: pays supplies, locks the ship, finishes after the compressed duration", () => {
    const s = funded(newGameState(T0));
    const route = CFG.routes.coastal_2h;
    const sent = ok(startVoyage(s, "s1", "coastal_2h", T0, mulberry(1)));
    const supplies = suppliesFor(CFG, route, STARTER);
    for (const k of RESOURCE_IDS) expect(sent.wallet[k]).toBe(s.wallet[k] - (supplies[k] ?? 0));
    const v = sent.ships[0]!.voyage!;
    // a captain's very first voyage comes home in a minute; every later one takes the route's time
    expect(v.endsAt - v.startedAt).toBe(gameMs(CFG.tutorial.durationSeconds));
    const later = ok(startVoyage({ ...s, voyages: 1 }, "s1", "coastal_2h", T0, mulberry(1)));
    expect(later.ships[0]!.voyage!.endsAt - T0).toBe(gameMs(route.durationSeconds));
    expect(sent.goldEarned).toBe(0);
    expect(v.rations).toBe(false);

    const again = startVoyage(sent, "s1", "coastal_2h", T0 + 1, mulberry(2));
    expect(again.ok).toBe(false);
    expect(claimVoyage(sent, "s1", v.endsAt - 1).ok).toBe(false);
  });

  it("collects loot within the route's bounds, applies wear and logs the voyage — its share of the pool comes home as game Gold and Diamonds", () => {
    const s = funded(newGameState(T0));
    for (let seed = 1; seed <= 40; seed++) {
      const sent = ok(startVoyage(s, "s1", "coastal_2h", T0, mulberry(seed)));
      const v = sent.ships[0]!.voyage!;
      const r = claimVoyage(sent, "s1", v.endsAt);
      if (!r.ok) throw new Error(r.error);
      const after = r.state;
      expect(after.wallet.gold).toBe(sent.wallet.gold + v.outcome.loot.gold); // game Gold
      expect(earnedGoldOf(after)).toBe(v.outcome.loot.gold);
      expect(r.chest!.diamonds).toBe(Math.floor(v.outcome.loot.gold / CFG.season.goldPerDiamond));
      expect(after.diamonds ?? 0).toBe((sent.diamonds ?? 0) + r.chest!.diamonds);
      expect(r.chest!.diamonds).toBeLessThanOrEqual(estimateDiamonds(s, s.ships[0]!, CFG.routes.coastal_2h));
      expect(after.ships[0]!.voyage).toBeNull();
      expect(after.ships[0]!.durability).toBe(Math.max(0, sent.ships[0]!.durability - v.outcome.wear));
      expect(after.voyages).toBe(1);
      expect(after.xp).toBe(v.outcome.xp);
      expect(claimVoyage(after, "s1", v.endsAt + 1).ok).toBe(false); // no double collect
    }
  });

  it("an empty purse still sails the coastal run on rations (75 % loot); the 12 h and 24 h routes stay locked at level 1", () => {
    const broke = { ...newGameState(T0), wallet: { ...newGameState(T0).wallet, gold: 0 } };
    const r = startVoyage(broke, "s1", "coastal_2h", T0, mulberry(3));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.state.ships[0]!.voyage!.rations).toBe(true);
      expect(r.message).toMatch(/rations/);
    }
    expect(routeLock(broke, CFG.routes.open_sea_8h)).toBeNull();
    expect(routeLock(broke, CFG.routes.storm_coast_12h)).toMatch(/island level/);
    expect(startVoyage(broke, "s1", "storm_coast_12h", T0, mulberry(3)).ok).toBe(false);
    expect(startVoyage(broke, "s1", "forgotten_isles_24h", T0, mulberry(3)).ok).toBe(false);
  });

  it("a voyage with a full Vault still brings home all its Diamonds; the Gold that doesn't fit waits aboard", () => {
    const s = funded(newGameState(T0));
    const nearlyFull = { ...s, wallet: { ...s.wallet, gold: goldCap(s) - 10 } };
    const sent = ok(startVoyage(nearlyFull, "s1", "coastal_2h", T0, mulberry(5)));
    const v = sent.ships[0]!.voyage!;
    const r = claimVoyage(sent, "s1", v.endsAt);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.wallet.gold).toBe(goldCap(s));
    expect(r.chest!.aboard).toBe(v.outcome.loot.gold - (goldCap(s) - sent.wallet.gold));
    expect(r.state.ships[0]!.hold).toBe(r.chest!.aboard);
    expect(r.chest!.diamonds).toBe(Math.floor(v.outcome.loot.gold / CFG.season.goldPerDiamond));
  });

  it("one construction at a time; it completes after its build time", () => {
    const base = rich(newGameState(T0));
    expect(upgradeBuilding(base, "shipyard", T0).ok).toBe(false); // the town centre first: Shipyard 2 needs island level 2
    const s = { ...base, buildings: { ...base.buildings, captains_house: 2 } };
    const next = CFG.buildings.shipyard.levels[1]!;
    const building = ok(upgradeBuilding(s, "shipyard", T0));
    expect(building.construction).toMatchObject({ building: "shipyard", toLevel: 2 });
    for (const k of RESOURCE_IDS) expect(building.wallet[k]).toBe(s.wallet[k] - (next.cost[k] ?? 0));
    expect(upgradeBuilding(building, "vault", T0 + 1).ok).toBe(false);

    const endsAt = T0 + gameMs(next.buildSeconds);
    expect(settle(building, endsAt - 1).buildings.shipyard).toBe(1);
    const done = settle(building, endsAt);
    expect(done.buildings.shipyard).toBe(2);
    expect(done.construction).toBeNull();
    expect(upgradeBuilding(done, "harbor", endsAt).ok).toBe(false); // ports have no levels: build more ports instead
  });

  it("refuses upgrades the player can't pay for, naming what is missing", () => {
    const r = upgradeBuilding(newGameState(T0), "captains_house", T0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Missing/);
  });

  it("a new ship takes the shipwrights five minutes, one at a time, and moors at a free berth", () => {
    let s = { ...newGameState(T0), wallet: { ...newGameState(T0).wallet, gold: 400_000, wood: 2_000 } };
    const cap = berths(s);
    const ordered = ok(buildShip(s, "dinghy", T0));
    expect(ordered.ships).toHaveLength(1); // not launched yet
    expect(ordered.shipBuild).toMatchObject({ cls: "dinghy", berth: 1 });
    expect(buildShip(ordered, "sloop", T0 + 1).ok).toBe(false); // the slipway is busy
    expect(settle(ordered, T0 + gameMs(CFG.shipBuildSeconds) - 1).ships).toHaveLength(1);
    s = settle(ordered, T0 + gameMs(CFG.shipBuildSeconds));
    expect(s.ships).toHaveLength(cap);
    expect(s.shipBuild).toBeNull();
    expect(new Set(s.ships.map((x) => x.berth)).size).toBe(cap);
    const full = buildShip(s, "dinghy", T0);
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.error).toMatch(/berth/);
  });

  it("never mutates its input state", () => {
    const s = rich(newGameState(T0));
    const snapshot = structuredClone(s);
    startVoyage(s, "s1", "coastal_2h", T0, mulberry(9));
    upgradeBuilding(s, "shipyard", T0);
    buildShip(s, "dinghy", T0);
    expect(s).toEqual(snapshot);
  });

  it("rejects malformed saved state", () => {
    expect(isGameState(null)).toBe(false);
    expect(isGameState({ v: 2 })).toBe(false);
    expect(isGameState({ v: 1, wallet: {}, buildings: {}, ships: "x", log: [], nextId: 1 })).toBe(false);
  });
});
