import { describe, expect, it } from "vitest";
import { BATTLE_CLASS_IDS, BATTLE_CLASSES, CHEST, CHEST_TIERS, chestOffer, hullOverlap, newShip, stepShip, type World } from "@/game/battle/rules";
import { ALL_ISLES, CHART_H, CHART_W, SCALE, coastPoint, coastRatio, HAUNT, HOME, ISLE_SHAPES, isleHeight, PORTS, regionAt, SEA, seaHeight, toChart, toWorld } from "@/game/battle/sea-map";
import { fleeDecide, MISSION_KINDS, MISSIONS, NPCS, npcStats, patrolPoint, planMission, steerFor, strikesNow, type NpcType } from "@/game/battle/world";
import { SHIP_CLASS_IDS } from "@/game/config/types";

/** A small seeded random source for the tests. */
const mulberry = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const land = (x: number, z: number) => seaHeight(x, z) > -1.3;
const sea: World = { wind: 0, land, center: { x: SEA.x, z: SEA.z }, radius: SEA.r };

describe("the open sea", () => {
  it("is the Sea Chart's geography in 3D: Port Haven where the chart puts it, every island on the chart in the sea", () => {
    const home = toWorld(HOME.x, HOME.y);
    expect(Math.hypot(home.x - 12, home.z - 6)).toBeLessThan(1);
    const back = toChart(1234, -567);
    const again = toWorld(back.x, back.y);
    expect(again.x).toBeCloseTo(1234);
    expect(again.z).toBeCloseTo(-567);
    // the sea is kilometres across
    expect(SEA.r).toBeGreaterThan(1500);
    for (const i of ALL_ISLES) {
      expect(i.x).toBeGreaterThanOrEqual(0);
      expect(i.x).toBeLessThanOrEqual(CHART_W);
      expect(i.y).toBeGreaterThanOrEqual(0);
      expect(i.y).toBeLessThanOrEqual(CHART_H);
    }
    expect(ALL_ISLES.length).toBeGreaterThanOrEqual(16);
  });

  it("is so big a ship's movement barely shows on the chart, and the islands are many minutes apart", () => {
    // the fastest ship takes more than 3 s to cross one chart unit (a pixel or less on the map)
    const fastest = Math.max(...BATTLE_CLASS_IDS.map((c) => BATTLE_CLASSES[c].maxSpeed));
    expect(SCALE / fastest).toBeGreaterThan(3);
    // from Port Haven to the nearest named island is minutes at full sail (the real Caribbean: Isla de
    // la Juventud, nearly five)
    const home = toWorld(HOME.x, HOME.y);
    const nearest = Math.min(...ALL_ISLES.filter((i) => i.name).map((i) => { const w = toWorld(i.x, i.y); return Math.hypot(w.x - home.x, w.z - home.z); }));
    expect(nearest / fastest / 60).toBeGreaterThan(4);
    expect(SEA.r * 2).toBeGreaterThan(25000);
  });

  it("islands rise from the deep: land in the middle, a beach on the coast, deep water well out", () => {
    for (const sh of ISLE_SHAPES) {
      expect(isleHeight(sh, sh.x, sh.z)).toBeGreaterThan(2);
      expect(land(sh.x, sh.z)).toBe(true);
      for (const t of [0, 1.3, 2.9, 4.4]) {
        const shore = coastPoint(sh, t, 1);
        expect(coastRatio(sh, shore.x, shore.z)).toBeCloseTo(1, 5);
        const out = coastPoint(sh, t, 1.6);
        expect(land(out.x, out.z)).toBe(false);
      }
    }
    // open water between them (the middle of the Caribbean)
    const mid = toWorld(640, 560);
    expect(seaHeight(mid.x, mid.z)).toBe(-10);
  });

  it("every region has its waters, and its patrol keeps off its own island", () => {
    for (const id of Object.keys(HAUNT) as (keyof typeof HAUNT)[]) {
      const h = toWorld(HAUNT[id].x, HAUNT[id].y);
      expect(regionAt(h.x, h.z)).toBe(id);
      for (let t = 0; t < 600; t += 37) {
        const p = patrolPoint(id, t);
        expect(land(p.x, p.z), `${id} at t ${t}`).toBe(false);
      }
    }
  });

  it("mission ships can't be bought: none of them is a ship class", () => {
    for (const t of Object.keys(NPCS) as NpcType[]) expect(SHIP_CLASS_IDS as readonly string[]).not.toContain(t);
    expect(MISSION_KINDS).toEqual(["packet", "treasure", "royal"]);
  });

  it("is fair at every class: a mission ship's strength is the same share of the captain's own class", () => {
    for (const t of ["treasure", "packet", "royal"] as const) {
      const ratios = BATTLE_CLASS_IDS.map((c) => npcStats(t, BATTLE_CLASSES[c]).hull / BATTLE_CLASSES[c].hull);
      for (const r of ratios) expect(r).toBeCloseTo(ratios[0]!, 1);
    }
    // the treasure galleon is tough and slow, the packet quick and lightly armed, the king's ship the strongest
    const g = BATTLE_CLASSES.galleon;
    expect(npcStats("treasure", g).hull).toBeGreaterThan(g.hull);
    expect(npcStats("treasure", g).maxSpeed).toBeLessThan(g.maxSpeed);
    expect(npcStats("packet", g).volley).toBeLessThan(g.volley * 0.5);
    expect(npcStats("royal", g).volley).toBeGreaterThan(g.volley);
    expect(npcStats("navy", g)).toEqual(g);
  });

  it("the merchantmen strike their colours when beaten; the king's ship and the navy never do", () => {
    const g = BATTLE_CLASSES.galleon;
    for (const t of ["packet", "treasure"] as const) {
      const stats = npcStats(t, g);
      const s = newShip(stats, 0, 0, 0);
      expect(strikesNow(t, s, stats)).toBe(false);
      s.hull = stats.hull * 0.2;
      expect(strikesNow(t, s, stats)).toBe(true);
    }
    for (const t of ["royal", "navy"] as const) {
      const stats = npcStats(t, g);
      const s = newShip(stats, 0, 0, 0);
      s.hull = 1;
      s.crew = 0;
      expect(strikesNow(t, s, stats)).toBe(false);
    }
  });

  it("missions are posted out at sea, off the islands and well away from the captain, bound for a real port", () => {
    const r = mulberry(5);
    const from = toWorld(HOME.x, HOME.y);
    for (let i = 0; i < 60; i++) {
      for (const kind of MISSION_KINDS) {
        const p = planMission(kind, from, land, r);
        expect(land(p.x, p.z)).toBe(false);
        expect(Math.hypot(p.x - from.x, p.z - from.z)).toBeGreaterThan(500);
        expect(Math.hypot(p.x - SEA.x, p.z - SEA.z)).toBeLessThan(SEA.r);
        expect(PORTS.some((q) => q.name === p.to.name)).toBe(true);
      }
    }
  });

  it("chests keep the surprise-chest rules: at most the most Diamonds each, at most the day's count; the treasure galleon's are the richest", () => {
    const r = mulberry(9);
    for (const kind of MISSION_KINDS) {
      const odds = MISSIONS[kind].chestOdds;
      expect(odds.reduce((a, b) => a + b, 0)).toBe(100);
      for (let i = 0; i < 400; i++) expect(chestOffer({ chestOdds: odds }, 0, r)!.diamonds).toBeLessThanOrEqual(CHEST.maxDiamonds);
      expect(chestOffer({ chestOdds: odds }, CHEST.perDay, r)).toBeNull();
    }
    const hoard = CHEST_TIERS.length - 1;
    expect(MISSIONS.treasure.chestOdds[hoard]!).toBeGreaterThan(MISSIONS.packet.chestOdds[hoard]!);
    expect(MISSIONS.treasure.chestOdds[hoard]!).toBeGreaterThanOrEqual(MISSIONS.royal.chestOdds[hoard]!);
  });

  it("a ship steering for a point keeps off the land on the way", () => {
    const stats = BATTLE_CLASSES.brigantine;
    // from west of Grand Cayman to the far side of it: the island is in the way
    const sh = ISLE_SHAPES[ALL_ISLES.findIndex((i) => i.name === "Grand Cayman")]!;
    const s = newShip(stats, sh.x - sh.R * sh.stretch - 80, sh.z, 0);
    const goal = { x: sh.x + sh.R * sh.stretch + 120, z: sh.z };
    let grounded = 0;
    for (let i = 0; i < 4000; i++) {
      const dec = steerFor(s, Math.atan2(-(goal.z - s.z), goal.x - s.x), sea, 4, 3);
      stepShip(s, stats, dec, sea, 0.1, 4);
      if (s.aground) grounded++;
    }
    // (a brush or two with the shore at most: under 10 s of 400)
    expect(grounded).toBeLessThan(100);
  });

  it("a merchantman runs from the captain", () => {
    const stats = npcStats("packet", BATTLE_CLASSES.sloop);
    const p = newShip(BATTLE_CLASSES.sloop, SEA.x, SEA.z, 0);
    const m = newShip(stats, SEA.x + 60, SEA.z, Math.PI);
    const d0 = Math.hypot(m.x - p.x, m.z - p.z);
    for (let i = 0; i < 300; i++) stepShip(m, stats, fleeDecide(m, stats, p, sea, 4, null), sea, 0.1, 4);
    expect(Math.hypot(m.x - p.x, m.z - p.z)).toBeGreaterThan(d0 + 60);
  });
});

describe("hulls that touch", () => {
  it("long hulls side by side overlap only when their sides meet; bow to stern only when the ends meet", () => {
    const a = { x: 0, z: 0, heading: 0, half: 7, beam: 2 };
    // abeam, 3.9 m apart: the sides (2 + 2) cross
    expect(hullOverlap(a, { ...a, z: 3.9 })).not.toBeNull();
    expect(hullOverlap(a, { ...a, z: 4.1 })).toBeNull();
    // in line: a circle test would let a 15 m hull sit 9 m behind another; the hulls really meet under 14 m
    expect(hullOverlap(a, { ...a, x: 13.9 })).not.toBeNull();
    expect(hullOverlap(a, { ...a, x: 14.1 })).toBeNull();
    // crossing at right angles
    expect(hullOverlap(a, { x: 0, z: 8.5, heading: Math.PI / 2, half: 7, beam: 2 })).not.toBeNull();
    expect(hullOverlap(a, { x: 0, z: 9.5, heading: Math.PI / 2, half: 7, beam: 2 })).toBeNull();
  });

  it("pushes them apart the shallowest way, from a towards b", () => {
    const a = { x: 0, z: 0, heading: 0, half: 7, beam: 2 };
    const o = hullOverlap(a, { ...a, z: 3 })!;
    expect(o.depth).toBeCloseTo(1);
    expect(o.nz).toBeCloseTo(1);
    expect(Math.abs(o.nx)).toBeLessThan(1e-9);
  });
});

describe("ships and the rocks", () => {
  it("a ship passing close by a rock brushes along it — her side never goes into it", () => {
    const rock: World = { wind: 0, land: (x, z) => Math.hypot(x, z) < 20, center: { x: 0, z: 0 }, radius: 5000 };
    const stats = BATTLE_CLASSES.galleon;
    const s = newShip(stats, -120, 19, 0);
    let closest = Infinity;
    for (let i = 0; i < 1200; i++) {
      stepShip(s, stats, { wheel: 0, sail: 3 }, rock, 0.05, 6);
      closest = Math.min(closest, Math.hypot(s.x, s.z));
    }
    // her centre stays a beam's width off the rock (beam ≈ 0.3 of half her length), and she gets past it
    expect(closest).toBeGreaterThan(20 + 6 * 0.3 * 0.9);
    expect(s.x).toBeGreaterThan(20);
  });

  it("head-on, she is stopped at the rock, not inside it", () => {
    const rock: World = { wind: 0, land: (x, z) => Math.hypot(x, z) < 20, center: { x: 0, z: 0 }, radius: 5000 };
    const stats = BATTLE_CLASSES.galleon;
    const s = newShip(stats, -120, 0, 0);
    for (let i = 0; i < 1200; i++) stepShip(s, stats, { wheel: 0, sail: 3 }, rock, 0.05, 6);
    expect(Math.hypot(s.x, s.z)).toBeGreaterThan(20 + 6 * 0.9);
  });
});
