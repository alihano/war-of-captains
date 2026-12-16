import { describe, expect, it } from "vitest";
import { lairOf, LAIR_LOOP, LORDS, lordById, lordDecide, lordStats, nextLord, tacticAmmo, type LordId } from "@/game/battle/lords";
import { BATTLE_CLASS_IDS, BATTLE_CLASSES, newShip, type World } from "@/game/battle/rules";
import { SEA, seaHeight } from "@/game/battle/sea-map";

const land = (x: number, z: number) => seaHeight(x, z) > -1.3;
const sea: World = { wind: 0, land, center: { x: SEA.x, z: SEA.z }, radius: SEA.r };

describe("the Black Tide", () => {
  it("is ten lords in a fixed order, Blackwater Morrow last", () => {
    expect(LORDS).toHaveLength(10);
    expect(LORDS.map((l) => l.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(LORDS.map((l) => l.id)).size).toBe(10);
    expect(LORDS[9]!.id).toBe("morrow");
    for (const l of LORDS) {
      expect(l.blurb.length).toBeGreaterThan(40);
      expect(l.hint.length).toBeGreaterThan(20);
      expect(l.stars).toBeGreaterThanOrEqual(1);
      expect(l.stars).toBeLessThanOrEqual(5);
    }
  });

  it("each waits in open water: her lair and the loop she cruises are clear of every coast", () => {
    for (const l of LORDS) {
      const c = lairOf(l);
      for (let a = 0; a < 24; a++)
        for (const r of [0, LAIR_LOOP * 0.5, LAIR_LOOP, LAIR_LOOP + 120]) {
          const x = c.x + Math.cos((a / 24) * Math.PI * 2) * r;
          const z = c.z + Math.sin((a / 24) * Math.PI * 2) * r;
          expect(seaHeight(x, z), `${l.id} at ${r} m`).toBeLessThan(-3);
        }
    }
  });

  it("comes out one at a time, in order; none left once all ten seals are taken", () => {
    expect(nextLord([])!.id).toBe("saltjaw");
    expect(nextLord(["saltjaw"])!.id).toBe("annette");
    // a seal taken out of order (a save edited by hand) doesn't skip the ones before it
    expect(nextLord(["annette"])!.id).toBe("saltjaw");
    const nine = LORDS.slice(0, 9).map((l) => l.id);
    expect(nextLord(nine)!.id).toBe("morrow");
    expect(nextLord([...nine, "morrow"] as LordId[])).toBeNull();
  });

  it("is fair at every class: a lord's strength is the same share of the captain's own class", () => {
    const l = lordById("harrow");
    const ratios = BATTLE_CLASS_IDS.map((c) => lordStats(l, BATTLE_CLASSES[c], "lord").hull / BATTLE_CLASSES[c].hull);
    for (const r of ratios) expect(r).toBeCloseTo(ratios[0]!, 1);
    // the first is the weakest and Morrow the strongest (hull × weight of a broadside ÷ reload, her company counted)
    const power = (x: (typeof LORDS)[number]) => ((x.k.hull * x.k.volley) / x.k.reload) * (x.company.twin ? 2 : 1) + x.company.escorts * 0.6;
    const p = LORDS.map(power);
    expect(Math.min(...p)).toBe(p[0]);
    expect(Math.max(...p)).toBe(p[9]);
    // an escort is weaker than her lady
    const duval = lordById("duval");
    expect(lordStats(duval, BATTLE_CLASSES.galleon, "escort").hull).toBeLessThan(lordStats(duval, BATTLE_CLASSES.galleon, "lord").hull);
  });

  it("fights her own way: the wasp cuts sails with chain, the furnace burns, the ram drives straight in", () => {
    const base = BATTLE_CLASSES.galleon;
    const target = newShip(base, 0, 0, 0);
    const annette = lordStats(lordById("annette"), base, "lord");
    expect(tacticAmmo("chain", annette.range * 0.4, annette, target)).toBe("chain");
    const furnace = lordStats(lordById("furnace"), base, "lord");
    expect(tacticAmmo("fire", furnace.range * 0.3, furnace, target)).toBe("fire");
    target.burning = 5;
    expect(tacticAmmo("fire", furnace.range * 0.1, furnace, target)).toBe("grape");
    // the ram, far off in open water, heading away from his prey: he puts his wheel over towards her
    const c = lairOf(lordById("ironhand"));
    const ironhand = lordStats(lordById("ironhand"), base, "lord");
    const me = newShip(ironhand, c.x, c.z, 0);
    const prey = newShip(base, c.x, c.z + 200, 0);
    const dec = lordDecide(lordById("ironhand"), me, ironhand, prey, sea, 8);
    expect(Math.abs(dec.wheel)).toBeGreaterThan(0.5);
    expect(dec.sail).toBe(3);
  });
});
