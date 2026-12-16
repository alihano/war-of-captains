import { describe, expect, it } from "vitest";
import { mulberry } from "@/game/economy/simulate";
import {
  aiDecide,
  AMMO,
  ammoRange,
  BURN_MAX,
  applyFire,
  applyHit,
  applyMine,
  BATTLE_CLASS_IDS,
  BATTLE_CLASSES,
  CHEST,
  CHEST_TIERS,
  chestAverageDiamonds,
  chestOffer,
  rollChest,
  DROP_COOLDOWN,
  ENCOUNTER_IDS,
  ENCOUNTERS,
  encounterLocked,
  FIRE,
  fireSide,
  MINE,
  newShip,
  opponentClass,
  practiceXp,
  reloadSeconds,
  selectAmmo,
  sideToward,
  stepShip,
  takeStore,
  windFactor,
  type World,
} from "@/game/battle/rules";

const sea: World = { wind: 0, land: () => false, center: { x: 0, z: 0 }, radius: 500 };
const seq = (...v: number[]) => {
  let i = 0;
  return () => v[i++ % v.length]!;
};

describe("Sea Battle rules", () => {
  it("matches by class: the opponent always sails the captain's own class", () => {
    expect(BATTLE_CLASS_IDS).toHaveLength(12);
    for (const id of BATTLE_CLASS_IDS) expect(opponentClass(id)).toBe(id);
  });

  it("no class stat carries Gold or a price", () => {
    for (const id of BATTLE_CLASS_IDS) expect(Object.keys(BATTLE_CLASSES[id]).some((k) => /gold|price|usd/i.test(k))).toBe(false);
    expect(typeof practiceXp({ won: true, shots: 10, hits: 5, seconds: 60, hullLeft: 0.5, damageDealt: 1 })).toBe("number");
  });

  it("sails best on a beam reach and slowest into the wind, never stalling", () => {
    const beam = windFactor(Math.PI / 2);
    const run = windFactor(0);
    const close = windFactor((2 * Math.PI) / 3);
    const irons = windFactor(Math.PI);
    expect(beam).toBeGreaterThan(run);
    expect(run).toBeGreaterThan(close);
    expect(close).toBeGreaterThan(irons);
    expect(irons).toBeGreaterThanOrEqual(0.35);
    expect(windFactor(-Math.PI / 2)).toBeCloseTo(beam);
  });

  it("steers: the wheel to starboard turns the bow to starboard; the ship sails on and stops aground", () => {
    const stats = BATTLE_CLASSES.galleon;
    const s = newShip(stats, 0, 0, 0);
    for (let i = 0; i < 40; i++) stepShip(s, stats, { wheel: 1, sail: 3 }, sea, 0.05, 6);
    expect(s.heading).toBeLessThan(0); // starboard lowers the heading
    expect(s.x).toBeGreaterThan(0);

    const reef: World = { ...sea, land: (x) => x > 10 };
    const t = newShip(stats, 0, 0, 0);
    for (let i = 0; i < 200; i++) stepShip(t, stats, { wheel: 0, sail: 3 }, reef, 0.05, 6);
    expect(t.x).toBeLessThan(10);
    expect(t.aground).toBe(true);
  });

  it("keeps ships inside the battle area", () => {
    const stats = BATTLE_CLASSES.sloop;
    const s = newShip(stats, 0, 0, 0);
    const small: World = { ...sea, wind: Math.PI / 2, radius: 20 };
    for (let i = 0; i < 400; i++) stepShip(s, stats, { wheel: 0, sail: 3 }, small, 0.05, 4);
    expect(Math.hypot(s.x, s.z)).toBeLessThanOrEqual(20.0001);
  });

  it("knows which broadside bears: a ship to the south of an east-bound bow lies to starboard", () => {
    const s = newShip(BATTLE_CLASSES.brigantine, 0, 0, 0);
    expect(sideToward(s, 0, 30)).toMatchObject({ side: 1 });
    expect(sideToward(s, 0, 30).off).toBeCloseTo(0);
    expect(sideToward(s, 0, -30).side).toBe(-1);
  });

  it("the AI fires the side that bears when loaded and in range, and closes in from afar", () => {
    const stats = BATTLE_CLASSES.galleon;
    const ai = newShip(stats, 0, 0, 0);
    const abeam = newShip(stats, 0, 35, 0);
    expect(aiDecide(ai, stats, abeam, sea, 6).fire).toBe(1);
    ai.reload[1] = 2;
    expect(aiDecide(ai, stats, abeam, sea, 6).fire).toBeNull();

    const far = newShip(stats, 0, -300, 0); // far to the north: turn to port (wheel below 0)
    const d = aiDecide(newShip(stats, 0, 0, 0), stats, far, sea, 6);
    expect(d.fire).toBeNull();
    expect(d.wheel).toBeLessThan(0);
    expect(d.sail).toBe(3); // full sail
  });

  it("a broadside that all hits does the same share of hull damage whatever the guns, and sinks at 0", () => {
    const stats = BATTLE_CLASSES.man_o_war;
    for (const guns of [4, 14]) {
      const s = newShip(stats, 0, 0, 0);
      for (let i = 0; i < guns; i++) applyHit(s, stats, "round", 1 / guns, seq(0.5));
      expect(stats.hull - s.hull).toBeCloseTo(stats.volley, 5);
    }
    const s = newShip(stats, 0, 0, 0);
    let volleys = 0;
    while (s.sinking === null && volleys < 50) {
      for (let i = 0; i < 10; i++) applyHit(s, stats, "round", 0.1, seq(0.5));
      volleys++;
    }
    expect(s.hull).toBe(0);
    expect(s.sinking).toBe(0);
    expect(volleys).toBeGreaterThanOrEqual(6);
    expect(applyHit(s, stats, "round", 0.1, seq(0.5)).hull).toBe(0); // no more damage once it sinks
  });

  it("three kinds of shot: round holes the hull, chain shreds sails, grape cuts down crew; the lighter shot carries less far", () => {
    const stats = BATTLE_CLASSES.galleon;
    const volley = (ammo: "round" | "chain" | "grape") => {
      const s = newShip(stats, 0, 0, 0);
      applyHit(s, stats, ammo, 1, seq(0.5));
      return { hull: stats.hull - s.hull, sails: stats.sails - s.sails, crew: stats.crew - s.crew };
    };
    const round = volley("round");
    const chain = volley("chain");
    const grape = volley("grape");
    expect(round.hull).toBeGreaterThan(chain.hull);
    expect(round.hull).toBeGreaterThan(grape.hull);
    expect(chain.sails).toBeGreaterThan(round.sails * 3);
    expect(grape.crew).toBeGreaterThan(round.crew * 3);
    expect(ammoRange(stats, "round")).toBeGreaterThan(ammoRange(stats, "chain"));
    expect(ammoRange(stats, "chain")).toBeGreaterThan(ammoRange(stats, "grape"));
    expect(AMMO.grape.pellets).toBeGreaterThan(1);
  });

  it("fire shot sets the ship burning and keeps it burning, takes longer to load and carries between chain and round", () => {
    const stats = BATTLE_CLASSES.galleon;
    const s = newShip(stats, 0, 0, 0);
    applyHit(s, stats, "fire", 0.1, seq(0.5));
    expect(s.burning).toBe(AMMO.fire.ignite);
    for (let i = 0; i < 20; i++) applyHit(s, stats, "fire", 0.01, seq(0.5));
    expect(s.burning).toBeLessThanOrEqual(BURN_MAX);
    const lit = s.hull;
    for (let i = 0; i < 10; i++) stepShip(s, stats, { wheel: 0, sail: 2 }, sea, 0.1, 6);
    expect(s.hull).toBeLessThan(lit);
    expect(ammoRange(stats, "fire")).toBeLessThan(ammoRange(stats, "round"));
    expect(ammoRange(stats, "fire")).toBeGreaterThan(ammoRange(stats, "chain"));
    const g = newShip(stats, 0, 0, 0);
    selectAmmo(g, stats, "fire");
    g.reload[1] = 0;
    g.loaded[1] = "fire";
    fireSide(g, stats, 1);
    expect(g.reload[1]).toBeCloseTo(reloadSeconds(stats, g) * AMMO.fire.reload);
    expect(AMMO.fire.reload).toBeGreaterThan(1);
  });

  it("fewer hands reload slower; torn sails slow the ship and with none left she stops", () => {
    const stats = BATTLE_CLASSES.galleon;
    const reloadAt = (crew: number) => {
      const s = newShip(stats, 0, 0, 0);
      s.crew = stats.crew * crew;
      return reloadSeconds(stats, s);
    };
    expect(reloadAt(1)).toBeCloseTo(stats.reload);
    expect(reloadAt(0.5)).toBeCloseTo(stats.reload * 1.6);
    expect(reloadAt(0)).toBeCloseTo(stats.reload * 4);
    const speedAt = (sails: number) => {
      const s = newShip(stats, 0, 0, Math.PI / 2);
      s.sails = stats.sails * sails;
      for (let i = 0; i < 600; i++) stepShip(s, stats, { wheel: 0, sail: 3 }, sea, 0.1, 6);
      return s;
    };
    const full = speedAt(1).speed;
    const half = speedAt(0.5).speed;
    expect(half).toBeLessThan(full * 0.6);
    expect(half).toBeGreaterThan(full * 0.4);
    const bare = speedAt(0);
    expect(bare.speed).toBeCloseTo(0);
    const at = { x: bare.x, z: bare.z, h: bare.heading };
    for (let i = 0; i < 50; i++) stepShip(bare, stats, { wheel: 1, sail: 3 }, sea, 0.1, 6);
    expect(bare.x).toBeCloseTo(at.x);
    expect(bare.z).toBeCloseTo(at.z);
    expect(bare.heading).toBeCloseTo(at.h);
  });

  it("changing shot reloads a loaded broadside (no instant switching); one still loading just takes the new shot", () => {
    const stats = BATTLE_CLASSES.brigantine;
    const s = newShip(stats, 0, 0, 0);
    expect(fireSide(s, stats, 1)).toBe("round");
    expect(s.reload[1]).toBeCloseTo(reloadSeconds(stats, s));
    const loading = s.reload[1];
    selectAmmo(s, stats, "chain");
    expect(s.reload[1]).toBeCloseTo(loading); // still loading: no extra wait
    expect(s.loaded[1]).toBe("chain");
    expect(s.reload[-1]).toBeGreaterThan(0); // was loaded with round shot: draws it and reloads
    expect(s.loaded[-1]).toBe("chain");
    expect(fireSide(s, stats, -1)).toBeNull(); // not until it is loaded again
  });

  it("bigger ships carry more mines and fire barrels; both go over the side one at a time", () => {
    const order = ["dinghy", "sloop", "brigantine", "galleon", "man_o_war"] as const;
    for (let i = 1; i < order.length; i++) {
      expect(BATTLE_CLASSES[order[i]!].mines).toBeGreaterThanOrEqual(BATTLE_CLASSES[order[i - 1]!].mines);
      expect(BATTLE_CLASSES[order[i]!].barrels).toBeGreaterThanOrEqual(BATTLE_CLASSES[order[i - 1]!].barrels);
    }
    expect(BATTLE_CLASSES.man_o_war.mines + BATTLE_CLASSES.man_o_war.barrels).toBeGreaterThan(BATTLE_CLASSES.dinghy.mines + BATTLE_CLASSES.dinghy.barrels);

    const stats = BATTLE_CLASSES.sloop;
    const s = newShip(stats, 0, 0, 0);
    expect(takeStore(s, "mine")).toBe(true);
    expect(takeStore(s, "mine")).toBe(false); // cooling down
    s.dropCooldown = 0;
    expect(takeStore(s, "mine")).toBe(true);
    s.dropCooldown = 0;
    expect(s.mines).toBe(0);
    expect(takeStore(s, "mine")).toBe(false); // none left
    expect(takeStore(s, "barrel")).toBe(true);
    expect(s.dropCooldown).toBe(DROP_COOLDOWN);
  });

  it("a mine holes the hull; burning oil sets a ship on fire and it keeps burning a while after", () => {
    const stats = BATTLE_CLASSES.galleon;
    const s = newShip(stats, 0, 0, 0);
    applyMine(s, stats);
    expect(stats.hull - s.hull).toBeCloseTo(stats.hull * MINE.hull);
    const before = s.hull;
    applyFire(s, stats, 1);
    expect(s.burning).toBe(FIRE.burnAfter);
    expect(s.hull).toBeLessThan(before);
    const lit = s.hull;
    for (let i = 0; i < 20; i++) stepShip(s, stats, { wheel: 0, sail: 2 }, sea, 0.1, 6);
    expect(s.hull).toBeLessThan(lit); // still burning out of the oil
    expect(s.burning).toBeCloseTo(FIRE.burnAfter - 2, 5);
  });

  it("the AI drops a mine on a chaser, throws a fire barrel close abeam, and loads grapeshot close to a full crew", () => {
    const stats = BATTLE_CLASSES.galleon;
    const ai = newShip(stats, 0, 0, 0);
    const chaser = newShip(stats, -20, 0, 0); // right astern
    expect(aiDecide(ai, stats, chaser, sea, 6).drop).toBe("mine");
    const close = newShip(stats, 0, 18, 0); // close to starboard
    const d = aiDecide(newShip(stats, 0, 0, 0), stats, close, sea, 6);
    expect(d.drop).toBe("barrel");
    expect(d.ammo).toBe("grape");
    const far = aiDecide(newShip(stats, 0, 0, 0), stats, newShip(stats, 0, 50, 0), sea, 6);
    expect(far.ammo).toBe("round");
  });

  it("practice XP is the same for every class: shares, not hits; at most 200 for a win and 50 for a loss", () => {
    const small = practiceXp({ won: true, shots: 20, hits: 10, seconds: 90, hullLeft: 0.4, damageDealt: 1 });
    const big = practiceXp({ won: true, shots: 140, hits: 70, seconds: 90, hullLeft: 0.4, damageDealt: 1 });
    expect(small).toBe(big);
    expect(practiceXp({ won: true, shots: 10, hits: 10, seconds: 30, hullLeft: 1, damageDealt: 1 })).toBe(200);
    expect(practiceXp({ won: false, shots: 300, hits: 300, seconds: 30, hullLeft: 0, damageDealt: 0.99 })).toBeLessThanOrEqual(50);
    expect(practiceXp({ won: false, shots: 0, hits: 0, seconds: 30, hullLeft: 0, damageDealt: 0 })).toBe(10);
  });

  it("the Sea Chart's enemies get harder in order: quicker, steadier guns, more stars and XP, more wins to meet", () => {
    const list = ENCOUNTER_IDS.map((id) => ENCOUNTERS[id]);
    const first = list[0]!;
    expect(first.winsNeeded).toBe(0);
    expect(encounterLocked(first, 0)).toBe(false);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]!;
      const b = list[i]!;
      expect(b.ai.reload).toBeLessThan(a.ai.reload);
      expect(b.ai.spread).toBeLessThan(a.ai.spread);
      expect(b.ai.rangeError).toBeLessThan(a.ai.rangeError);
      expect(b.stars).toBeGreaterThan(a.stars);
      expect(b.xp).toBeGreaterThan(a.xp);
      expect(b.winsNeeded).toBeGreaterThan(a.winsNeeded);
      expect(encounterLocked(b, b.winsNeeded - 1)).toBe(true);
      expect(encounterLocked(b, b.winsNeeded)).toBe(false);
    }
    // a harder enemy's chest is more often the hoard
    for (let i = 1; i < list.length; i++) expect(list[i]!.chestOdds[4]).toBeGreaterThan(list[i - 1]!.chestOdds[4]);
    // even The Admiral misses: no enemy fires perfectly or reloads much faster than the player
    for (const e of list) {
      expect(e.ai.spread).toBeGreaterThan(0);
      expect(e.ai.reload).toBeGreaterThan(0.9);
    }
  });

  it("a sunk enemy's surprise chest: up to the most Diamonds a chest holds, richer from a harder enemy", () => {
    expect(CHEST_TIERS.at(-1)!.diamonds[1]).toBe(CHEST.maxDiamonds);
    const seeded = mulberry(7);
    const r = () => seeded.int(1 << 30) / (1 << 30);
    const mean: number[] = [];
    for (const id of ENCOUNTER_IDS) {
      const e = ENCOUNTERS[id];
      expect(e.chestOdds.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 6);
      let sum = 0;
      for (let i = 0; i < 20_000; i++) {
        const c = rollChest(e, r);
        expect(c.diamonds).toBeGreaterThanOrEqual(CHEST_TIERS[0].diamonds[0]);
        expect(c.diamonds).toBeLessThanOrEqual(CHEST.maxDiamonds);
        expect(Number.isInteger(c.diamonds)).toBe(true);
        sum += c.diamonds;
      }
      mean.push(sum / 20_000);
      expect(Math.abs(sum / 20_000 - chestAverageDiamonds(e))).toBeLessThan(2);
    }
    // a harder enemy's chest holds more on average
    for (let i = 1; i < mean.length; i++) expect(mean[i]!).toBeGreaterThan(mean[i - 1]!);
    // the extremes of the draw: the smallest purse and the hoard
    expect(rollChest(ENCOUNTERS.navy_patrol, () => 0).tier.id).toBe("coins");
    expect(rollChest(ENCOUNTERS.navy_patrol, () => 0.9999999).diamonds).toBe(CHEST.maxDiamonds);
    expect(chestOffer(ENCOUNTERS.the_admiral, CHEST.perDay - 1, r)).not.toBeNull();
    expect(chestOffer(ENCOUNTERS.the_admiral, CHEST.perDay, r)).toBeNull();
    expect(CHEST.floatSeconds).toBeGreaterThan(CHEST.risesAfter);
  });
});
