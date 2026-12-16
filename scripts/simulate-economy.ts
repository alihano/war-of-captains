/**
 * Balance report for the island economy: `npm run simulate:economy -- [--runs 40] [--days 60]`.
 * Prints markdown tables (mean, with p10–p90 for Gold) per player profile at days 7 / 14 / 30 / 45 / 60, and the day
 * each profile "finishes" the game (target: about 25 days for a player who checks in twice a day).
 */
import { ROUTE_IDS } from "../src/game/config/types";
import { GAME_CONFIG_V1 } from "../src/game/config/v1";
import { PROFILES, simulateIsland, type ProfileId, type Snapshot } from "../src/game/economy/simulate";

const arg = (name: string, def: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
};
const RUNS = arg("runs", 40);
const DAYS = arg("days", 60);
const marks = [...new Set([7, 14, 30, 45, DAYS])].filter((d) => d <= DAYS).sort((a, b) => a - b);

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))] ?? 0;
};
const n = (v: number) => Math.round(v).toLocaleString("en-US");

const t0 = performance.now();
const results = new Map<ProfileId, Snapshot[][]>();
for (const id of Object.keys(PROFILES) as ProfileId[]) {
  results.set(
    id,
    Array.from({ length: RUNS }, (_, r) => simulateIsland(GAME_CONFIG_V1, id, DAYS, 1000 + r * 7919, marks)),
  );
}

console.log(`# Island economy simulation — config v${GAME_CONFIG_V1.version}, ${RUNS} runs × ${DAYS} days per profile\n`);
for (const day of marks) {
  console.log(`## Day ${day}\n`);
  console.log("| Profile | Gold earned (mean, p10–p90) | Gold / day | Wood / Food earned | Island Lv | Berths | Ships (by class) | Voyages 2h/6h/8h/12h/24h | Soldiers (lost / wounded so far) | Homes | Relics | Gold wasted (vault full) / soft-capped | Gold spent: buildings / ships / upgrades / supplies / repairs / market |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [id, runs] of results) {
    const snaps = runs.map((r) => r.find((s) => s.day === day)!);
    const gold = snaps.map((s) => s.earned.gold);
    const classes = new Map<string, number>();
    for (const s of snaps) for (const [c, k] of Object.entries(s.ships)) classes.set(c, (classes.get(c) ?? 0) + (k ?? 0) / RUNS);
    const shipText = [...classes].map(([c, k]) => `${c} ${k.toFixed(1)}`).join(", ");
    const voyages = ROUTE_IDS.map((r) => n(mean(snaps.map((s) => s.voyages[r])))).join("/");
    const sp = (k: keyof Snapshot["spent"]) => n(mean(snaps.map((s) => s.spent[k])));
    console.log(
      `| ${PROFILES[id].label} | ${n(mean(gold))} (${n(pct(gold, 0.1))}–${n(pct(gold, 0.9))}) | ${n(mean(gold) / day)} | ${n(mean(snaps.map((s) => s.earned.wood)))} / ${n(mean(snaps.map((s) => s.earned.food)))} | ${mean(snaps.map((s) => s.islandLevel)).toFixed(1)} | ${mean(snaps.map((s) => s.berths)).toFixed(1)} | ${shipText} | ${voyages} | ${n(mean(snaps.map((s) => s.soldiers)))} (${n(mean(snaps.map((s) => s.dead)))} / ${n(mean(snaps.map((s) => s.wounded)))}) | ${mean(snaps.map((s) => s.homes)).toFixed(1)} | ${mean(snaps.map((s) => s.relics)).toFixed(1)} | ${n(mean(snaps.map((s) => s.wasted.gold)))} / ${n(mean(snaps.map((s) => s.capped)))} | ${sp("buildings")} / ${sp("ships")} / ${sp("upgrades")} / ${sp("supplies")} / ${sp("repairs")} / ${sp("market")} |`,
    );
  }
  console.log("");
}
console.log(`## Milestones (median day reached within ${DAYS} days; "—" = not reached by most runs)
`);
console.log("| Profile | Brigantine | Galleon | Island Lv 2 | Lv 3 | Lv 4 | Lv 5 | Lv 6 | Lv 7 | Lv 8 | **Finished** (Lv 8 + 3 ports) | 100 % (all buildings max) | Ration voyages |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const [id, runs] of results) {
  const last = runs.map((r) => r.at(-1)!);
  const med = (xs: (number | undefined)[]) => {
    const got = xs.filter((x): x is number => x !== undefined).sort((a, b) => a - b);
    return got.length * 2 >= xs.length ? String(got[Math.floor((xs.length - 1) / 2)] ?? got.at(-1)) : "—";
  };
  const cls = (c: "brigantine" | "galleon") => med(last.map((s) => s.firstClassDay[c]));
  const lv = (n: number) => med(last.map((s) => s.firstLevelDay[n]));
  console.log(
    `| ${PROFILES[id].label} | ${cls("brigantine")} | ${cls("galleon")} | ${lv(2)} | ${lv(3)} | ${lv(4)} | ${lv(5)} | ${lv(6)} | ${lv(7)} | ${lv(8)} | **${med(last.map((s) => s.finishDay))}** | ${med(last.map((s) => s.completeDay))} | ${n(mean(last.map((s) => s.rationVoyages)))} |`,
  );
}
console.log("");
const bot = mean(results.get("bot")!.map((r) => r.at(-1)!.earned.gold));
const casual = mean(results.get("casual")!.map((r) => r.at(-1)!.earned.gold));
const daily = mean(results.get("daily")!.map((r) => r.at(-1)!.earned.gold));
console.log(`Exploit/bot vs casual Gold at day ${marks.at(-1)}: ×${(bot / casual).toFixed(2)} · casual vs daily: ×${(casual / daily).toFixed(2)}`);
console.log(`(${Math.round(performance.now() - t0)} ms)`);
