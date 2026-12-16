/**
 * The island's game state: the same rules run in the browser (a signed-out island, and the instant view of a signed-in
 * one) and on the server (the island that counts). Built on `src/game/rules.ts`, in real time.
 * Pure functions: (state, input) → new state | error. No React, no storage, no clocks of its own.
 */
import type { BuildingId, RouteDef, RouteId, ShipClassId, ShipUpgradeId, SoldierKind } from "@/game/config/types";
import { RESOURCE_IDS } from "@/game/config/types";
import { GAME_CONFIG_V1 } from "@/game/config/v1";
import { diamondsFor, seasonWeek } from "@/game/season";
import { CHEST, TRIBUTE_PER_DAY } from "@/game/battle/rules";
import { FOOTPRINTS, placementProblem, type Placement, type PlaceKind, type Rot } from "@/game/placement";
import { islandMap } from "@/components/game3d/island-map";
import {
  berthCapacity,
  canAfford,
  catchCap,
  catchPerHour,
  chopCap,
  chopPerHour,
  foodCapacity,
  goldCapacity,
  islandLevel,
  marketDailyLimit,
  marketPrice,
  materialCapacity,
  maxShipUpgradeLevel,
  meets,
  nextBuildingLevel,
  repairCost,
  resolveExpedition,
  shipClassesUnlocked,
  shipPrice,
  shipStats,
  shipUpgradeCost,
  shortfall,
  poolMinuteBudget,
  poolStart,
  shipPower,
  soldierCap,
  trainPerHour,
  suppliesFor,
  walletFrom,
  ZERO_UPGRADES,
  type ExpeditionOutcome,
  type IslandState,
  type Rng,
  type UpgradeLevels,
  type Wallet,
} from "@/game/rules";

export const CFG = GAME_CONFIG_V1;
/** Clock speed: 1 = real time (a 2 h voyage takes two real hours). */
export const CLOCK_SPEED = 1;
/** Real milliseconds of a game duration. */
export const gameMs = (seconds: number) => Math.round((seconds * 1000) / CLOCK_SPEED);

export type SliceBuilding = "captains_house" | "harbor" | "shipyard" | "vault" | "fishery" | "lumber_camp" | "training_grounds" | "marketplace" | "tavern";
export const SLICE_BUILDINGS: SliceBuilding[] = ["captains_house", "harbor", "shipyard", "vault", "fishery", "lumber_camp", "training_grounds", "marketplace", "tavern"];
/** Buildings the captain places on the island (port 1 is the old harbour; ports 2 and 3 are placed as "port"). */
export type BuildKind = Exclude<SliceBuilding, "harbor">;
export type DecorKind = "house" | "well" | "watchtower";
export const DECOR_KINDS: DecorKind[] = ["house", "well", "watchtower"];

export interface Voyage {
  routeId: RouteId;
  /** Soldiers aboard (they are away until the ship is home). */
  crew: number;
  /** Of them, the Able Seamen and Veterans. Absent: all Deckhands. */
  mix?: { able: number; veteran: number };
  /** The ship's power at sea: its share of the reward pool. */
  power: number;
  startedAt: number;
  endsAt: number;
  rations: boolean;
  outcome: ExpeditionOutcome;
}

export interface GameShip {
  id: string;
  cls: ShipClassId;
  name: string;
  up: UpgradeLevels;
  durability: number;
  berth: number;
  voyage: Voyage | null;
  /**
   * Gold brought home that didn't fit in the Vault: it waits aboard — nothing is lost — and
   * comes ashore as soon as there is room; it can also pay this ship's supplies.
   */
  hold?: number;
}

export interface Construction {
  building: SliceBuilding;
  toLevel: number;
  startedAt: number;
  endsAt: number;
}

export interface Relic {
  id: string;
  name: string;
  foundAt: number;
  ship: string;
}

export interface LogEntry {
  at: number;
  text: string;
  kind: "voyage" | "hazard" | "build" | "ship" | "info";
}

export type DiamondSource = "voyages" | "chests" | "tribute";

export interface GameState {
  v: 1;
  createdAt: number;
  wallet: Wallet;
  buildings: Record<SliceBuilding, number>;
  /** Where the captain put each building, port and decoration. */
  layout: Placement[];
  /** Gold this island's voyages brought home, in total. */
  goldEarned: number;
  /** Gold this island has spent in the game — every purchase feeds the reward pool, the burn and the treasury. */
  spentGold: number;
  /**
   * Diamonds: earned with every Gold brought home, never spent; the weekly race of Season 0 ranks
   * captains by the Diamonds of the current week (`weekDiamonds`, for `week` of game/season.ts). Absent: none yet.
   */
  diamonds?: number;
  /** Every Diamond the island ever earned: the all-time leaderboard; repairs spend `diamonds`, not this. */
  diamondsEarned?: number;
  weekDiamonds?: { week: number; n: number };
  /**
   * What the Sea Battle brought home on UTC day `day`: chest Diamonds (at most CHEST.perDay chests of
   * CHEST.maxDiamonds a day) and harbour tribute (at most TRIBUTE_PER_DAY) — the island never banks more, whatever the
   * battle page says.
   */
  seaDay?: { day: number; chests: number; tribute: number };
  /**
   * Gold earned in the game — from voyages, Sea Battle chests and harbour tribute — that is still in the Vault. It
   * spends like any Gold but is never withdrawn. Gold brought in is spent first, so this is the smaller of the Gold
   * earned and the Gold held (`settleEarnedGold`). Absent: none.
   */
  earnedGold?: number;
  /** This week's Diamonds by where they came from. */
  weekSources?: { week: number } & Record<DiamondSource, number>;
  /** Living pirate soldiers: at home, at sea with a crew, or wounded. */
  soldiers: number;
  /** Of the soldiers, the Able Seamen and Veterans; the rest are Deckhands. Absent: none. */
  able?: number;
  veteran?: number;
  /** The kind the Training Grounds is training (absent: Deckhands). */
  trainKind?: SoldierKind;
  /** Wounded soldiers, back on their feet at `healAt` (how many of them Able Seamen and Veterans). */
  wounded: { n: number; healAt: number; able?: number; veteran?: number }[];
  /** Training clock: soldiers due since then join when there is room and Food. */
  trainAt: number;
  /** When the Fishery's catch / the Lumber Camp's wood was last collected. */
  catchAt: number;
  chopAt: number;
  /** Harbour market: wood bought on `marketDay` (days since epoch, game clock). */
  marketDay: number;
  marketBought: number;
  construction: Construction | null;
  /** A ship on the Shipyard's slipway (one at a time; its berth is kept free for it). */
  shipBuild: { cls: ShipClassId; name: string; berth: number; startedAt: number; endsAt: number } | null;
  ships: GameShip[];
  relics: Relic[];
  blueprints: string[];
  xp: number;
  voyages: number;
  log: LogEntry[];
  nextId: number;
  /**
   * The first-time guide: the steps read ("intro", "done") and whether it was skipped. New islands
   * start with it; islands saved before it have none (the Guide button starts it).
   */
  guide?: { seen: string[]; off: boolean };
}


export interface ChestReveal {
  ship: string;
  route: string;
  loot: Wallet;
  relic: string | null;
  blueprint: boolean;
  hazard: string | null;
  log: string;
  overflow: number;
  wasted: Partial<Wallet>;
  /** Gold that waits aboard because the Vault is full. */
  aboard: number;
  dead: number;
  wounded: number;
  /** Diamonds this voyage earned. */
  diamonds: number;
}

/** The Diamonds this island earned in the current week of the season (0 once the week has turned). */
export const weekDiamondsOf = (s: GameState, now: number) => (s.weekDiamonds?.week === seasonWeek(CFG, now).week ? s.weekDiamonds.n : 0);

/** Credits `d` Diamonds to the island's total and to this week's count. */
function earnDiamonds(n: GameState, d: number, now: number, from: DiamondSource) {
  d = Math.floor(d);
  if (d <= 0) return 0;
  const week = seasonWeek(CFG, now).week;
  // where this week's Diamonds came from
  const ws = n.weekSources?.week === week ? n.weekSources : { week, voyages: 0, chests: 0, tribute: 0 };
  n.weekSources = { ...ws, [from]: ws[from] + d };
  n.diamonds = (n.diamonds ?? 0) + d;
  n.diamondsEarned = (n.diamondsEarned ?? n.diamonds - d) + d;
  n.weekDiamonds = { week, n: (n.weekDiamonds?.week === week ? n.weekDiamonds.n : 0) + d };
  return d;
}

export const casualtyText = (dead: number, wounded: number) =>
  [dead ? `${dead} soldier${dead > 1 ? "s" : ""} lost` : "", wounded ? `${wounded} wounded (back in ${CFG.soldiers.healHours} h)` : ""].filter(Boolean).join(", ");

/** `message`: a warning shown after a successful action; `info`: a neutral confirmation. */
export type Result = { ok: true; state: GameState; chest?: ChestReveal; message?: string; info?: string; banked?: number } | { ok: false; error: string };

const SHIP_NAMES = ["Sea Wren", "Salt Lark", "Gull's Wing", "Coral Rose", "Tide Runner", "Brass Heron", "Storm Petrel", "Amber Fin", "Driftwood", "Kelp Queen", "Moonwake", "Golden Tern"];
const RELIC_NAMES = ["Brass Astrolabe", "Kraken Tooth", "Sun Idol", "Mermaid Scale", "Pearl Chalice", "Sextant of Tides", "Jade Compass", "Corsair's Ring", "Sunken Bell", "Coral Crown", "Old Cutlass", "Star Chart"];


/**
 * A new island: only the island, the old lighthouse and a ruined harbour (`harbor: 0`). The captain
 * restores the harbour, picks a ship, and builds every building — level 1 costs no Gold and takes 10 seconds.
 */
export function newGameState(now: number): GameState {
  return {
    v: 1,
    createdAt: now,
    wallet: walletFrom(CFG.starter.resources),
    buildings: { captains_house: 0, harbor: 0, shipyard: 0, vault: 0, fishery: 0, lumber_camp: 0, training_grounds: 0, marketplace: 0, tavern: 0 },
    layout: [],
    goldEarned: 0,
    spentGold: 0,
    soldiers: 0,
    wounded: [],
    trainAt: now,
    catchAt: now,
    chopAt: now,
    marketDay: 0,
    marketBought: 0,
    construction: null,
    shipBuild: null,
    // no free ship: the player picks their first one (see `chooseFirstShip`)
    ships: [],
    relics: [],
    blueprints: [],
    xp: 0,
    voyages: 0,
    log: [{ at: now, text: "Your island awaits, Captain. Restore the old harbour to begin.", kind: "info" }],
    nextId: 1,
    guide: { seen: [], off: false },
  };
}

/** The island as the shared rules see it (the island's own buildings). */
export function islandOf(s: GameState): IslandState {
  const b = s.buildings;
  return {
    buildings: { captains_house: b.captains_house, shipyard: b.shipyard, vault: b.vault, fishery: b.fishery, lumber_camp: b.lumber_camp, training_grounds: b.training_grounds, marketplace: b.marketplace, tavern: b.tavern },
    // the state stores the number of ports as the Harbor's "level" (ports have no levels of their own; 0: in ruins)
    ports: Array.from({ length: b.harbor }, () => 1),
    blueprints: s.blueprints,
    homes: s.layout.filter((p) => p.kind === "house").length,
  };
}

export const level = (s: GameState) => islandLevel(islandOf(s));
export const berths = (s: GameState) => berthCapacity(CFG, islandOf(s));
export const goldCap = (s: GameState) => goldCapacity(CFG, islandOf(s));
export const matCap = (s: GameState) => materialCapacity(CFG, islandOf(s));
export const foodCap = (s: GameState) => foodCapacity(CFG, islandOf(s));
export const soldiersMax = (s: GameState) => soldierCap(CFG, islandOf(s));
export const trainRate = (s: GameState) => trainPerHour(CFG, islandOf(s));
/** Soldiers away with a ship. */
export const atSea = (s: GameState) => s.ships.reduce((a, sh) => a + (sh.voyage?.crew ?? 0), 0);
export const woundedCount = (s: GameState) => s.wounded.reduce((a, w) => a + w.n, 0);
/** Soldiers ready to board a ship. */
export const readySoldiers = (s: GameState) => Math.max(0, s.soldiers - atSea(s) - woundedCount(s));
/** Soldiers by kind. */
export type KindCounts = Record<SoldierKind, number>;
export function soldiersBy(s: GameState): KindCounts {
  const able = Math.max(0, s.able ?? 0);
  const veteran = Math.max(0, s.veteran ?? 0);
  return { deckhand: Math.max(0, s.soldiers - able - veteran), able, veteran };
}
/** Soldiers ready to board, by kind: all of them less those at sea and the wounded. */
export function readyBy(s: GameState): KindCounts {
  const t = soldiersBy(s);
  const away = (n: number, able = 0, veteran = 0) => {
    t.able -= able;
    t.veteran -= veteran;
    t.deckhand -= Math.max(0, n - able - veteran);
  };
  for (const sh of s.ships) if (sh.voyage) away(sh.voyage.crew, sh.voyage.mix?.able, sh.voyage.mix?.veteran);
  for (const w of s.wounded) away(w.n, w.able, w.veteran);
  return { deckhand: Math.max(0, t.deckhand), able: Math.max(0, t.able), veteran: Math.max(0, t.veteran) };
}
/** The kind the Training Grounds trains now: the chosen one once its level is reached, else Deckhands. */
export function trainKindOf(s: GameState): SoldierKind {
  const k = s.trainKind ?? "deckhand";
  return s.buildings.training_grounds >= CFG.soldiers.kinds[k].trainingLevel ? k : "deckhand";
}
/** Food a recruit of this kind eats. */
export const foodPerRecruit = (k: SoldierKind) => Math.ceil(CFG.soldiers.foodPerSoldier * CFG.soldiers.kinds[k].foodX);
export const crewOf = (cls: ShipClassId) => CFG.ships[cls].crew;
/** The reward pool is assumed steady (purchases refill what it releases), at its starting size. */
export const poolNow = () => poolStart(CFG);
/** Power of this island's ships at sea. */
export const fleetPowerAtSea = (s: GameState) => s.ships.reduce((a, sh) => a + (sh.voyage?.power ?? 0), 0);
/** Power of every ship at sea: the other players' (assumed) plus this island's. */
export const totalPowerAtSea = (s: GameState) => CFG.assumedNetworkPower + fleetPowerAtSea(s);
/** The voyage's share of the reward pool if nothing went wrong, sharing it with today's ships at sea (in pool points). */
export function estimateGold(s: GameState, ship: GameShip, route: RouteDef) {
  const power = shipPower(CFG, ship.cls, ship.up);
  const total = totalPowerAtSea(s) + (ship.voyage ? 0 : power);
  const gold = (poolMinuteBudget(CFG, poolNow()) * (route.durationSeconds / 60) * power) / total;
  return Math.floor(gold);
}
/**
 * Diamonds a ship would bring home from a route if nothing went wrong: its share of the pool in points,
 * one Diamond per `goldPerDiamond`. The voyage also pays those points as game Gold (`estimateGold`), which is never
 * withdrawn.
 */
export const estimateDiamonds = (s: GameState, ship: GameShip, route: RouteDef) => diamondsFor(CFG, estimateGold(s, ship, route));
const capFor = (s: GameState, k: (typeof RESOURCE_IDS)[number]) => (k === "gold" ? goldCap(s) : k === "wood" ? matCap(s) : foodCap(s));
/** Game hours that have passed since `at`. */
const gameHours = (at: number, now: number) => (Math.max(0, now - at) * CLOCK_SPEED) / 3_600_000;
/** Food waiting at the Fishery. */
export const pendingCatch = (s: GameState, now: number) => Math.floor(Math.min(catchCap(CFG, islandOf(s)), catchPerHour(CFG, islandOf(s)) * gameHours(s.catchAt, now)));
/** Wood waiting at the Lumber Camp. */
export const pendingWood = (s: GameState, now: number) => Math.floor(Math.min(chopCap(CFG, islandOf(s)), chopPerHour(CFG, islandOf(s)) * gameHours(s.chopAt, now)));

/** Visual tier of a ship sprite: upgraded hulls/sails look grander. */
export const shipTier = (sh: GameShip): 0 | 1 => (sh.up.hull + sh.up.sails + sh.up.cargo + sh.up.navigation >= 4 ? 1 : 0);

const clone = (s: GameState): GameState => structuredClone(s);
const log = (s: GameState, at: number, text: string, kind: LogEntry["kind"]) => {
  s.log = [{ at, text, kind }, ...s.log].slice(0, 40);
};
const fmt = (n: number) => n.toLocaleString("en-US");

export function routeLock(s: GameState, r: RouteDef): string | null {
  if (r.requires.buildings?.lighthouse) return "Needs a Lighthouse — arrives with the full expedition update.";
  if (r.requires.islandLevel && level(s) < r.requires.islandLevel) return `Needs island level ${r.requires.islandLevel} (upgrade the Captain's House).`;
  return null;
}

export function worstWear(r: RouteDef) {
  return r.wear + Math.max(0, ...r.hazards.map((h) => h.extraWear));
}

/** Heals the wounded and trains the soldiers that are due (only when something changes, so React can skip renders). */
function barracks(s: GameState, now: number): GameState {
  const healed = s.wounded.some((w) => w.healAt <= now);
  // the kind in training sets the pace and the Food
  const kind = trainKindOf(s);
  const rate = trainRate(s) / CFG.soldiers.kinds[kind].timeX;
  const foodEach = foodPerRecruit(kind);
  const due = Math.floor((Math.max(0, now - s.trainAt) / 3_600_000) * CLOCK_SPEED * rate);
  const room = soldiersMax(s) - s.soldiers;
  const fed = Math.floor(s.wallet.food / foodEach);
  const k = Math.max(0, Math.min(due, room, fed));
  // idle time while the barracks are full or the store is empty is not banked (checked at most once a minute)
  const stale = k < due && now - s.trainAt > 60_000;
  if (!healed && k === 0 && !stale) return s;
  const n = clone(s);
  if (healed) n.wounded = n.wounded.filter((w) => w.healAt > now);
  if (k > 0) {
    n.soldiers += k;
    if (kind === "able") n.able = (n.able ?? 0) + k;
    if (kind === "veteran") n.veteran = (n.veteran ?? 0) + k;
    n.wallet.food -= k * foodEach;
  }
  n.trainAt = k < due ? now : n.trainAt + Math.round((k / rate) * (3_600_000 / CLOCK_SPEED));
  return n;
}

/** Brings Gold waiting aboard ashore while the Vault has room (only when something moves, so React can skip renders). */
function unload(s: GameState): GameState {
  let room = goldCap(s) - s.wallet.gold;
  if (room <= 0 || !s.ships.some((sh) => (sh.hold ?? 0) > 0)) return s;
  const n = clone(s);
  for (const sh of n.ships) {
    const take = Math.min(room, sh.hold ?? 0);
    if (take <= 0) continue;
    sh.hold = (sh.hold ?? 0) - take;
    n.wallet.gold += take;
    n.earnedGold = (n.earnedGold ?? 0) + take;
    room -= take;
  }
  return n;
}

/** Gold the game paid still in the Vault: at most the Gold held, since Gold brought in is spent first. */
export const earnedGoldOf = (s: GameState) => Math.max(0, Math.min(s.earnedGold ?? 0, s.wallet.gold));
/** Gold brought in from Stellar that could be taken out again (the earned Gold never is). */
export const withdrawableGold = (s: GameState) => Math.max(0, s.wallet.gold - earnedGoldOf(s));
/** Keeps `earnedGold` no larger than the Gold held, after a spend (the server runs it after every action). */
export function settleEarnedGold(s: GameState): GameState {
  if (!s.earnedGold || s.earnedGold <= s.wallet.gold) return s;
  return { ...s, earnedGold: Math.max(0, s.wallet.gold) };
}

/**
 * Credits Gold the game paid: up to the Vault's room; what doesn't fit is returned (a voyage keeps it
 * aboard). Game Gold: it is never withdrawn.
 */
function earnGold(n: GameState, gold: number) {
  const add = Math.max(0, Math.min(Math.floor(gold), goldCap(n) - n.wallet.gold));
  n.wallet.gold += add;
  n.earnedGold = (n.earnedGold ?? 0) + add;
  return add;
}

/** Gold waiting aboard the fleet. */
export const goldAboard = (s: GameState) => s.ships.reduce((a, sh) => a + (sh.hold ?? 0), 0);

/** Launches a finished ship from the slipway. */
function slipway(s: GameState, now: number): GameState {
  const b = s.shipBuild;
  if (!b || b.endsAt > now) return s;
  const n = clone(s);
  n.ships.push({ id: `s${n.nextId++}`, cls: b.cls, name: b.name, up: { ...ZERO_UPGRADES }, durability: CFG.ships[b.cls].durability, berth: b.berth, voyage: null });
  n.shipBuild = null;
  log(n, b.endsAt, `The shipwrights launched the ${CFG.ships[b.cls].name} "${b.name}".`, "ship");
  return n;
}

/** Applies finished constructions and ship builds, heals the wounded and trains soldiers. */
export function settle(s: GameState, now: number): GameState {
  s = unload(slipway(barracks(s, now), now));
  if (!s.construction || s.construction.endsAt > now) return s;
  const n = clone(s);
  const c = n.construction!;
  n.buildings[c.building] = c.toLevel;
  n.construction = null;
  const text =
    c.building === "harbor"
      ? c.toLevel === 1
        ? "The old harbour is restored — two berths are ready."
        : `Port ${c.toLevel} is open — two more berths.`
      : c.toLevel === 1
        ? `The ${CFG.buildings[c.building].name} is built.`
        : `${CFG.buildings[c.building].name} reached level ${c.toLevel}.`;
  log(n, c.endsAt, text, "build");
  return n;
}

/** How long a voyage on `route` takes: a captain's very first voyage comes home in a minute (CFG.tutorial). */
export const voyageSeconds = (s: GameState, route: RouteDef) =>
  s.voyages === 0 && !s.ships.some((x) => x.voyage) ? CFG.tutorial.durationSeconds : route.durationSeconds;

export function startVoyage(s: GameState, shipId: string, routeId: RouteId, now: number, rng: Rng): Result {
  const ship = s.ships.find((x) => x.id === shipId);
  if (!ship) return { ok: false, error: "That ship is not in your harbour." };
  if (ship.voyage) return { ok: false, error: `${ship.name} is already at sea.` };
  const route = CFG.routes[routeId];
  const lock = routeLock(s, route);
  if (lock) return { ok: false, error: lock };
  if (ship.durability <= route.wear) return { ok: false, error: `${ship.name} needs repairs before this voyage.` };
  const crew = crewOf(ship.cls);
  if (readySoldiers(s) < crew) return { ok: false, error: `${ship.name} needs a crew of ${crew} soldiers — ${readySoldiers(s)} are ready. Train more at the Training Grounds.` };
  const n = clone(s);
  const sh = n.ships.find((x) => x.id === shipId)!;
  const supplies = suppliesFor(CFG, route, sh.cls);
  let rations = false;
  // supplies the Vault can't cover come out of the Gold waiting aboard this ship
  const fromHold = Math.min(sh.hold ?? 0, Math.max(0, (supplies.gold ?? 0) - n.wallet.gold));
  if (fromHold > 0 && canAfford({ ...n.wallet, gold: n.wallet.gold + fromHold }, supplies)) {
    sh.hold = (sh.hold ?? 0) - fromHold;
    n.wallet.gold += fromHold;
  }
  if (canAfford(n.wallet, supplies)) {
    for (const k of RESOURCE_IDS) n.wallet[k] -= supplies[k] ?? 0;
    n.spentGold += supplies.gold ?? 0;
  } else if (route.rationsFallbackKeptBp !== undefined) {
    rations = true;
  } else {
    const miss = shortfall(n.wallet, supplies);
    return { ok: false, error: `Not enough supplies: missing ${Object.entries(miss).map(([k, v]) => `${fmt(v!)} ${k}`).join(", ")}.` };
  }
  // the ship sails into the reward pool: its share is its power over the power of every ship at sea (itself included)
  const power = shipPower(CFG, sh.cls, sh.up);
  const pool = { minuteBudget: poolMinuteBudget(CFG, poolNow()), totalPower: totalPowerAtSea(n) + power };
  // Deckhands board first: the Able Seamen and Veterans stay ashore for the Sea Battle unless they are needed
  const ready = readyBy(s);
  const decks = Math.min(ready.deckhand, crew);
  const able = Math.min(ready.able, crew - decks);
  const mix = { able, veteran: Math.max(0, crew - decks - able) };
  sh.voyage = { routeId, crew, mix, power, startedAt: now, endsAt: now + gameMs(voyageSeconds(s, route)), rations, outcome: resolveExpedition(CFG, route, sh.cls, sh.up, rng, { rations, crew, crewMix: mix, pool }) };
  log(n, now, `${sh.name} set sail on the ${route.name}${rations ? " on the harbour master's rations" : ""}.`, "voyage");
  return { ok: true, state: n, message: rations ? "No supplies to pay for — the harbour master fronted basic rations (75 % loot)." : undefined };
}

export function claimVoyage(s: GameState, shipId: string, now: number): Result {
  const ship = s.ships.find((x) => x.id === shipId);
  if (!ship?.voyage) return { ok: false, error: "Nothing to collect." };
  if (ship.voyage.endsAt > now) return { ok: false, error: `${ship.name} is still at sea.` };
  const n = clone(s);
  const sh = n.ships.find((x) => x.id === shipId)!;
  const v = sh.voyage!;
  const out = v.outcome;
  const route = CFG.routes[v.routeId];
  const credited = { ...out.loot };
  const wasted: Partial<Wallet> = {};
  // Gold as well as Diamonds: game Gold; what the Vault can't hold waits aboard
  credited.gold = earnGold(n, out.loot.gold);
  const aboard = out.loot.gold - credited.gold;
  if (aboard > 0) sh.hold = (sh.hold ?? 0) + aboard;
  for (const k of RESOURCE_IDS) {
    if (k === "gold") continue;
    const cap = capFor(n, k);
    const add = Math.min(out.loot[k], Math.max(0, cap - n.wallet[k]));
    n.wallet[k] += add;
    credited[k] = add;
    if (add >= out.loot[k]) continue;
    wasted[k] = out.loot[k] - add;
  }
  let relic: string | null = null;
  if (out.relic) {
    relic = RELIC_NAMES[(n.relics.length * 5 + n.voyages) % RELIC_NAMES.length]!;
    n.relics.unshift({ id: `r${n.nextId++}`, name: relic, foundAt: now, ship: sh.name });
  }
  if (out.blueprint && !n.blueprints.includes("ghost_vessel")) n.blueprints.push("ghost_vessel");
  const max = shipStats(CFG, sh.cls, sh.up).durability;
  sh.durability = Math.max(0, Math.min(max, sh.durability) - out.wear);
  sh.voyage = null;
  n.xp += out.xp;
  n.voyages += 1;
  const diamonds = earnDiamonds(n, diamondsFor(CFG, out.loot.gold), now, "voyages");
  // casualties: the dead are gone, the wounded rest in the infirmary
  n.soldiers = Math.max(0, n.soldiers - out.dead);
  if (out.deadBy) {
    n.able = Math.max(0, (n.able ?? 0) - out.deadBy.able);
    n.veteran = Math.max(0, (n.veteran ?? 0) - out.deadBy.veteran);
  }
  if (out.wounded) n.wounded.push({ n: out.wounded, healAt: now + gameMs(CFG.soldiers.healHours * 3600), able: out.woundedBy?.able ?? 0, veteran: out.woundedBy?.veteran ?? 0 });
  if (out.hazard) log(n, now, `${sh.name}: ${out.hazard.log}`, "hazard");
  if (out.dead || out.wounded) log(n, now, `${sh.name}'s crew: ${casualtyText(out.dead, out.wounded)}.`, "hazard");
  log(n, now, `${sh.name} returned from the ${route.name} with ${fmt(out.loot.gold)} Gold and ${fmt(diamonds)} Diamonds.`, "voyage");
  return {
    ok: true,
    state: n,
    chest: {
      ship: sh.name,
      route: route.name,
      loot: credited,
      relic,
      blueprint: out.blueprint,
      hazard: out.hazard?.name ?? null,
      log: out.hazard?.log ?? "Fair winds all the way.",
      overflow: out.overflow,
      wasted,
      aboard,
      dead: out.dead,
      wounded: out.wounded,
      diamonds,
    },
  };
}

/** What the first ship costs: the Shipyard's price, in Gold only. */
export const firstShipPrice = (cls: ShipClassId): Partial<Wallet> => ({ gold: shipPrice(CFG, cls, 0).gold ?? 0 });

/**
 * Gold tokens brought into the game: credited as Gold, one for one, whatever the Vault holds — it is
 * never turned away.
 */
export function depositGold(s: GameState, gold: number, now: number): Result {
  const add = Math.floor(gold);
  if (add <= 0) return { ok: false, error: "Nothing to deposit." };
  const n = clone(s);
  n.wallet.gold += add;
  log(n, now, `Gold brought in: +${fmt(add)} Gold.`, "info");
  return { ok: true, state: n, info: `+${fmt(add)} Gold in your Vault.` };
}

/** Gold taken out: it leaves the island at once; the token transfer follows. */
export function withdrawGold(s: GameState, gold: number, now: number): Result {
  const take = Math.floor(gold);
  if (take <= 0) return { ok: false, error: "Nothing to withdraw." };
  // Gold the game paid never leaves
  const can = withdrawableGold(s);
  if (can < take) return { ok: false, error: `You can withdraw ${fmt(can)} Gold: Gold earned in the game stays in the game.` };
  const n = clone(s);
  n.wallet.gold -= take;
  log(n, now, `Withdrawal: ${fmt(take)} Gold on its way to your Stellar account.`, "info");
  return { ok: true, state: n, info: `${fmt(take)} Gold is on its way to your Stellar account.` };
}

/** A withdrawal that couldn't be paid: its Gold comes back. */
export function refundGold(s: GameState, gold: number, note: string, now: number): Result {
  const add = Math.floor(gold);
  if (add <= 0) return { ok: false, error: "Nothing to refund." };
  const n = clone(s);
  n.wallet.gold += add;
  log(n, now, `Withdrawal refunded: +${fmt(add)} Gold (${note}).`, "info");
  return { ok: true, state: n };
}

/**
 * The player's first ship, any class, bought with Gold at its price.
 */
export function chooseFirstShip(s: GameState, cls: ShipClassId, now: number): Result {
  if (s.ships.length) return { ok: false, error: "You already have a ship." };
  if (s.buildings.harbor < 1) return { ok: false, error: "Restore the old harbour first — your ship needs a berth." };
  const price = firstShipPrice(cls);
  if (!canAfford(s.wallet, price)) return { ok: false, error: `The ${CFG.ships[cls].name} costs ${fmt(price.gold ?? 0)} Gold: bring Gold in at the Vault.` };
  const n = clone(s);
  for (const k of RESOURCE_IDS) n.wallet[k] -= price[k] ?? 0;
  n.spentGold += price.gold ?? 0;
  const name = SHIP_NAMES[0]!;
  n.ships.push({ id: `s${n.nextId++}`, cls, name, up: { ...ZERO_UPGRADES }, durability: CFG.ships[cls].durability, berth: 0, voyage: null });
  // the ship comes with its crew
  n.soldiers += CFG.ships[cls].crew;
  n.trainAt = now;
  log(n, now, `Your ${CFG.ships[cls].name} "${name}" is moored at the quay, with its crew of ${CFG.ships[cls].crew} pirates ready to sail.`, "ship");
  return { ok: true, state: n };
}

export function buildShip(s: GameState, cls: ShipClassId, now: number): Result {
  if (s.buildings.shipyard < 1) return { ok: false, error: "Build the Shipyard first." };
  const isl = islandOf(s);
  if (!shipClassesUnlocked(CFG, isl).includes(cls) || !meets(CFG, isl, CFG.ships[cls].requires)) return { ok: false, error: `${CFG.ships[cls].name} needs a bigger Shipyard.` };
  if (s.shipBuild) return { ok: false, error: `The shipwrights are still building the ${CFG.ships[s.shipBuild.cls].name}.` };
  const used = new Set(s.ships.map((x) => x.berth));
  const free = Array.from({ length: berths(s) }, (_, i) => i).find((i) => !used.has(i));
  if (free === undefined) return { ok: false, error: "Every berth is taken — build another port at the Harbor." };
  const price = shipPrice(CFG, cls, s.ships.length);
  if (!canAfford(s.wallet, price)) return { ok: false, error: missingText(s, price) };
  const n = clone(s);
  for (const k of RESOURCE_IDS) n.wallet[k] -= price[k] ?? 0;
  n.spentGold += price.gold ?? 0;
  const name = SHIP_NAMES[n.ships.length % SHIP_NAMES.length]!;
  // the first ship arrives at once (see `chooseFirstShip`); every later one takes the shipwrights a few minutes
  n.shipBuild = { cls, name, berth: free, startedAt: now, endsAt: now + gameMs(CFG.shipBuildSeconds) };
  log(n, now, `The shipwrights laid the keel of the ${CFG.ships[cls].name} "${name}".`, "ship");
  return { ok: true, state: n };
}

export function upgradeBuilding(s: GameState, id: SliceBuilding, now: number): Result {
  if (id !== "harbor" && s.buildings[id] < 1 && !placementOf(s, id)) return { ok: false, error: `Choose where to build the ${CFG.buildings[id].name} first.` };
  if (s.construction) return { ok: false, error: `The builders are busy with the ${CFG.buildings[s.construction.building].name}.` };
  const def = nextBuildingLevel(CFG, islandOf(s), id as BuildingId);
  if (!def) return { ok: false, error: "Already at the highest level." };
  if (!meets(CFG, islandOf(s), def.requires)) return { ok: false, error: `Needs island level ${def.requires?.islandLevel}.` };
  const cost = def.cost;
  if ((cost.gold ?? 0) > goldCap(s)) return { ok: false, error: "The Treasure Vault can't hold that much Gold yet — upgrade the Vault first." };
  if (!canAfford(s.wallet, cost)) return { ok: false, error: missingText(s, cost) };
  const n = clone(s);
  for (const k of RESOURCE_IDS) n.wallet[k] -= cost[k] ?? 0;
  n.spentGold += cost.gold ?? 0;
  n.construction = { building: id, toLevel: def.level, startedAt: now, endsAt: now + gameMs(def.buildSeconds) };
  log(n, now, def.level === 1 ? `Construction started: the ${CFG.buildings[id].name}.` : `Construction started: ${CFG.buildings[id].name} level ${def.level}.`, "build");
  return { ok: true, state: settle(n, now) };
}

/**
 * Builds the next port (two more berths). The Harbor's "level" is the number of ports; port 1 is the
 * ruined harbour every new island starts with — restoring it is free and quick (the Harbor's level 1).
 */
export function buildPort(s: GameState, now: number): Result {
  if (s.construction) return { ok: false, error: `The builders are busy with the ${CFG.buildings[s.construction.building].name}.` };
  if (s.buildings.harbor < 1) {
    const first = { ...CFG.buildings.harbor.levels[0]!, cost: CFG.buildings.harbor.levels[0]!.cost };
    if (!canAfford(s.wallet, first.cost)) return { ok: false, error: missingText(s, first.cost) };
    const n = clone(s);
    for (const k of RESOURCE_IDS) n.wallet[k] -= first.cost[k] ?? 0;
    n.construction = { building: "harbor", toLevel: 1, startedAt: now, endsAt: now + gameMs(first.buildSeconds) };
    log(n, now, "The builders set to work on the old harbour.", "build");
    return { ok: true, state: settle(n, now), info: "The builders set to work on the old harbour." };
  }
  const port = CFG.extraPortCosts[s.buildings.harbor - 1];
  const extra = port && { ...port, cost: port.cost };
  if (!extra) return { ok: false, error: "All ports are built." };
  if (!meets(CFG, islandOf(s), extra.requires)) return { ok: false, error: `Needs island level ${extra.requires.islandLevel}.` };
  if (!placementOf(s, `port${s.buildings.harbor + 1}`)) return { ok: false, error: `Choose where to build port ${s.buildings.harbor + 1} first.` };
  if ((extra.cost.gold ?? 0) > goldCap(s)) return { ok: false, error: "The Treasure Vault can't hold that much Gold yet — upgrade the Vault first." };
  if (!canAfford(s.wallet, extra.cost)) return { ok: false, error: missingText(s, extra.cost) };
  const n = clone(s);
  for (const k of RESOURCE_IDS) n.wallet[k] -= extra.cost[k] ?? 0;
  n.spentGold += extra.cost.gold ?? 0;
  const toLevel = s.buildings.harbor + 1;
  n.construction = { building: "harbor", toLevel, startedAt: now, endsAt: now + gameMs(extra.buildSeconds) };
  log(n, now, `Construction started: port ${toLevel}.`, "build");
  return { ok: true, state: settle(n, now) };
}

// ---------------------------------------------------------------------------------------------
// free placement: the captain puts every building, port and decoration where they like
// ---------------------------------------------------------------------------------------------

export type Spot = { c: number; r: number; rot: Rot };

export const placementOf = (s: GameState, id: string) => s.layout.find((p) => p.id === id);

/** Why a placement can't go there on this island (or null). `ignore`: the placement being moved. */
export function spotProblem(s: GameState, p: Placement, ignore?: string) {
  return placementProblem(islandMap(), s.layout, p, ignore);
}

/** How many of a kind the island may have: homes up to `maxHomes`, one well, one watchtower. */
export function decorLimit(_s: GameState, kind: DecorKind) {
  const d = CFG.decor;
  return kind === "house" ? d.maxHomes : kind === "well" ? d.wells : d.watchtowers;
}

/** What the next one costs: the first five homes are free, every further home costs $5. */
export function decorPrice(s: GameState, kind: DecorKind): Partial<Wallet> {
  return kind === "house" && decorCount(s, "house") >= CFG.decor.freeHomes ? CFG.decor.homeCost : {};
}
export const decorCount = (s: GameState, kind: DecorKind) => s.layout.filter((p) => p.kind === kind).length;

/** Chooses a building's spot and starts its level 1 there (no Gold, a little Wood, 10 seconds). */
export function placeBuilding(s: GameState, kind: BuildKind, spot: Spot, now: number): Result {
  const name = CFG.buildings[kind].name;
  if (s.buildings[kind] >= 1 || placementOf(s, kind)) return { ok: false, error: `The ${name} already stands — move it from its panel.` };
  if (s.construction) return { ok: false, error: `The builders are busy with the ${CFG.buildings[s.construction.building].name}.` };
  const level1 = CFG.buildings[kind].levels[0]!;
  const def = { ...level1, cost: level1.cost };
  if (!meets(CFG, islandOf(s), def.requires)) return { ok: false, error: `Needs island level ${def.requires?.islandLevel}.` };
  if (!canAfford(s.wallet, def.cost)) return { ok: false, error: missingText(s, def.cost) };
  const p: Placement = { id: kind, kind, c: spot.c, r: spot.r, rot: spot.rot };
  const why = spotProblem(s, p);
  if (why) return { ok: false, error: why };
  const n = clone(s);
  n.layout.push(p);
  for (const k of RESOURCE_IDS) n.wallet[k] -= def.cost[k] ?? 0;
  n.spentGold += def.cost.gold ?? 0;
  n.construction = { building: kind, toLevel: 1, startedAt: now, endsAt: now + gameMs(def.buildSeconds) };
  log(n, now, `Construction started: the ${name}.`, "build");
  return { ok: true, state: settle(n, now), info: `The builders are clearing the ground for the ${name}.` };
}

/** Chooses the spot of the next port on the shore and starts building it. */
export function placePort(s: GameState, spot: Spot, now: number): Result {
  if (s.buildings.harbor < 1) return { ok: false, error: "Restore the old harbour first." };
  const no = s.buildings.harbor + 1;
  if (!CFG.extraPortCosts[no - 2]) return { ok: false, error: "All ports are built." };
  const p: Placement = { id: `port${no}`, kind: "port", c: spot.c, r: spot.r, rot: spot.rot };
  const why = spotProblem(s, p);
  if (why) return { ok: false, error: why };
  const placed = { ...s, layout: [...s.layout.filter((o) => o.id !== p.id), p] };
  const r = buildPort(placed, now);
  return r.ok ? r : { ok: false, error: r.error };
}

/** Puts a free decoration (a home, a well, a watchtower) on the island at once. */
export function placeDecor(s: GameState, kind: DecorKind, spot: Spot, now: number): Result {
  if (level(s) < 1) return { ok: false, error: "Build the Captain's House first — the town grows around it." };
  if (decorCount(s, kind) >= decorLimit(s, kind)) return { ok: false, error: kind === "house" ? `Your island has room for ${CFG.decor.maxHomes} homes.` : `Your island has all its ${kind}s.` };
  const price = decorPrice(s, kind);
  if (!canAfford(s.wallet, price)) return { ok: false, error: missingText(s, price) };
  const p: Placement = { id: `${kind}${s.nextId}`, kind, c: spot.c, r: spot.r, rot: spot.rot };
  const why = spotProblem(s, p);
  if (why) return { ok: false, error: why };
  const n = clone(s);
  n.nextId++;
  n.layout.push(p);
  for (const k of RESOURCE_IDS) n.wallet[k] -= price[k] ?? 0;
  n.spentGold += price.gold ?? 0;
  log(n, now, `A new ${kind === "house" ? "home" : kind} on the island.`, "build");
  return { ok: true, state: n };
}

export function removeDecor(s: GameState, id: string): Result {
  const p = placementOf(s, id);
  if (!p || !FOOTPRINTS[p.kind].decor) return { ok: false, error: "Only decorations can be taken down." };
  return { ok: true, state: { ...clone(s), layout: s.layout.filter((o) => o.id !== id) } };
}

/** The construction going on at a placement, if any. */
const buildingAt = (s: GameState, p: Placement) => {
  const c = s.construction;
  if (!c) return false;
  return p.kind === "port" ? c.building === "harbor" && `port${c.toLevel}` === p.id : c.building === p.id;
};

/** Moves a building, port or decoration to a new spot (buildings and ports cost `moveCost`; decorations move free). */
export function moveBuilding(s: GameState, id: string, spot: Spot, now: number): Result {
  const p = placementOf(s, id);
  if (!p) return { ok: false, error: "There's nothing to move." };
  if (buildingAt(s, p)) return { ok: false, error: "Wait until the builders are done." };
  const free = !!FOOTPRINTS[p.kind].decor;
  const cost = free ? {} : CFG.moveCost;
  if (!canAfford(s.wallet, cost)) return { ok: false, error: missingText(s, cost) };
  const moved: Placement = { ...p, c: spot.c, r: spot.r, rot: spot.rot };
  const why = spotProblem(s, moved, id);
  if (why) return { ok: false, error: why };
  const n = clone(s);
  n.layout = n.layout.map((o) => (o.id === id ? moved : o));
  for (const k of RESOURCE_IDS) n.wallet[k] -= cost[k] ?? 0;
  n.spentGold += cost.gold ?? 0;
  log(n, now, free ? "Moved a decoration." : `The builders moved the ${p.kind === "port" ? `port` : CFG.buildings[p.kind as BuildKind].name}.`, "build");
  return { ok: true, state: n, info: free ? undefined : "Moved." };
}

export const kindName = (k: PlaceKind) => (k === "port" ? "Port" : k === "house" ? "Home" : k === "well" ? "Well" : k === "watchtower" ? "Watchtower" : CFG.buildings[k].name);

/**
 * What a ship's repair costs now. The harbour master's credit: a captain with no ship that can sail — none at
 * sea, every one in harbour too battered for the shortest voyage — and not enough Diamonds is never stuck: the Diamonds are
 * waived and only the Wood is paid (Wood the Lumber Camp always cuts). Otherwise a wrecked only ship could never earn the
 * Diamonds to mend her.
 */
export function repairQuote(s: GameState, ship: GameShip) {
  const max = shipStats(CFG, ship.cls, ship.up).durability;
  const cost = repairCost(CFG, islandOf(s), ship.cls, Math.max(0, max - ship.durability));
  const shortest = Math.min(...Object.values(CFG.routes).map((r) => r.wear));
  const stranded = !s.ships.some((sh) => !!sh.voyage || sh.durability > shortest);
  const credit = stranded && (s.diamonds ?? 0) < cost.diamonds;
  return { diamonds: credit ? 0 : cost.diamonds, wood: cost.wood, credit };
}

export function repairShip(s: GameState, shipId: string, now: number): Result {
  const ship = s.ships.find((x) => x.id === shipId);
  if (!ship) return { ok: false, error: "Unknown ship." };
  if (ship.voyage) return { ok: false, error: `${ship.name} is at sea.` };
  const max = shipStats(CFG, ship.cls, ship.up).durability;
  const missing = max - ship.durability;
  if (missing <= 0) return { ok: false, error: `${ship.name} is in perfect shape.` };
  //
  const cost = repairQuote(s, ship);
  const have = s.diamonds ?? 0;
  if (have < cost.diamonds || s.wallet.wood < cost.wood) return { ok: false, error: `Repairs cost ${fmt(cost.diamonds)} Diamonds and ${fmt(cost.wood)} Wood.` };
  const n = clone(s);
  n.diamonds = have - cost.diamonds;
  n.wallet.wood -= cost.wood;
  n.ships.find((x) => x.id === shipId)!.durability = max;
  // (the guide's repair tip is done once the captain has repaired a ship)
  if (n.guide && !n.guide.seen.includes("repair")) n.guide = { ...n.guide, seen: [...n.guide.seen, "repair"] };
  log(n, now, cost.credit ? `${ship.name} was patched up on the harbour master's credit, for ${fmt(cost.wood)} Wood.` : `${ship.name} was repaired for ${fmt(cost.diamonds)} Diamonds and ${fmt(cost.wood)} Wood.`, "ship");
  return { ok: true, state: n };
}

export function upgradeShip(s: GameState, shipId: string, track: ShipUpgradeId, now: number): Result {
  const ship = s.ships.find((x) => x.id === shipId);
  if (!ship) return { ok: false, error: "Unknown ship." };
  if (ship.voyage) return { ok: false, error: `${ship.name} is at sea.` };
  const to = ship.up[track] + 1;
  if (to > maxShipUpgradeLevel(CFG, islandOf(s), ship.cls)) return { ok: false, error: "Upgrade the Shipyard to refit further." };
  const full = shipUpgradeCost(CFG, ship.cls, to);
  if (!full) return { ok: false, error: "Fully refitted." };
  const cost = full;
  if (!canAfford(s.wallet, cost)) return { ok: false, error: missingText(s, cost) };
  const n = clone(s);
  for (const k of RESOURCE_IDS) n.wallet[k] -= cost[k] ?? 0;
  n.spentGold += cost.gold ?? 0;
  const sh = n.ships.find((x) => x.id === shipId)!;
  const before = shipStats(CFG, sh.cls, sh.up).durability;
  sh.up[track] = to;
  if (track === "hull") sh.durability += shipStats(CFG, sh.cls, sh.up).durability - before;
  log(n, now, `${sh.name}: ${track} refitted to level ${to}.`, "ship");
  return { ok: true, state: n };
}

/** Brings the Fishery's catch ashore (up to the food store's capacity). */
/** Chooses the kind the Training Grounds trains; the training clock starts again. */
export function setTrainKind(s: GameState, kind: SoldierKind, now: number): Result {
  const def = CFG.soldiers.kinds[kind];
  if (!def) return { ok: false, error: "Unknown kind of pirate." };
  if (s.buildings.training_grounds < def.trainingLevel) return { ok: false, error: `${def.plural} are trained from Training Grounds level ${def.trainingLevel}.` };
  const n = clone(s);
  n.trainKind = kind;
  n.trainAt = now;
  return { ok: true, state: n, info: `The Training Grounds now trains ${def.plural}.` };
}

export function collectCatch(s: GameState, now: number): Result {
  const caught = pendingCatch(s, now);
  if (caught <= 0) return { ok: false, error: "The boats haven't brought anything in yet." };
  const room = foodCap(s) - s.wallet.food;
  if (room <= 0) return { ok: false, error: "The food store is full — your soldiers eat it as they train; upgrade the Fishery for a bigger store." };
  const n = clone(s);
  const add = Math.min(room, caught);
  n.wallet.food += add;
  n.catchAt = now;
  log(n, now, `The fishing boats landed ${fmt(add)} Food${add < caught ? " (the food store is full)" : ""}.`, "info");
  return add < caught ? { ok: true, state: n, message: `Landed ${fmt(add)} Food — the store is full.` } : { ok: true, state: n, info: `Landed ${fmt(add)} Food.` };
}

/** Hauls the Lumber Camp's felled wood to the village (up to the wood storage). */
export function collectWood(s: GameState, now: number): Result {
  const felled = pendingWood(s, now);
  if (felled <= 0) return { ok: false, error: "The woodcutters are still at work." };
  const room = matCap(s) - s.wallet.wood;
  if (room <= 0) return { ok: false, error: "Your wood storage is full — spend some Wood first." };
  const n = clone(s);
  const add = Math.min(room, felled);
  n.wallet.wood += add;
  n.chopAt = now;
  log(n, now, `The woodcutters brought in ${fmt(add)} Wood${add < felled ? " (storage is full)" : ""}.`, "info");
  return add < felled ? { ok: true, state: n, message: `Brought in ${fmt(add)} Wood — storage is full.` } : { ok: true, state: n, info: `Brought in ${fmt(add)} Wood.` };
}


/**
 * Diamonds from Sea Battle treasure chests, brought
 * home from the battle: counted for this week (`banked`), within the daily limits.
 */
const utcDay = (now: number) => Math.floor(now / 86_400_000);
const seaDayOf = (s: GameState, now: number) => (s.seaDay?.day === utcDay(now) ? s.seaDay : { day: utcDay(now), chests: 0, tribute: 0 });
/** Chest Diamonds the island can still bank today. */
export const chestRoomToday = (s: GameState, now: number) => Math.max(0, CHEST.perDay * CHEST.maxDiamonds - seaDayOf(s, now).chests);

export function bankBattleChests(s: GameState, diamonds: number, now: number): Result {
  const want = Math.min(Math.floor(diamonds), chestRoomToday(s, now));
  if (want <= 0) return { ok: false, error: Math.floor(diamonds) > 0 ? "Today's battle treasure is banked — the rest waits for tomorrow." : "No treasure is waiting." };
  const n = clone(s);
  const day = seaDayOf(n, now);
  n.seaDay = { ...day, chests: day.chests + want };
  const add = earnDiamonds(n, want, now, "chests");
  // and Gold with them: `goldPerDiamond` game Gold a Diamond, as far as the Vault holds
  const gold = earnGold(n, add * CFG.season.goldPerDiamond);
  const g = gold ? ` and ${fmt(gold)} Gold` : "";
  log(n, now, `Treasure from the Sea Battle: ${fmt(add)} Diamond${add > 1 ? "s" : ""}${g}.`, "info");
  return { ok: true, state: n, banked: add, info: `Battle treasure: +${fmt(add)} Diamonds${gold ? `, +${fmt(gold)} Gold` : ""}.` };
}

/**
 * Tribute from the harbours the captain holds: Diamonds for the week's race, at most TRIBUTE_PER_DAY
 * a day.
 */
export function bankTribute(s: GameState, diamonds: number, now: number): Result {
  const day = seaDayOf(s, now);
  const want = Math.min(Math.floor(diamonds), Math.max(0, TRIBUTE_PER_DAY - day.tribute));
  if (want <= 0) return { ok: false, error: "No tribute to bank today." };
  const n = clone(s);
  n.seaDay = { ...day, tribute: day.tribute + want };
  const add = earnDiamonds(n, want, now, "tribute");
  const gold = earnGold(n, add * CFG.season.goldPerDiamond);
  log(n, now, `Tribute from your harbours: ${fmt(add)} Diamond${add > 1 ? "s" : ""}${gold ? ` and ${fmt(gold)} Gold` : ""}.`, "info");
  return { ok: true, state: n, banked: add, info: `Harbour tribute: +${fmt(add)} Diamonds${gold ? `, +${fmt(gold)} Gold` : ""}.` };
}

/**
 * The Sea Battle's damage comes home: each ship's hull is set to what she had left in the battle
 * (0 … 1 of her durability), so she must be repaired — with Diamonds and Wood — to sail sound again.
 */
export function applyBattleHulls(s: GameState, hulls: Record<string, number>, now: number): Result {
  const n = clone(s);
  let changed = false;
  for (const [id, left] of Object.entries(hulls)) {
    const sh = n.ships.find((x) => x.id === id);
    if (!sh || sh.voyage) continue;
    const max = shipStats(CFG, sh.cls, sh.up).durability;
    const d = Math.max(0, Math.min(max, Math.round(max * left)));
    if (d === sh.durability) continue;
    sh.durability = d;
    changed = true;
    log(n, now, d <= 0 ? `${sh.name} came home from the Sea Battle a wreck: repair her with Diamonds and Wood.` : `${sh.name} came home from the Sea Battle with ${d} / ${max} hull.`, "ship");
  }
  return changed ? { ok: true, state: n } : { ok: false, error: "No damage to bring home." };
}

/** Buys wood from the harbour market (poor rate, daily limit by island level). */
export function buyGoods(s: GameState, res: "wood" | "food", units: number, now: number): Result {
  if (s.buildings.marketplace < 1) return { ok: false, error: "Build the Marketplace first." };
  const day = Math.floor((now * CLOCK_SPEED) / 86_400_000);
  const bought = s.marketDay === day ? s.marketBought : 0;
  const left = marketDailyLimit(CFG, islandOf(s)) - bought;
  const label = res === "wood" ? "Wood" : "Food";
  if (left <= 0) return { ok: false, error: "The Marketplace is sold out for today." };
  const k = Math.min(units, left, Math.max(0, capFor(s, res) - s.wallet[res]));
  if (k <= 0) return { ok: false, error: res === "wood" ? "Your wood storage is full." : "Your food store is full." };
  const price = marketPrice(CFG, res, k)!;
  if (s.wallet.gold < price) return { ok: false, error: `${fmt(k)} ${label} costs ${fmt(price)} Gold.` };
  const n = clone(s);
  n.wallet.gold -= price;
  n.spentGold += price;
  n.wallet[res] += k;
  n.marketDay = day;
  n.marketBought = bought + k;
  log(n, now, `Bought ${fmt(k)} ${label} at the Marketplace for ${fmt(price)} Gold.`, "info");
  return { ok: true, state: n };
}

/** Goods (Wood and Food together) still for sale today. */
export function marketLeft(s: GameState, now: number) {
  const day = Math.floor((now * CLOCK_SPEED) / 86_400_000);
  return marketDailyLimit(CFG, islandOf(s)) - (s.marketDay === day ? s.marketBought : 0);
}

export function missingText(s: GameState, cost: Partial<Wallet>) {
  const miss = shortfall(s.wallet, cost);
  const parts = Object.entries(miss).map(([k, v]) => `${fmt(v!)} ${k === "mapFragments" ? "chart fragments" : k}`);
  return parts.length ? `Missing ${parts.join(", ")}.` : "";
}

/** Light structural check for state restored from browser storage. */
export function isGameState(x: unknown): x is GameState {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<GameState>;
  return s.v === 1 && !!s.wallet && Array.isArray(s.layout) && typeof s.goldEarned === "number" && !!s.buildings && Array.isArray(s.ships) && Array.isArray(s.log) && typeof s.nextId === "number";
}

/** A save read back from storage, or null if it isn't one. */
export function restoreSave(x: unknown): GameState | null {
  return isGameState(x) ? x : null;
}

/** Uniform integers from the browser's CSPRNG (a signed-out island; the server draws its own sealed seed). */
export const browserRng: Rng = {
  int(n) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / n) * n;
    do crypto.getRandomValues(buf);
    while (buf[0]! >= limit);
    return buf[0]! % n;
  },
};
