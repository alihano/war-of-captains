import { describe, expect, it } from "vitest";
import { bankBattleChests, bankTribute, CFG, newGameState, type GameState, type Result } from "@/components/game/game-state";

const ok = (r: Result): GameState => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
// a moment in the season's first week
const T = Date.parse(CFG.season.start) + 3_600_000;

describe("where the week's Diamonds came from", () => {
  it("chests and tribute are counted apart, and a new week starts from zero", () => {
    let s = newGameState(T);
    s = ok(bankBattleChests(s, 500, T));
    s = ok(bankTribute(s, 120, T));
    s = ok(bankBattleChests(s, 100, T + 1000));
    expect(s.weekSources).toMatchObject({ week: 1, voyages: 0, chests: 600, tribute: 120 });
    const nextWeek = T + CFG.season.weekDays * 86_400_000;
    s = ok(bankTribute(s, 50, nextWeek));
    expect(s.weekSources).toMatchObject({ week: 2, voyages: 0, chests: 0, tribute: 50 });
  });
});
