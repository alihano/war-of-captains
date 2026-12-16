import type { GameConfig } from "./config/types";

/**
 * Season 0's weekly Diamond race. Pure helpers shared by the island, the leaderboard and the server:
 * which week an instant falls in and how many Diamonds some Gold earns.
 */
const DAY_MS = 86_400_000;

export interface SeasonWeek {
  /** 1 … weeks while the season runs; 0 before it starts (a practice week); weeks + 1 once it is over. */
  week: number;
  /** When this week started and ends (unix ms); before the season, the practice week ends when week 1 starts. */
  startsAt: number;
  endsAt: number;
  phase: "before" | "running" | "over";
}

export function seasonWeek(cfg: GameConfig, at: number): SeasonWeek {
  const start = Date.parse(cfg.season.start);
  const len = cfg.season.weekDays * DAY_MS;
  if (at < start) return { week: 0, startsAt: start - len, endsAt: start, phase: "before" };
  const i = Math.floor((at - start) / len);
  if (i >= cfg.season.weeks) {
    const end = start + cfg.season.weeks * len;
    return { week: cfg.season.weeks + 1, startsAt: end, endsAt: Number.POSITIVE_INFINITY, phase: "over" };
  }
  return { week: i + 1, startsAt: start + i * len, endsAt: start + (i + 1) * len, phase: "running" };
}

/** Diamonds earned with `gold` Gold brought home: one per `goldPerDiamond`, whole Diamonds only. */
export const diamondsFor = (cfg: GameConfig, gold: number) => Math.floor(Math.max(0, gold) / cfg.season.goldPerDiamond);

/** "2d 4h", "3h 12m", "45m" — time left in the week. */
export function timeLeft(ms: number) {
  if (!Number.isFinite(ms)) return "";
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m % 60}m` : `${m % 60}m`;
}
