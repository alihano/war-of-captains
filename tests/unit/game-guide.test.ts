import { describe, expect, it } from "vitest";
import { paid } from "../helpers/first-ship";
import { CLASSIC, islandMap } from "@/components/game3d/island-map";
import { currentGuideStep, GUIDE_STEPS, guideIntroDue, HANDBOOK } from "@/components/game/guide";
import { buildPort, chooseFirstShip, collectCatch, collectWood, newGameState, placeBuilding, placeDecor, setTrainKind, settle, type GameState, type Result } from "@/components/game/game-state";
import { suggestSpot } from "@/game/placement";

const T0 = 1_700_000_000_000;
const ok = (r: Result): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const map = islandMap();
/** A new island whose captain read the welcome, restored the harbour and chose a Dinghy. */
const started = () => {
  const s = newGameState(T0);
  return ok(chooseFirstShip(paid(settle(ok(buildPort({ ...s, guide: { seen: ["intro"], off: false } }, T0)), T0 + 15_000), "dinghy"), "dinghy", T0 + 15_000));
};

describe("first-time guide", () => {
  it("a new island opens with the welcome; the steps start once the first ship is chosen", () => {
    const s = newGameState(T0);
    expect(guideIntroDue(s)).toBe(true);
    expect(currentGuideStep(s)).toBeNull(); // the harbour and the ship list come first
    expect(guideIntroDue({ ...s, guide: { seen: ["intro"], off: false } })).toBe(false);
    expect(currentGuideStep(started())?.id).toBe("captains_house");
  });

  it("walks through every first building and a home, and never sends the ship away; each step is done as soon as it starts", () => {
    let s = started();
    let t = T0 + 15_000;
    const order: string[] = [];
    for (let i = 0; i < 20; i++) {
      const step = currentGuideStep(s);
      if (!step || step.id === "done") break;
      order.push(step.id);
      expect(step.text.length).toBeGreaterThan(40); // says what it is for
      if (step.id === "homes") s = ok(placeDecor(s, "house", suggestSpot(map, s.layout, "house", CLASSIC.houses[0]!, 0)!, t));
      // The guide also has the captain haul wood, land the catch and train pirates — done when the island
      // shows it — and reads out the Sea Battle and the weekly race
      else if (step.id === "wood") {
        t += 3_600_000;
        s = ok(collectWood(settle(s, t), t));
      } else if (step.id === "fish") {
        t += 3_600_000;
        s = ok(collectCatch(settle(s, t), t));
      } else if (step.id === "train") s = ok(setTrainKind(s, "deckhand", t)); else if (step.id === "race" || step.id === "gold") {
        expect(step.done).toBeUndefined();
        s = { ...s, guide: { ...s.guide!, seen: [...s.guide!.seen, step.id] } };
      } else if (step.id === "battle") {
        // the last task: done only once the captain has set sail (the island marks it then), not by reading it
        expect(step.go?.href).toBe("/battle");
        expect(step.done!(s)).toBe(false);
        s = { ...s, guide: { ...s.guide!, seen: [...s.guide!.seen, "battle"] } };
        expect(step.done!(s)).toBe(true);
      } else {
        const id = step.id as keyof typeof CLASSIC & Parameters<typeof placeBuilding>[1];
        s = ok(placeBuilding(s, id, suggestSpot(map, s.layout, id, CLASSIC[id] as { x: number; z: number }, 0, id)!, t));
        // the next step shows while this one goes up
        expect(currentGuideStep(s)?.id).not.toBe(step.id);
        t += 15_000;
        s = settle(s, t);
      }
    }
    expect(order).toEqual(GUIDE_STEPS.filter((st) => st.id !== "done").map((st) => st.id));
    expect(order).not.toContain("voyage");
    expect(order.at(-1)).toBe("battle"); // the Sea Battle is the guide's last task
    expect(s.ships.every((sh) => !sh.voyage)).toBe(true); // the ship is still home for the Sea Battle step
    expect(currentGuideStep(s)?.id).toBe("done");
    expect(currentGuideStep({ ...s, guide: { seen: ["intro", "gold", "battle", "race", "done"], off: false } })).toBeNull();
  });

  it("the handbook covers every part of the game, each in a few lines", () => {
    expect(HANDBOOK.map((t) => t.id)).toEqual(["island", "wood", "fish", "pirates", "voyages", "ships", "gold", "battle", "missions", "race", "clans"]);
    for (const t of HANDBOOK) {
      expect(t.lines.length).toBeGreaterThan(0);
      for (const line of t.lines) expect(line).not.toMatch(/undefined|NaN|\$\{/);
    }
  });

  it("skipping hides it; islands saved before the guide don't get it", () => {
    const s = started();
    expect(currentGuideStep({ ...s, guide: { seen: ["intro"], off: true } })).toBeNull();
    expect(guideIntroDue({ ...newGameState(T0), guide: { seen: [], off: true } })).toBe(false);
    const { guide: _, ...old } = s;
    expect(currentGuideStep(old)).toBeNull();
    expect(guideIntroDue(old)).toBe(false);
  });
});

describe("the repair tip", () => {
  it("comes up once a ship in harbour is badly damaged — even after the first steps — and goes once she is repaired", async () => {
    const { applyBattleHulls, repairShip } = await import("@/components/game/game-state");
    const base = { ...started(), guide: { seen: ["intro"], off: true } };
    expect(currentGuideStep(base)).toBeNull();
    const hurt = ok(applyBattleHulls(base, { [base.ships[0]!.id]: 0.3 }, T0));
    expect(currentGuideStep(hurt)?.id).toBe("repair");
    expect(currentGuideStep(hurt)?.target).toEqual({ dock: "fleet" });
    const fixed = ok(repairShip({ ...hurt, diamonds: 10_000, wallet: { ...hurt.wallet, wood: 10_000 } }, hurt.ships[0]!.id, T0));
    expect(currentGuideStep(fixed)).toBeNull();
    // it was shown once: later damage doesn't bring it back
    expect(currentGuideStep(ok(applyBattleHulls(fixed, { [fixed.ships[0]!.id]: 0.2 }, T0)))).toBeNull();
  });
});
