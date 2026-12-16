"use client";

/**
 * The build menu:
 * a big Build button with the builders and a badge for what can go up now, and a framed shop — categories on a rail,
 * cards with the building's picture (rendered from the 3D models, `npm run icons`), what it does, a price button with
 * cost and time, and its count. A card starts placement mode.
 */
import { useEffect, useState } from "react";
import type { Amounts, ResourceId } from "@/game/config/types";
import type { PlaceKind } from "@/game/placement";
import { catchPerHour, chopPerHour, goldCapacity, marketDailyLimit, trainPerHour } from "@/game/rules";
import type { PlaceRequest } from "@/components/game/panels";
import { CFG, decorCount, decorLimit, decorPrice, islandOf, level, placementOf, type BuildKind, type DecorKind, type GameState } from "@/components/game/game-state";
import type { IslandGame } from "@/components/game/use-island-game";
import { fmt, formatClock, formatHours, Icon, ResourceIcon } from "@/components/game/ui";

type Tab = "buildings" | "homes" | "decor";

interface Card {
  key: string;
  kind: PlaceKind;
  title: string;
  blurb: string;
  /** What it gives, shown as chips. */
  stats: string[];
  cost: Amounts;
  seconds: number;
  count: number;
  max: number;
  /** Why it can't go up now (a lock), or null. */
  lock: string | null;
  /** Under construction: when it started and when it is done. */
  building?: { startedAt: number; endsAt: number };
  req: PlaceRequest;
}

const BUILD_ORDER: BuildKind[] = ["captains_house", "lumber_camp", "fishery", "training_grounds", "shipyard", "vault", "marketplace", "tavern"];

const short = (n: number) => (n >= 1e6 ? `${fmt(n / 1e6)} M` : fmt(n));

/** What each building is for (UI copy, English). */
function about(kind: PlaceKind, s: GameState): { blurb: string; stats: string[] } {
  const one = { ...islandOf(s), buildings: { lumber_camp: 1, fishery: 1, training_grounds: 1, vault: 1 } };
  switch (kind) {
    case "captains_house":
      return { blurb: "The heart of your island — its level is your island level.", stats: ["Island level", "Unlocks the town"] };
    case "lumber_camp":
      return { blurb: "Woodcutters fell the timber every build needs.", stats: [`+${chopPerHour(CFG, one)} Wood / h`] };
    case "fishery":
      return { blurb: "Fisherfolk land the catch that feeds your crews.", stats: [`+${catchPerHour(CFG, one)} Food / h`, "Coastal"] };
    case "training_grounds":
      return { blurb: "Recruits drill here before they sail.", stats: [`+${trainPerHour(CFG, one)} pirate / h`] };
    case "shipyard":
      return { blurb: "Builds new ships and refits your fleet.", stats: ["New ships", "Coastal"] };
    case "vault":
      return { blurb: "Keeps your Gold and your relics safe.", stats: [`Holds ${short(goldCapacity(CFG, one))} Gold`] };
    case "marketplace":
      return { blurb: "Traders sell Wood and Food for Gold.", stats: [`${marketDailyLimit(CFG, { ...islandOf(s), buildings: { captains_house: Math.max(1, level(s)) } })} goods / day`] };
    case "tavern":
      return { blurb: "Where pirate clans meet — clans and the leaderboards.", stats: ["Clans", "Leaderboards"] };
    case "port":
      return { blurb: "Two more berths for your fleet, anywhere on the shore.", stats: [`+${CFG.effects.berthsPerPort} berths`, "Coastal"] };
    case "house":
      return { blurb: `Houses your pirates — the crews for your ships. The first ${CFG.decor.freeHomes} are free.`, stats: [`+${CFG.soldiers.perHome} pirates`] };
    case "well":
      return { blurb: "Fresh water for the town square.", stats: ["Decoration"] };
    case "watchtower":
      return { blurb: "Lookouts watch the horizon for storms and sails.", stats: ["Decoration"] };
  }
}

function cards(s: GameState, tab: Tab): Card[] {
  const lvl = level(s);
  const c = s.construction;
  if (tab === "buildings") {
    const out: Card[] = BUILD_ORDER.map((kind) => {
      const def = CFG.buildings[kind].levels[0]!;
      const placed = s.buildings[kind] >= 1 || !!placementOf(s, kind);
      const need = def.requires?.islandLevel ?? 0;
      return {
        key: kind,
        kind,
        title: CFG.buildings[kind].name,
        ...about(kind, s),
        cost: def.cost,
        seconds: def.buildSeconds,
        count: placed ? 1 : 0,
        max: 1,
        lock: lvl < need ? `Island Lv ${need}` : null,
        building: c?.building === kind && c.toLevel === 1 ? c : undefined,
        req: { mode: "build", kind },
      };
    });
    const built = Math.max(0, s.buildings.harbor - 1);
    const next = CFG.extraPortCosts[built];
    const last = CFG.extraPortCosts[CFG.extraPortCosts.length - 1]!;
    out.push({
      key: "port",
      kind: "port",
      title: "Port",
      ...about("port", s),
      cost: (next ?? last).cost,
      seconds: (next ?? last).buildSeconds,
      count: built,
      max: CFG.extraPortCosts.length,
      lock: s.buildings.harbor < 1 ? "Restore the harbour" : next && lvl < (next.requires.islandLevel ?? 0) ? `Island Lv ${next.requires.islandLevel}` : null,
      building: c?.building === "harbor" && c.toLevel > 1 ? c : undefined,
      req: { mode: "port" },
    });
    return out;
  }
  const decor = (kind: DecorKind, title: string): Card => ({
    key: kind,
    kind,
    title,
    ...about(kind, s),
    cost: decorPrice(s, kind),
    seconds: 0,
    count: decorCount(s, kind),
    max: decorLimit(s, kind),
    lock: lvl < 1 ? "Captain's House first" : null,
    req: { mode: "decor", kind },
  });
  return tab === "homes" ? [decor("house", "Home")] : [decor("well", "Well"), decor("watchtower", "Watchtower")];
}

const open = (c: Card) => !c.lock && c.count < c.max;
/** Counted on the badges: homes that cost Gold ($5 each, up to 40) don't keep them lit. */
const badged = (c: Card) => open(c) && !(c.req.mode === "decor" && c.cost.gold);

/** What can go up right now (the Build button's badge). */
export function buildableCount(s: GameState) {
  const town = [...cards(s, "homes"), ...cards(s, "decor")].filter(badged).length;
  return s.construction ? town : town + cards(s, "buildings").filter(badged).length;
}

/** The Build button bottom right, with the builders (free / all) and a badge. */
export function BuildButton({ game, hint, onOpen }: { game: IslandGame; hint?: boolean; onOpen: () => void }) {
  const s = game.state;
  const free = s.construction ? 0 : 1;
  const n = buildableCount(s);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="g-chip" title={s.construction ? `The builders are at work — ready in ${formatClock(s.construction.endsAt - game.now)}` : "Your builders are free"} aria-label={`Builders ${free} of 1 free`}>
        <Icon name="hammer" scale={1} />
        <span className="g-num text-sm">{free}/1</span>
        {s.construction ? <span className="g-num text-[11px] opacity-75">{formatClock(s.construction.endsAt - game.now)}</span> : null}
      </span>
      {/* drawn like the Battle map beside it: planks, a hammer and a saw, its name underneath */}
      <button
        type="button"
        aria-label="Build"
        className="relative flex size-[90px] flex-col items-center justify-center rounded-2xl transition-transform hover:-translate-y-0.5 hover:scale-105 active:translate-y-0 md:size-[108px]"
        onClick={onOpen}
      >
        <BuildArt />
        <span className="g-pixel mt-0.5 text-lg leading-none text-[#f8ecd2] drop-shadow-[0_2px_2px_rgb(0_0_0/0.85)]">Build</span>
        {hint ? <span className="g-guide-ring" aria-hidden /> : null}
        {n ? <span className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-[#d9342a] text-sm font-bold text-white shadow-[0_0_0_2px_#fff3cf,0_2px_4px_rgb(0_0_0/0.4)]">{n}</span> : null}
      </button>
    </div>
  );
}

/** The Build button's picture: a stack of fresh planks with a carpenter's hammer and a saw crossed over it, and nails. */
function BuildArt() {
  return (
    <svg viewBox="0 0 64 52" className="w-full drop-shadow-[0_3px_4px_rgb(0_0_0/0.7)]" aria-hidden="true">
      {/* three planks, the ends showing their rings */}
      <g stroke="#5a3a1c" strokeWidth="1.3" strokeLinejoin="round">
        <path d="M6 40 L50 36 L58 40 L14 44 Z" fill="#b9813f" />
        <path d="M6 40 L14 44 L14 48 L6 44 Z" fill="#8f5f2a" />
        <path d="M14 44 L58 40 L58 44 L14 48 Z" fill="#a26d33" />
        <path d="M8 32 L52 28 L60 32 L16 36 Z" fill="#d39a52" />
        <path d="M8 32 L16 36 L16 40 L8 36 Z" fill="#9d6a30" />
        <path d="M16 36 L60 32 L60 36 L16 40 Z" fill="#b87f3d" />
      </g>
      <g stroke="#7a4f22" strokeWidth="0.7" opacity="0.7" fill="none">
        <path d="M20 38.5 L54 35.5" />
        <path d="M22 34.5 Q36 32 52 31.2" />
        <path d="M24 46 L52 43.3" />
      </g>
      <ellipse cx="11" cy="42" rx="1.8" ry="1.3" fill="none" stroke="#6b4421" strokeWidth="0.7" />
      <ellipse cx="12" cy="34" rx="1.8" ry="1.3" fill="none" stroke="#6b4421" strokeWidth="0.7" />
      {/* the saw, lying across the stack */}
      <g transform="rotate(-28 34 22)">
        <path d="M14 20 L46 17 L46 25 L16 27 Z" fill="#c9d1d6" stroke="#4d5560" strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M16 27 l2 2.2 l2 -2.4 l2 2.2 l2 -2.4 l2 2.2 l2 -2.4 l2 2.2 l2 -2.4 l2 2.2 l2 -2.4 l2 2.2 l2 -2.4 l2 2.2 l2 -2.4" fill="none" stroke="#4d5560" strokeWidth="1" strokeLinejoin="round" />
        <path d="M16 21.5 L44 19" stroke="#eef3f5" strokeWidth="1.2" opacity="0.8" />
        <path d="M45 15.5 h8 a3 3 0 0 1 3 3 v6 a3 3 0 0 1 -3 3 h-8 Z" fill="#8a5426" stroke="#4a2a12" strokeWidth="1.3" />
        <rect x="48" y="19.3" width="4.5" height="4.6" rx="1.4" fill="#3a2414" />
      </g>
      {/* the hammer, crossed over the saw */}
      <g transform="rotate(32 32 22)">
        <rect x="29.6" y="12" width="4.8" height="30" rx="2" fill="#c08a4a" stroke="#5a3a1c" strokeWidth="1.3" />
        <rect x="30.8" y="13" width="1.4" height="27" rx="0.7" fill="#e2b475" opacity="0.8" />
        <path d="M21 6 h22 a2 2 0 0 1 2 2 v5 a2 2 0 0 1 -2 2 h-22 l-4 -2 v-5 Z" fill="#6f7a86" stroke="#2f363e" strokeWidth="1.3" strokeLinejoin="round" />
        <path d="M22 8 h20" stroke="#c4ccd4" strokeWidth="1.3" opacity="0.9" />
        <path d="M43 6.5 l5 -2 l0.5 11 l-5 -2 Z" fill="#59636e" stroke="#2f363e" strokeWidth="1.1" strokeLinejoin="round" />
      </g>
      {/* a few nails */}
      <g stroke="#3e464e" strokeWidth="1.1" strokeLinecap="round">
        <path d="M49 30 l2.5 -4" />
        <path d="M53 31 l3 -3" />
      </g>
      <circle cx="51.5" cy="26" r="1.2" fill="#9aa3ab" stroke="#3e464e" strokeWidth="0.6" />
      <circle cx="56" cy="28" r="1.2" fill="#9aa3ab" stroke="#3e464e" strokeWidth="0.6" />
    </svg>
  );
}

const TABS: { id: Tab; label: string; art: string }[] = [
  { id: "buildings", label: "Buildings", art: "captains_house" },
  { id: "homes", label: "Homes", art: "house" },
  { id: "decor", label: "Decor", art: "watchtower" },
];

/** The build menu: a framed shop with a category rail; a card starts placement mode (the shell closes the menu). */
export function BuildShop({ game, hint, onPlace, onClose }: { game: IslandGame; hint?: PlaceKind | null; onPlace: (req: PlaceRequest) => void; onClose: () => void }) {
  // the guide's next step opens on its own section (homes on Homes)
  const [tab, setTab] = useState<Tab>(hint === "house" ? "homes" : "buildings");
  const s = game.state;
  const list = cards(s, tab);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="g-shop-backdrop absolute inset-0 z-40 flex items-center justify-center p-2 pt-8 md:p-8" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label="Build menu" className="g-shop flex h-full max-h-[88dvh] w-full max-w-6xl flex-col p-3 pt-7 md:max-h-[760px] md:flex-row md:gap-4 md:p-5 md:pt-9" onClick={(e) => e.stopPropagation()}>
        <h2 className="g-shop-ribbon g-pixel inline-flex items-center gap-2 text-xl md:text-2xl">
          <Icon name="hammer" scale={1} /> Build
        </h2>
        <button type="button" className="g-shop-close absolute -right-2 -top-3 z-10 grid size-11 place-items-center md:-right-3 md:-top-4 md:size-12" aria-label="Close build menu" onClick={onClose}>
          <span className="text-2xl font-black leading-none" aria-hidden>
            ×
          </span>
        </button>

        {/* category rail */}
        <nav className="flex shrink-0 gap-2 md:w-[112px] md:flex-col" role="tablist" aria-label="Build menu sections">
          {TABS.map((t) => {
            // buildings wait while the builders are busy; homes and decor go up at once
            const n = t.id === "buildings" && s.construction ? 0 : cards(s, t.id).filter(badged).length;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="g-shop-tab relative flex flex-1 flex-col items-center gap-0.5 px-2 pb-1.5 pt-1 md:flex-none" onClick={() => setTab(t.id)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- small static renders of the 3D models */}
                <img src={`/game/build/${t.art}.png`} alt="" width={256} height={256} className="size-11 object-contain md:size-16" draggable={false} />
                <span className="g-pixel text-xs md:text-sm">{t.label}</span>
                {n > 0 ? <span className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-[#d9342a] text-[11px] font-bold text-white">{n}</span> : null}
                {hint && tab !== t.id && cards(s, t.id).some((c) => c.kind === hint) ? <span className="g-guide-ring" aria-hidden /> : null}
              </button>
            );
          })}
        </nav>

        <div className="mt-3 flex min-h-0 flex-1 flex-col md:mt-0">
          <div className="-mr-2 grid min-h-0 flex-1 auto-rows-max content-start grid-cols-2 gap-x-3 gap-y-5 overflow-y-auto px-1 pb-3 pr-3 pt-2 sm:grid-cols-3 lg:grid-cols-4" style={{ touchAction: "pan-y" }}>
            {list.map((c, i) => {
              const full = c.count >= c.max;
              const busy = !c.lock && !full && tab === "buildings" && !!s.construction;
              const disabled = !!c.lock || full || busy;
              const b = c.building;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-label={c.title}
                  disabled={disabled}
                  className={`g-shop-card flex flex-col text-left ${c.lock ? "g-shop-locked" : ""} ${disabled ? "cursor-default" : ""}`}
                  style={{ animationDelay: `${i * 35}ms` }}
                  onClick={() => onPlace(c.req)}
                >
                  {c.kind === hint ? (
                    <>
                      <span className="g-guide-ring" aria-hidden />
                      <span className="g-guide-tag">Next</span>
                    </>
                  ) : null}
                  <span className="g-shop-art relative grid aspect-[5/4] place-items-center">
                    {/* eslint-disable-next-line @next/next/no-img-element -- small static renders of the 3D models */}
                    <img src={`/game/build/${c.kind}.png`} alt="" width={256} height={256} className="relative z-[1] h-[92%] w-auto object-contain" draggable={false} />
                    <span className="g-num absolute left-2 top-2 z-[2] rounded-full bg-[#071c24]/85 px-2 py-0.5 text-xs text-[#f6d36b]">
                      {c.count}/{c.max}
                    </span>
                    {full && !b ? (
                      <span className="absolute right-2 top-2 z-[2] inline-flex items-center gap-1 rounded-full bg-[#2f7d22] px-2 py-0.5 text-[11px] font-bold text-white shadow">
                        <Icon name="check" scale={1} /> {c.max === 1 ? "Built" : "All built"}
                      </span>
                    ) : null}
                    {c.lock ? (
                      <span className="g-shop-stripes absolute inset-x-0 bottom-0 z-[2] flex items-center justify-center gap-1.5 py-1.5 text-xs font-bold text-[#f8ecd2]">
                        <Icon name="lock" scale={1} /> {c.lock}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-1 flex-col gap-1.5 px-2.5 pb-2.5 pt-2">
                    <span className="g-pixel text-[15px] leading-tight">{c.title}</span>
                    <span className="text-[11px] leading-snug opacity-80">{c.blurb}</span>
                    <span className="flex flex-wrap gap-1">
                      {c.stats.map((st) => (
                        <span key={st} className="rounded-full bg-[#6b4322]/15 px-2 py-0.5 text-[10px] font-semibold text-[#4a2d17]">
                          {st}
                        </span>
                      ))}
                    </span>
                    {b ? (
                      <span className="mt-auto">
                        <span className="g-bar block">
                          <span style={{ width: `${Math.min(100, Math.max(0, ((game.now - b.startedAt) / Math.max(1, b.endsAt - b.startedAt)) * 100))}%` }} />
                        </span>
                        <span className="mt-1 block text-center text-xs font-bold">Building… {formatClock(b.endsAt - game.now)}</span>
                      </span>
                    ) : (
                      <span className={`g-price mt-auto flex items-center justify-between gap-2 px-2.5 py-1.5 ${disabled ? "g-price-off" : ""}`}>
                        <span className="flex items-center gap-2">
                          {Object.entries(c.cost).filter(([, v]) => v).length ? (
                            (Object.entries(c.cost).filter(([, v]) => v) as [ResourceId, number][]).map(([k, v]) => (
                              <span key={k} className={`inline-flex items-center gap-1 text-sm font-bold ${(s.wallet[k] ?? 0) < v ? "text-[#ffd0c8]" : ""}`}>
                                <ResourceIcon id={k} scale={1} /> {fmt(v)}
                              </span>
                            ))
                          ) : (
                            <span className="text-sm font-bold">Free</span>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-black/20 px-1.5 py-0.5 text-[11px] font-bold">
                          <Icon name="hourglass" scale={1} /> {c.seconds ? formatHours(c.seconds) : "now"}
                        </span>
                      </span>
                    )}
                    {busy ? <span className="text-center text-[11px] font-bold text-[#8a2a1a]">Builders busy</span> : null}
                    {c.cost.gold ? <span className="text-center text-[10px] opacity-70">Paid in Gold</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-xs">
            <span className="flex items-center gap-2">
              {(["gold", "wood", "food"] as const).map((k) => (
                <span key={k} className="g-chip">
                  <ResourceIcon id={k} scale={1} />
                  <span className="g-num text-sm">{fmt(s.wallet[k])}</span>
                </span>
              ))}
            </span>
            <span className="opacity-80">Choose a building, then a spot on your island · first levels cost no Gold · one construction at a time</span>
          </div>
        </div>
      </section>
    </div>
  );
}
