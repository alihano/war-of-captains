import { describe, expect, it } from "vitest";
import { ALL_ISLES, FORT_ISLETS, LAND_FIELDS, seaHeight } from "@/game/battle/sea-map";
import { groundOf, harbourSites, inFort, SITE_BROADSIDES, stoneHit } from "@/game/battle/sites";

// The towns and forts on the chart can be taken; 1–3 guard ships each; forts right on the sea, some on
// a little island in front of the town
describe("the harbours that can be taken", () => {
  const sites = harbourSites();
  it("every town and fort of the sea is one, each with 1–3 guards", () => {
    const want = ALL_ISLES.filter((i) => i.port === "town" || i.port === "fort").length + LAND_FIELDS.reduce((a, f) => a + f.land.towns.length, 0);
    expect(sites).toHaveLength(want);
    for (const s of sites) expect([1, 2, 3]).toContain(s.guards);
    expect(new Set(sites.map((s) => s.guards)).size).toBe(3);
  });

  it("forts stand on dry ground at the water's edge, or on an islet off the town that ships can't sail through", () => {
    let onIslets = 0;
    for (const s of sites) {
      const g = groundOf(s);
      expect(g(s.fx, s.fz), s.name).toBeGreaterThan(0);
      if (s.islet) {
        onIslets++;
        expect(FORT_ISLETS).toContain(s.islet);
        expect(seaHeight(s.islet.x, s.islet.z)).toBeGreaterThan(0);
        // open water between the islet and the shore's town
        expect(Math.hypot(s.islet.x - s.sx, s.islet.z - s.sz)).toBeGreaterThan(s.islet.r);
      }
    }
    expect(onIslets).toBeGreaterThan(3);
    expect(onIslets).toBeLessThan(sites.length);
  });

  it("a fort falls to its number of broadsides of round shot, whatever the class", () => {
    const s = sites.find((x) => x.kind === "fort")!;
    expect(inFort(s, s.fx, s.fz)).toBe(true);
    expect(inFort(s, s.fx + s.ox * (s.half + 20), s.fz + s.oz * (s.half + 20))).toBe(false);
    let hp = SITE_BROADSIDES.fort;
    let broadsides = 0;
    while (hp > 1e-9) {
      for (let i = 0; i < 10; i++) hp -= stoneHit("round", 1 / 10);
      broadsides++;
    }
    expect(broadsides).toBe(SITE_BROADSIDES.fort);
    expect(stoneHit("grape", 1)).toBeLessThan(stoneHit("round", 1));
  });
});

describe("a port the captain holds", () => {
  it("is his until the crown attacks 6–10 hours later; under attack for 45 minutes; then lost unless defended", async () => {
    const { ATTACK_MS, HOLD_MS, heldStatus, nextAttack } = await import("@/game/battle/sites");
    const t0 = 1_800_000_000_000;
    const lo = nextAttack(t0, () => 0);
    const hi = nextAttack(t0, () => 0.999999);
    expect(lo - t0).toBe(HOLD_MS[0]);
    expect(hi - t0).toBeGreaterThan(HOLD_MS[1] - 1000);
    expect(HOLD_MS[0]).toBeGreaterThan(2 * 3_600_000);
    const h = { since: t0, attackAt: lo };
    expect(heldStatus(h, lo - 1)).toBe("held");
    expect(heldStatus(h, lo)).toBe("attacked");
    expect(heldStatus(h, lo + ATTACK_MS - 1)).toBe("attacked");
    expect(heldStatus(h, lo + ATTACK_MS)).toBe("lost");
  });
});
