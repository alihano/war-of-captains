import { describe, expect, it } from "vitest";
import { paid } from "../helpers/first-ship";
import { CLASSIC, classicLayout, islandMap } from "@/components/game3d/island-map";
import { PIER_X, SITES } from "@/components/game3d/terrain";
import { cellAt, centredOn, footprintCells, laneCells, placementProblem, suggestSpot, takenCells, type Placement } from "@/game/placement";
import {
  CFG,
  chooseFirstShip,
  decorLimit,
  decorPrice,
  moveBuilding,
  newGameState,
  placeBuilding,
  placeDecor,
  removeDecor,
  settle,
  soldiersMax,
  type GameState,
  type Result,
} from "@/components/game/game-state";

const T0 = 1_700_000_000_000;
const ok = (r: Result): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const map = islandMap();
/** A new island with its harbour restored and a ship chosen. */
const started = () => ok(chooseFirstShip(paid({ ...newGameState(T0), buildings: { ...newGameState(T0).buildings, harbor: 1 } }, "sloop"), "sloop", T0));

describe("free building placement", () => {
  it("land buildings need dry, open ground: not the sea, not a road, not the old harbour or the lighthouse islet", () => {
    const at = (x: number, z: number) => cellAt(x, z);
    const house = (x: number, z: number): Placement => ({ id: "h", kind: "house", ...centredOn("house", 0, at(x, z).c, at(x, z).r), rot: 0 });
    expect(placementProblem(map, [], suggestSpot(map, [], "house", CLASSIC.houses[0]!, 0, "h")!)).toBeNull();
    expect(placementProblem(map, [], house(0, 60))).toMatch(/water/);
    expect(placementProblem(map, [], house(PIER_X, SITES.pierRoot.z + 2))).toMatch(/harbour|water/);
    expect(placementProblem(map, [], house(SITES.islet.x, SITES.islet.z))).toMatch(/lighthouse/);
    const road = { x: SITES.pierRoot.x, z: SITES.pierRoot.z - 8 }; // the path up from the pier
    expect(placementProblem(map, [], house(road.x, road.z))).toMatch(/road/);
  });

  it("buildings can't overlap, and a coastal building needs open water in front (it can be turned to face the sea)", () => {
    const yard = suggestSpot(map, [], "shipyard", CLASSIC.shipyard, 0, "shipyard")!;
    expect(yard).not.toBeNull();
    expect(laneCells(yard).water.length).toBeGreaterThan(0);
    for (const [c, r] of laneCells(yard).water) expect(map.height(c, r)).toBeLessThan(0.31);
    // turned to face inland, the same spot fails
    expect(placementProblem(map, [], { ...yard, rot: ((yard.rot + 2) % 4) as Placement["rot"] })).not.toBeNull();
    // another building on top of it
    const [c, r] = footprintCells(yard)[0]!;
    const onTop: Placement = { id: "x", kind: "well", c, r, rot: 0 };
    expect(placementProblem(map, [yard], onTop)).toMatch(/Shipyard/);
    // the water in front of it is taken too
    const [lc, lr] = laneCells(yard).water[0]!;
    expect(placementProblem(map, [yard], { id: "y", kind: "well", c: lc, r: lr, rot: 0 })).not.toBeNull();
    expect(takenCells(yard).length).toBe(footprintCells(yard).length + laneCells(yard).beach.length + laneCells(yard).water.length);
  });

  it("every building finds a spot near its classic one", () => {
    for (const kind of ["captains_house", "vault", "shipyard", "fishery", "lumber_camp", "training_grounds", "marketplace", "tavern"] as const) {
      const p = suggestSpot(map, [], kind, CLASSIC[kind], 0, kind);
      expect(p, kind).not.toBeNull();
    }
    expect(suggestSpot(map, [], "port", CLASSIC.ports[0]!, 0, "port2")).not.toBeNull();
  });

  it("placing starts the level 1 where the captain chose; moving costs 1 price unit, can't land on another building or interrupt the builders", () => {
    const s = started();
    const spot = suggestSpot(map, s.layout, "captains_house", CLASSIC.captains_house, 0, "captains_house")!;
    const building = ok(placeBuilding(s, "captains_house", spot, T0));
    expect(building.layout).toEqual([{ id: "captains_house", kind: "captains_house", c: spot.c, r: spot.r, rot: spot.rot }]);
    expect(building.construction).toMatchObject({ building: "captains_house", toLevel: 1 });
    expect(placeBuilding(building, "captains_house", spot, T0).ok).toBe(false); // already placed
    expect(moveBuilding(building, "captains_house", { ...spot, c: spot.c + 8 }, T0).ok).toBe(false); // builders at work
    //
    const settled = settle(building, T0 + 15_000);
    const done = { ...settled, wallet: { ...settled.wallet, gold: 1_000_000 } };
    const away = suggestSpot(map, done.layout, "captains_house", { x: CLASSIC.vault.x, z: CLASSIC.vault.z }, 1, "captains_house")!;
    const moved = ok(moveBuilding(done, "captains_house", away, T0 + 31_000));
    expect(moved.layout[0]).toMatchObject({ c: away.c, r: away.r, rot: 1 });
    expect(moved.wallet.gold).toBe(done.wallet.gold - CFG.moveCost.gold!);
    expect(moved.spentGold).toBe(done.spentGold + CFG.moveCost.gold!);
    // a well can't go on top of it
    const [c, r] = footprintCells(moved.layout[0]!)[0]!;
    expect(placeDecor(moved, "well", { c, r, rot: 0 }, T0).ok).toBe(false);
  });

  it("homes and decorations go up at once and need the Captain's House; the first five homes are free, more cost 5 price units", () => {
    const s = started();
    const spot = suggestSpot(map, s.layout, "house", CLASSIC.houses[0]!, 0)!;
    expect(placeDecor(s, "house", spot, T0).ok).toBe(false); // no Captain's House yet
    const lv1 = { ...s, buildings: { ...s.buildings, captains_house: 1 } };
    expect(decorLimit(lv1, "house")).toBe(CFG.decor.maxHomes);
    expect(CFG.decor.freeHomes).toBe(5);
    let t = lv1;
    for (let i = 0; i < CFG.decor.freeHomes; i++) {
      expect(decorPrice(t, "house")).toEqual({});
      const at = suggestSpot(map, t.layout, "house", CLASSIC.houses[i % CLASSIC.houses.length]!, 0)!;
      t = ok(placeDecor(t, "house", at, T0));
    }
    expect(t.wallet).toEqual(lv1.wallet);
    expect(new Set(t.layout.map((p) => p.id)).size).toBe(t.layout.length); // every decoration has its own id
    // the sixth home costs $5 in PP, counted as PP spent
    expect(decorPrice(t, "house")).toEqual({ gold: 5 * CFG.goldPerPriceUnit });
    const sixth = suggestSpot(map, t.layout, "house", CLASSIC.houses[0]!, 0)!;
    expect(placeDecor({ ...t, wallet: { ...t.wallet, gold: 5 * CFG.goldPerPriceUnit - 1 } }, "house", sixth, T0).ok).toBe(false);
    const paid = ok(placeDecor({ ...t, wallet: { ...t.wallet, gold: 5 * CFG.goldPerPriceUnit } }, "house", sixth, T0));
    expect(paid.wallet.gold).toBe(0);
    expect(paid.spentGold).toBe(t.spentGold + 5 * CFG.goldPerPriceUnit);
    expect(paid.layout.filter((p) => p.kind === "house")).toHaveLength(6);
    expect(decorPrice(t, "well")).toEqual({});
    const home = t.layout.find((p) => p.kind === "house")!;
    const moved = ok(moveBuilding(t, home.id, { ...suggestSpot(map, t.layout, "house", CLASSIC.houses[4]!, 0, home.id)! }, T0));
    expect(moved.wallet).toEqual(t.wallet); // decorations move free
    expect(ok(removeDecor(moved, home.id)).layout.some((p) => p.id === home.id)).toBe(false);
    expect(removeDecor(moved, "nope").ok).toBe(false);
  });

  it("homes give room for pirates: 10 per home; training stops when there is no room", () => {
    const s = { ...started(), buildings: { ...started().buildings, captains_house: 2 } };
    expect(soldiersMax(s)).toBe(0);
    expect(s.soldiers).toBe(CFG.ships.sloop.crew); // the first ship came with its crew
    let t = s;
    for (let i = 0; i < 4; i++) t = ok(placeDecor(t, "house", suggestSpot(map, t.layout, "house", CLASSIC.houses[i]!, 0)!, T0));
    expect(soldiersMax(t)).toBe(4 * CFG.soldiers.perHome);
    expect(CFG.soldiers.perHome).toBe(10);
    // with Training Grounds and plenty of Food, recruits fill the room and stop there
    const trained = settle({ ...t, buildings: { ...t.buildings, training_grounds: 1 }, wallet: { ...t.wallet, food: 10_000 }, trainAt: T0 }, T0 + 48 * 3_600_000);
    expect(trained.soldiers).toBe(soldiersMax(t));
  });

  it("the classic layout puts an older island's buildings, ports and town where they stood", () => {
    const levels = { captains_house: 3, vault: 2, shipyard: 1, fishery: 1, lumber_camp: 1, training_grounds: 1, marketplace: 1, tavern: 1 };
    const l = classicLayout(levels, 3, 3);
    expect(l.filter((p) => p.kind === "port").map((p) => p.id)).toEqual(["port2", "port3"]);
    expect(l.filter((p) => p.kind === "house")).toHaveLength(CLASSIC.houses.length);
    expect(l.find((p) => p.id === "captains_house")).toBeTruthy();
    expect(classicLayout({ captains_house: 1 }, 1, 1).filter((p) => p.kind === "house")).toHaveLength(3);
  });
});
