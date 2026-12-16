import { describe, expect, it } from "vitest";
import { paid } from "../helpers/first-ship";
import { classicLayout, CLASSIC, islandMap } from "@/components/game3d/island-map";
import { suggestSpot } from "@/game/placement";
import { SHIP_CLASS_IDS } from "@/game/config/types";
import { GAME_CONFIG_V1 as C } from "@/game/config/v1";
import { mulberry } from "@/game/economy/simulate";
import { resolveExpedition, ZERO_UPGRADES } from "@/game/rules";
import {
  berths,
  buildPort,
  atSea,
  buyGoods,
  CFG,
  chooseFirstShip,
  claimVoyage,
  collectCatch,
  collectWood,
  foodCap,
  marketLeft,
  matCap,
  newGameState as blankIsland,
  pendingCatch,
  placePort,
  pendingWood,
  gameMs,
  readySoldiers,
  settle,
  soldiersMax,
  startVoyage,
  woundedCount,
  type GameState,
  type Result,
} from "@/components/game/game-state";

/** An island whose captain restored the harbour and built every building's level 1 (the classic start). */
const LEVEL_ONE = { captains_house: 1, harbor: 1, shipyard: 1, vault: 1, fishery: 1, lumber_camp: 1, training_grounds: 1, marketplace: 1, tavern: 0 };
const builtIsland = (now: number): GameState => ({ ...blankIsland(now), buildings: { ...LEVEL_ONE }, layout: classicLayout(LEVEL_ONE, 1, 1) });
const newGameState = builtIsland;

const T0 = 1_700_000_000_000;
const HOUR = gameMs(3600);
const ok = (r: Result): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe("island production: fishery, lumber camp, training grounds, market", () => {
  it("only Gold, Wood and Food exist; twelve ships at fixed launch prices, with crews to match", () => {
    const s = newGameState(T0);
    expect(Object.keys(s.wallet).sort()).toEqual(["food", "gold", "wood"]);
    expect(SHIP_CLASS_IDS.map((c) => CFG.ships[c].priceUnits)).toEqual([5, 10, 15, 25, 35, 50, 75, 100, 125, 150, 175, 200]);
    expect(SHIP_CLASS_IDS.map((c) => CFG.ships[c].crew)).toEqual([9, 10, 12, 13, 15, 18, 22, 23, 25, 28, 30, 34]);
    // each step up costs, carries and lasts more than the one below, with no big jump
    for (let i = 1; i < SHIP_CLASS_IDS.length; i++) {
      const [a, b] = [CFG.ships[SHIP_CLASS_IDS[i - 1]!], CFG.ships[SHIP_CLASS_IDS[i]!]];
      expect(b.priceUnits).toBeGreaterThan(a.priceUnits);
      expect(b.priceUnits / a.priceUnits).toBeLessThanOrEqual(2);
      expect(b.cargo).toBeGreaterThan(a.cargo);
      expect(b.durability).toBeGreaterThan(a.durability);
    }
    expect(s.buildings).toMatchObject({ fishery: 1, lumber_camp: 1, training_grounds: 1 });
    // every class can be built at every Shipyard level
    for (const level of C.effects.shipClassesByShipyardLevel) expect([...level].sort()).toEqual([...SHIP_CLASS_IDS].sort());
    for (const c of SHIP_CLASS_IDS) expect(CFG.ships[c].requires).toEqual({});
  });

  it("the fishery's catch piles up by the hour, stops at its cap and is landed into the food store", () => {
    const s = newGameState(T0);
    const perHour = CFG.effects.catchPerHourByFisheryLevel[0]!;
    expect(pendingCatch(s, T0 + HOUR)).toBe(perHour);
    expect(pendingCatch(s, T0 + HOUR * 100)).toBe(perHour * CFG.effects.catchCapHours);
    const landed = ok(collectCatch(s, T0 + HOUR * 2));
    expect(landed.wallet.food).toBe(s.wallet.food + perHour * 2);
    expect(collectCatch(landed, T0 + HOUR * 2).ok).toBe(false); // nothing new yet
    // a full store only takes what fits
    const nearlyFull = { ...s, wallet: { ...s.wallet, food: foodCap(s) - 5 } };
    expect(ok(collectCatch(nearlyFull, T0 + HOUR * 3)).wallet.food).toBe(foodCap(s));
  });

  it("the lumber camp's felled wood is hauled in up to the wood storage", () => {
    const s = newGameState(T0);
    const perHour = CFG.effects.chopPerHourByLumberLevel[0]!;
    expect(pendingWood(s, T0 + HOUR * 3)).toBe(perHour * 3);
    expect(pendingWood(s, T0 + HOUR * 100)).toBe(perHour * CFG.effects.chopCapHours);
    expect(ok(collectWood(s, T0 + HOUR * 3)).wallet.wood).toBe(s.wallet.wood + perHour * 3);
    const full = { ...s, wallet: { ...s.wallet, wood: matCap(s) } };
    expect(collectWood(full, T0 + HOUR).ok).toBe(false); // nothing is thrown away: it waits until there is room
    const nearlyFull = { ...s, wallet: { ...s.wallet, wood: matCap(s) - 4 } };
    expect(ok(collectWood(nearlyFull, T0 + HOUR)).wallet.wood).toBe(matCap(s));
  });

  it("the Training Grounds trains soldiers over time from the Food store, up to the barracks' room", () => {
    // the Dinghy's crew of 9, 60 Food (set here: the starting Food changes), room for 30
    const s = { ...ok(chooseFirstShip(paid(newGameState(T0), "dinghy"), "dinghy", T0)) };
    s.wallet = { ...s.wallet, food: 60 };
    const crew = CFG.ships.dinghy.crew;
    const rate = CFG.soldiers.trainPerHourByTrainingLevel[0]!;
    const per = CFG.soldiers.foodPerSoldier;
    const later = settle(s, T0 + HOUR * 2);
    expect(later.soldiers).toBe(crew + 2 * rate);
    expect(later.wallet.food).toBe(60 - 2 * rate * per);
    const hungry = settle(s, T0 + HOUR * 10); // 60 Food feed four recruits
    expect(hungry.soldiers).toBe(crew + Math.floor(60 / per));
    expect(hungry.wallet.food).toBe(60 % per);
    const fed = { ...s, wallet: { ...s.wallet, food: 5_000 } };
    const full = settle(fed, T0 + HOUR * 100);
    expect(full.soldiers).toBe(soldiersMax(s));
    // hours spent with full barracks are not banked: losses are not refilled instantly
    expect(settle({ ...full, soldiers: full.soldiers - 5 }, T0 + HOUR * 100 + 1_000).soldiers).toBe(full.soldiers - 5);
  });

  it("ships sail only with their crew, who are away until the ship is home", () => {
    const ghost = ok(chooseFirstShip(paid(newGameState(T0), "ghost_vessel"), "ghost_vessel", T0)); // the ship comes with its crew of 25
    expect(ghost.soldiers).toBe(25);
    expect(startVoyage({ ...ghost, soldiers: 24 }, "s1", "coastal_2h", T0, mulberry(1)).ok).toBe(false); // one pirate short
    const s = ok(chooseFirstShip(paid(newGameState(T0), "dinghy"), "dinghy", T0));
    const sent = ok(startVoyage(s, "s1", "coastal_2h", T0, mulberry(1)));
    expect(sent.ships[0]!.voyage!.crew).toBe(9);
    expect(atSea(sent)).toBe(9);
    expect(readySoldiers(sent)).toBe(0);
  });

  it("voyages cost a few soldiers: the dead are gone, the wounded are back after a few hours", () => {
    const s = ok(chooseFirstShip(paid(newGameState(T0), "dinghy"), "dinghy", T0));
    const sent = ok(startVoyage(s, "s1", "coastal_2h", T0, mulberry(1)));
    const v = sent.ships[0]!.voyage!;
    const rigged = { ...sent, ships: [{ ...sent.ships[0]!, voyage: { ...v, outcome: { ...v.outcome, dead: 1, wounded: 2 } } }] };
    const r = claimVoyage(rigged, "s1", v.endsAt);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.soldiers).toBe(8);
    expect(woundedCount(r.state)).toBe(2);
    expect(readySoldiers(r.state)).toBe(6);
    expect(r.chest).toMatchObject({ dead: 1, wounded: 2 });
    expect(woundedCount(settle(r.state, v.endsAt + gameMs(CFG.soldiers.healHours * 3600)))).toBe(0);
  });

  it("casualties stay low: about 1 % of a crew die and 3 % are wounded per voyage (more when a hazard strikes)", () => {
    let dead = 0;
    let wounded = 0;
    const n = 2_000;
    for (let i = 0; i < n; i++) {
      const o = resolveExpedition(C, C.routes.open_sea_8h, "dinghy", ZERO_UPGRADES, mulberry(i), { crew: 10 });
      dead += o.dead;
      wounded += o.wounded;
    }
    expect(dead).toBeGreaterThan(0);
    expect(dead / n).toBeLessThan(0.3);
    expect(wounded / n).toBeLessThan(0.8);
    const noCrew = resolveExpedition(C, C.routes.open_sea_8h, "dinghy", ZERO_UPGRADES, mulberry(1));
    expect(noCrew.dead + noCrew.wounded).toBe(0);
  });

  it("the Marketplace sells Wood and Food for Gold, within one daily allowance that resets the next day", () => {
    const s = { ...newGameState(T0), wallet: { gold: 400_000, wood: 0, food: 0 } };
    const limit = marketLeft(s, T0);
    expect(limit).toBe(CFG.market.dailyUnitsPerIslandLevel);
    const wood = ok(buyGoods(s, "wood", 100, T0));
    expect(wood.wallet.wood).toBe(100);
    expect(wood.wallet.gold).toBe(400_000 - 100 * CFG.market.goldPerUnit.wood!);
    const food = ok(buyGoods(wood, "food", limit, T0)); // only what is left of today's allowance
    expect(food.wallet.food).toBe(limit - 100);
    expect(food.wallet.gold).toBe(wood.wallet.gold - (limit - 100) * CFG.market.goldPerUnit.food!);
    expect(buyGoods(food, "wood", 1, T0).ok).toBe(false);
    expect(marketLeft(food, T0 + gameMs(24 * 3600))).toBe(limit);
  });


  it("builds ports 2 and 3 (two berths each) once the island level allows, one construction at a time", () => {
    const rich = { ...newGameState(T0), wallet: { gold: 400_000, wood: 1_000, food: 0 } };
    expect(buildPort(rich, T0).ok).toBe(false); // island level 1
    const lv3 = { ...rich, buildings: { ...rich.buildings, captains_house: 2 } }; // port 2 opens at island level 2
    expect(berths(lv3)).toBe(2);
    expect(buildPort(lv3, T0).ok).toBe(false); // it needs a spot on the shore first
    const spot = suggestSpot(islandMap(), lv3.layout, "port", CLASSIC.ports[0]!, 0, "port2")!;
    const started = placePort(lv3, spot, T0);
    if (!started.ok) throw new Error(started.error);
    expect(started.state.construction).toMatchObject({ building: "harbor", toLevel: 2 });
    expect(started.state.wallet.gold).toBe(400_000 - CFG.extraPortCosts[0]!.cost.gold!);
    expect(buildPort(started.state, T0).ok).toBe(false); // builders busy
    const done = settle(started.state, T0 + gameMs(CFG.extraPortCosts[0]!.buildSeconds));
    expect(done.buildings.harbor).toBe(2);
    expect(berths(done)).toBe(4);
    expect(buildPort(done, T0).ok).toBe(false); // port 3 needs island level 4
  });
});
