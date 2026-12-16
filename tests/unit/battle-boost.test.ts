import { describe, expect, it } from "vitest";
import { BATTLE_CLASSES, BOOST, newShip, startBoost, stepShip, type World } from "@/game/battle/rules";

const sea: World = { center: { x: 0, z: 0 }, radius: 100000, wind: Math.PI / 2, land: () => false };

describe("speed boost", () => {
  it("drives the ship faster for a while, then waits for the cooldown", () => {
    const stats = BATTLE_CLASSES.galleon;
    const a = newShip(stats, 0, 0, Math.PI / 2);
    const b = newShip(stats, 0, 0, Math.PI / 2);
    for (let i = 0; i < 300; i++) {
      stepShip(a, stats, { sail: 2, wheel: 0 }, sea, 0.1, 10);
      stepShip(b, stats, { sail: 2, wheel: 0 }, sea, 0.1, 10);
    }
    expect(startBoost(b)).toBe(true);
    expect(startBoost(b)).toBe(false);
    for (let i = 0; i < BOOST.seconds * 10 - 5; i++) {
      stepShip(a, stats, { sail: 2, wheel: 0 }, sea, 0.1, 10);
      stepShip(b, stats, { sail: 2, wheel: 0 }, sea, 0.1, 10);
    }
    expect(b.speed).toBeGreaterThan(a.speed * 1.3);
    // after the cooldown it can go again
    for (let i = 0; i < BOOST.cooldown * 10; i++) stepShip(b, stats, { sail: 2, wheel: 0 }, sea, 0.1, 10);
    expect(startBoost(b)).toBe(true);
  });
});
