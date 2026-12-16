import { describe, expect, it } from "vitest";
import { aiDecide, BATTLE_CLASSES, newShip, stepShip, STANDOFF, type World } from "@/game/battle/rules";
import { LORDS, lordDecide, lordStats } from "@/game/battle/lords";

// With ten lords at sea the pirates sailed away from the captain — they should close in and fight
const sea: World = { wind: 0, land: () => false, center: { x: 0, z: 0 }, radius: 2000 };

/** The average distance an AI ship keeps over two minutes from a captain sailing slowly in a straight line. */
function keeps(decide: typeof aiDecide | ((...a: Parameters<typeof aiDecide>) => ReturnType<typeof aiDecide>), stats = BATTLE_CLASSES.brigantine) {
  const me = newShip(BATTLE_CLASSES.brigantine, 0, 0, 0);
  const ai = newShip(stats, 260, 120, Math.PI);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < 1200; i++) {
    stepShip(me, BATTLE_CLASSES.brigantine, { wheel: 0, sail: 1 }, sea, 0.1, 6);
    const d = decide(ai, stats, me, sea, 6);
    stepShip(ai, stats, d, sea, 0.1, 6);
    if (i > 300) {
      sum += Math.hypot(ai.x - me.x, ai.z - me.z);
      n++;
    }
  }
  return sum / n;
}

describe("the pirate lords fight close", () => {
  it("a lord keeps much closer than the common gunnery does", () => {
    const standoff = keeps((a, s, t, w, h) => aiDecide(a, s, t, w, h, STANDOFF));
    for (const l of LORDS) {
      const stats = lordStats(l, BATTLE_CLASSES.brigantine, "lord");
      const brawl = keeps((a, s, t, w, h) => lordDecide(l, a, s, t, w, h), stats);
      expect(brawl, l.id).toBeLessThan(standoff * 0.8);
    }
  });
});
