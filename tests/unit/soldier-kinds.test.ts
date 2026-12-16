import { describe, expect, it } from "vitest";
import { GAME_CONFIG_V1 as CFG } from "@/game/config/v1";
import { withCrew, BATTLE_CLASSES, applyHit, newShip } from "@/game/battle/rules";

// Deckhand / Able Seaman / Veteran — stronger only in the Sea Battle, and the stronger the harder to kill
describe("soldier kinds", () => {
  it("dearer, slower and later the stronger they are, and harder to kill", () => {
    const k = CFG.soldiers.kinds;
    expect(k.deckhand.trainingLevel).toBeLessThan(k.able.trainingLevel);
    expect(k.able.trainingLevel).toBeLessThan(k.veteran.trainingLevel);
    expect(k.deckhand.foodX).toBeLessThan(k.able.foodX);
    expect(k.able.foodX).toBeLessThan(k.veteran.foodX);
    expect(k.deckhand.casualtyBp).toBeGreaterThan(k.able.casualtyBp);
    expect(k.able.casualtyBp).toBeGreaterThan(k.veteran.casualtyBp);
    expect(k.deckhand.battle).toBe(0);
    expect(k.veteran.battle).toBeGreaterThan(k.able.battle);
  });
  it("a seasoned crew reloads faster and loses fewer hands to grapeshot", () => {
    const base = Object.values(BATTLE_CLASSES)[0]!;
    const vets = withCrew(base, 1);
    expect(withCrew(base, 0)).toBe(base);
    expect(vets.reload).toBeLessThan(base.reload);
    const a = newShip(base, 0, 0, 0), b = newShip(vets, 0, 0, 0);
    const lossA = applyHit(a, base, "grape", 1, () => 0.5).crew;
    const lossB = applyHit(b, vets, "grape", 1, () => 0.5).crew;
    expect(lossB).toBeCloseTo(lossA * 0.5, 5);
  });
});
