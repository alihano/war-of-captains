import { describe, expect, it } from "vitest";
import { GAME_CONFIG_V1 as CFG } from "@/game/config/v1";
import { diamondsFor, seasonWeek, timeLeft } from "@/game/season";
import { bankBattleChests, newGameState, weekDiamondsOf, type GameState } from "@/components/game/game-state";

// Diamonds come with every Gold brought home and rank the weekly race; weeks run from the season's start
const START = Date.parse(CFG.season.start);
const DAY = 86_400_000;

describe("season weeks", () => {
  it("counts weeks of seven days from the launch, practice before it and over after the last", () => {
    expect(seasonWeek(CFG, START - 1)).toMatchObject({ week: 0, phase: "before", endsAt: START });
    expect(seasonWeek(CFG, START)).toMatchObject({ week: 1, phase: "running", startsAt: START, endsAt: START + 7 * DAY });
    expect(seasonWeek(CFG, START + 7 * DAY - 1).week).toBe(1);
    expect(seasonWeek(CFG, START + 7 * DAY).week).toBe(2);
    const end = START + CFG.season.weeks * 7 * DAY;
    expect(seasonWeek(CFG, end - 1)).toMatchObject({ week: CFG.season.weeks, phase: "running" });
    expect(seasonWeek(CFG, end)).toMatchObject({ week: CFG.season.weeks + 1, phase: "over" });
  });

  it("gives one Diamond per 100 Gold, whole Diamonds only", () => {
    expect(diamondsFor(CFG, 0)).toBe(0);
    expect(diamondsFor(CFG, 99)).toBe(0);
    expect(diamondsFor(CFG, 100)).toBe(1);
    expect(diamondsFor(CFG, 17_077)).toBe(170);
    expect(diamondsFor(CFG, -5)).toBe(0);
  });

  it("reads the time left", () => {
    expect(timeLeft(2 * DAY + 4 * 3_600_000 + 60_000)).toBe("2d 4h");
    expect(timeLeft(3 * 3_600_000 + 12 * 60_000)).toBe("3h 12m");
    expect(timeLeft(45 * 60_000)).toBe("45m");
  });
});

describe("Diamonds on the island", () => {
  const island = (at: number): GameState => {
    const s = newGameState(at);
    return { ...s, buildings: { ...s.buildings, vault: 4, captains_house: 4 } };
  };

  it("come with Sea Battle treasure, counted for the week they were earned in", () => {
    const t1 = START + 1 * DAY;
    const r1 = bankBattleChests(island(t1), 25, t1);
    if (!r1.ok) throw new Error(r1.error);
    expect(r1.state.diamonds).toBe(25);
    expect(weekDiamondsOf(r1.state, t1)).toBe(25);
    const r2 = bankBattleChests(r1.state, 10, t1 + DAY);
    if (!r2.ok) throw new Error(r2.error);
    expect(weekDiamondsOf(r2.state, t1 + DAY)).toBe(35);
    // a new week starts from nothing; the total keeps everything
    const t2 = START + 8 * DAY;
    expect(weekDiamondsOf(r2.state, t2)).toBe(0);
    const r3 = bankBattleChests(r2.state, 5, t2);
    if (!r3.ok) throw new Error(r3.error);
    expect(r3.state.weekDiamonds).toEqual({ week: 2, n: 5 });
    expect(r3.state.diamonds).toBe(40);
  });
});

