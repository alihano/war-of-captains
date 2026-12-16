import { describe, expect, it } from "vitest";
import { paid } from "../helpers/first-ship";
import { applyBattleHulls, CFG, chooseFirstShip, newGameState, repairShip, type GameState, type Result } from "@/components/game/game-state";
import { repairCost, shipStats } from "@/game/rules";

// A damaged ship could sail off again undamaged — the Sea Battle's damage stays until she is repaired,
// and repairs are paid in Diamonds and Wood
const T0 = 1_800_000_000_000;
const ok = (r: Result): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const island = () => {
  const s = newGameState(T0);
  return ok(chooseFirstShip(paid({ ...s, buildings: { ...s.buildings, harbor: 1 } }, "sloop"), "sloop", T0));
};

describe("the Sea Battle's damage comes home", () => {
  it("sets the ship's hull to what she had left; a sunk ship comes home a wreck", () => {
    const s = island();
    const sh = s.ships[0]!;
    const max = shipStats(CFG, sh.cls, sh.up).durability;
    const hurt = ok(applyBattleHulls(s, { [sh.id]: 0.4 }, T0));
    expect(hurt.ships[0]!.durability).toBe(Math.round(max * 0.4));
    const wreck = ok(applyBattleHulls(s, { [sh.id]: 0 }, T0));
    expect(wreck.ships[0]!.durability).toBe(0);
    expect(applyBattleHulls(s, { nobody: 0.2 }, T0).ok).toBe(false);
  });

  it("is repaired with Diamonds and Wood, not Gold", () => {
    const s = ok(applyBattleHulls(island(), { s1: 0.5 }, T0));
    const sh = s.ships[0]!;
    const max = shipStats(CFG, sh.cls, sh.up).durability;
    const cost = repairCost(CFG, { buildings: s.buildings } as never, sh.cls, max - sh.durability);
    expect(cost.diamonds).toBeGreaterThan(0);
    expect(cost.wood).toBeGreaterThan(0);
    expect(repairShip({ ...s, diamonds: cost.diamonds - 1 }, sh.id, T0).ok).toBe(false);
    const rich = { ...s, diamonds: cost.diamonds + 5, wallet: { ...s.wallet, gold: 0, wood: cost.wood + 3 } };
    const fixed = ok(repairShip(rich, sh.id, T0));
    expect(fixed.ships[0]!.durability).toBe(max);
    expect(fixed.diamonds).toBe(5);
    expect(fixed.wallet.wood).toBe(3);
    expect(fixed.wallet.gold).toBe(0);
  });
});

describe("the harbour master's credit", () => {
  it("a captain whose only ship is a wreck and who has no Diamonds can still patch her up for Wood", async () => {
    const pv = await import("@/components/game/game-state");
    let s = pv.newGameState(0);
    s = { ...s, buildings: { ...s.buildings, harbor: 1 } };
    s = (pv.chooseFirstShip(paid(s, "dinghy"), "dinghy", 0) as { state: typeof s }).state;
    s = (pv.applyBattleHulls(s, { [s.ships[0]!.id]: 0 }, 0) as { state: typeof s }).state;
    s = { ...s, diamonds: 0, wallet: { ...s.wallet, wood: 500 } };
    const q = pv.repairQuote(s, s.ships[0]!);
    expect(q).toMatchObject({ credit: true, diamonds: 0 });
    const r = pv.repairShip(s, s.ships[0]!.id, 0);
    expect(r.ok).toBe(true);
    // with Diamonds enough, she is repaired at the full price
    expect(pv.repairQuote({ ...s, diamonds: 1_000 }, s.ships[0]!).credit).toBe(false);
  });
});
