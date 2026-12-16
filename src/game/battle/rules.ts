/**
 * Sea Battle: a practice mode where the captain sails one ship against an AI captain. Pure rules
 * here (no three.js): ship classes, sailing, the three kinds of shot, mines and fire barrels, damage, the AI and the
 * practice XP.
 *
 * The rules of this mode:
 * - PvE first: the opponent is the computer. PvP needs a real-time server, lag handling and cheat protection.
 * - No Gold token: the battle runs in the browser, so a result could be faked. It gives practice XP, and chests pay
 *   Diamonds and game Gold within fixed daily limits; anything withdrawable would need the server to check the battle.
 * - Matched by class: the opponent always sails the same class as the captain, so a dearer ship never decides a fight.
 *   PvP, if it comes, is matched the same way.
 *
 * Frame: x east, z south (three.js ground plane). A heading h points the bow along (cos h, −sin h); turning to
 * starboard lowers h. Side 1 is starboard (the right hand when looking at the bow), side −1 is port.
 */
import type { ShipClassId } from "@/game/config/types";
import { GAME_CONFIG_V1 } from "@/game/config/v1";

export type Side = 1 | -1;
/** 0 furled (drifting), 1 a little sail, 2 half sail (battle sails), 3 full sail. */
export type SailLevel = 0 | 1 | 2 | 3;

export interface ClassStats {
  name: string;
  hull: number;
  sails: number;
  crew: number;
  /** World units a second at full sail with the best wind. */
  maxSpeed: number;
  /** Radians a second with the rudder hard over at good speed. */
  turnRate: number;
  /** Seconds to reload one broadside with a full crew. */
  reload: number;
  /** Hull damage of a whole broadside of round shot that hits, shared among its guns (more guns aren't deadlier). */
  volley: number;
  /** How far a broadside of round shot carries. */
  range: number;
  /** Mines and fire barrels aboard: more on a bigger ship. */
  mines: number;
  barrels: number;
  /** Share of the crew losses a seasoned crew shrugs off (0 … 0.5), and how much faster it boards (1 …). */
  hardy?: number;
  board?: number;
}

/**
 * The captain's own crew: `quality` 0 is all Deckhands, 1 all Veterans (Able Seamen count half).
 * A seasoned crew reloads faster (up to a quarter), boards faster (up to 60 %) and loses fewer hands to grapeshot and
 * mines (up to half).
 */
export function withCrew(stats: ClassStats, quality: number): ClassStats {
  const q = clamp(quality, 0, 1);
  if (q <= 0) return stats;
  return { ...stats, reload: stats.reload * (1 - 0.25 * q), hardy: 0.5 * q, board: 1 + 0.6 * q };
}

/** Bigger ships: more hull, guns that reach further, more mines and fire barrels; smaller ones: faster and handier. */
const BASE: Record<ShipClassId, Omit<ClassStats, "name" | "crew" | "volley">> = {
  dinghy: { hull: 70, sails: 50, maxSpeed: 9.5, turnRate: 0.95, reload: 3.2, range: 42, mines: 1, barrels: 1 },
  xebec: { hull: 82, sails: 55, maxSpeed: 9.3, turnRate: 0.88, reload: 3.4, range: 44, mines: 1, barrels: 1 },
  sloop: { hull: 95, sails: 60, maxSpeed: 9, turnRate: 0.82, reload: 3.6, range: 46, mines: 2, barrels: 1 },
  war_galley: { hull: 115, sails: 68, maxSpeed: 8.7, turnRate: 0.75, reload: 3.8, range: 49, mines: 2, barrels: 1 },
  brigantine: { hull: 135, sails: 75, maxSpeed: 8.4, turnRate: 0.68, reload: 4, range: 52, mines: 2, barrels: 2 },
  junk: { hull: 160, sails: 82, maxSpeed: 7.9, turnRate: 0.61, reload: 4.25, range: 55, mines: 3, barrels: 2 },
  galleon: { hull: 185, sails: 90, maxSpeed: 7.4, turnRate: 0.54, reload: 4.5, range: 58, mines: 3, barrels: 2 },
  corsair_schooner: { hull: 180, sails: 88, maxSpeed: 7.8, turnRate: 0.57, reload: 4.35, range: 58, mines: 3, barrels: 2 },
  ghost_vessel: { hull: 175, sails: 85, maxSpeed: 8.2, turnRate: 0.6, reload: 4.2, range: 58, mines: 3, barrels: 3 },
  war_galleon: { hull: 218, sails: 98, maxSpeed: 7.5, turnRate: 0.52, reload: 4.6, range: 61, mines: 4, barrels: 3 },
  man_o_war: { hull: 260, sails: 110, maxSpeed: 6.8, turnRate: 0.44, reload: 5, range: 64, mines: 4, barrels: 3 },
  // the first-rate: the biggest hull and longest guns, and her vast spread of canvas keeps her faster than the Man-o'-War
  black_leviathan: { hull: 300, sails: 120, maxSpeed: 7.3, turnRate: 0.42, reload: 5.2, range: 68, mines: 5, barrels: 4 },
};
/** A broadside of round shot that all hits takes this share of a hull of its own class: about seven to sink a ship. */
const VOLLEY_SHARE = 0.15;

export const BATTLE_CLASSES = Object.fromEntries(
  (Object.keys(BASE) as ShipClassId[]).map((id) => [
    id,
    { ...BASE[id], volley: Math.round(BASE[id].hull * VOLLEY_SHARE), name: GAME_CONFIG_V1.ships[id].name, crew: GAME_CONFIG_V1.ships[id].crew },
  ]),
) as Record<ShipClassId, ClassStats>;

export const BATTLE_CLASS_IDS = Object.keys(BASE) as ShipClassId[];

/** The opponent sails the same class: what you paid for a ship never decides a battle. */
export const opponentClass = (cls: ShipClassId): ShipClassId => cls;

// ---- the enemies on the chart -------------------

/** How well an enemy captain fights: reload time against the class's, the spread of their broadsides, their range error. */
export interface AiSkill {
  reload: number;
  spread: number;
  rangeError: number;
}

export const ENCOUNTER_IDS = ["navy_patrol", "coast_guard", "privateer_hunter", "storm_blockade", "the_admiral"] as const;
export type EncounterId = (typeof ENCOUNTER_IDS)[number];

export interface Encounter {
  id: EncounterId;
  /** Who you fight, and where they cruise on the chart. */
  name: string;
  place: string;
  blurb: string;
  /** 1 … 5 */
  stars: number;
  ai: AiSkill;
  /** Practice XP is multiplied by this. */
  xp: number;
  /** Battles won (in this browser) before this enemy will come out. */
  winsNeeded: number;
  /** The odds (%) of each kind of surprise chest this enemy leaves when sunk (`CHEST_TIERS` order; the same for every class). */
  chestOdds: readonly [number, number, number, number, number];
}

/**
 * The enemies at sea. Every one still sails the captain's own class (same-class rule): they differ only in how well they
 * fight, and the harder ones come out once the captain has won a few battles. A sunk one leaves a surprise chest of Diamonds
 * (`chestOdds`): a harder enemy's is more often a rich one.
 */
export const ENCOUNTERS: Record<EncounterId, Encounter> = {
  navy_patrol: { id: "navy_patrol", name: "Navy Patrol", place: "The Shallows", blurb: "A green crew on a slow reload. Good for learning the guns.", stars: 1, ai: { reload: 1.35, spread: 0.16, rangeError: 0.26 }, xp: 1, winsNeeded: 0, chestOdds: [45, 30, 14, 8, 3] },
  coast_guard: { id: "coast_guard", name: "Coast Guard Cutter", place: "Smugglers' Coves", blurb: "Hunts smugglers in the coves; steady gunners.", stars: 2, ai: { reload: 1.2, spread: 0.12, rangeError: 0.2 }, xp: 1.25, winsNeeded: 1, chestOdds: [38, 30, 17, 10, 5] },
  privateer_hunter: { id: "privateer_hunter", name: "Privateer Hunter", place: "The Wide Blue", blurb: "A crack crew out on the open sea, paid for every pirate.", stars: 3, ai: { reload: 1.08, spread: 0.09, rangeError: 0.15 }, xp: 1.5, winsNeeded: 2, chestOdds: [30, 30, 20, 13, 7] },
  storm_blockade: { id: "storm_blockade", name: "Storm Coast Blockade", place: "The Storm Coast", blurb: "Veterans holding the storm coast. Quick to reload, hard to fool.", stars: 4, ai: { reload: 1, spread: 0.07, rangeError: 0.12 }, xp: 1.75, winsNeeded: 4, chestOdds: [24, 28, 23, 16, 9] },
  the_admiral: { id: "the_admiral", name: "The Admiral", place: "The Forgotten Isles", blurb: "The navy's finest captain. Every broadside counts.", stars: 5, ai: { reload: 0.94, spread: 0.05, rangeError: 0.09 }, xp: 2, winsNeeded: 6, chestOdds: [18, 26, 26, 19, 11] },
};

export const encounterLocked = (e: Encounter, wins: number) => wins < e.winsNeeded;

/**
 * Treasure chests: a sunk navy ship leaves a chest floating where she went down, for the captain to
 * sail over and take before it sinks. It is a surprise: what is inside is
 * drawn from `CHEST_TIERS` by the enemy's `chestOdds`, never more than `maxDiamonds`. The same odds for every class (a
 * dearer ship doesn't bring more), better from a harder enemy, at most `perDay` chests a day; the chests are only ever
 * won in battle, never sold. The Diamonds wait in this browser and are banked on the island when it is next open,
 * where the server holds them to the daily limits.
 */
/**
 * A held port's tribute:
 * TRIBUTE_PER_GUARD Diamonds a day for each ship that guarded it (1–3) while it is held; every port together pays at most
 * TRIBUTE_PER_DAY a day.
 */
export const TRIBUTE_PER_GUARD = 24;
export const TRIBUTE_PER_DAY = 300;

export const CHEST = {
  perDay: 10,
  /** The most Diamonds a chest can hold. */
  maxDiamonds: 300,
  /** Seconds into the enemy's sinking when the chest bobs up (she is mostly under by then). */
  risesAfter: 7.5,
  /** Seconds it floats before it sinks. */
  floatSeconds: 45,
  /** How close (m) to the chest the keel must pass to take it aboard. */
  reach: 2.6,
};
/**
 * What a surprise chest can hold: from a few coins to the hoard. A chest pays Diamonds for the weekly race
 * (`diamonds`, the most `CHEST.maxDiamonds`) and game Gold with them.
 */
export const CHEST_TIERS = [
  { id: "coins", name: "A few coins", diamonds: [10, 25] },
  { id: "purse", name: "A purse of coins", diamonds: [25, 60] },
  { id: "silver", name: "Silver plate", diamonds: [60, 120] },
  { id: "gold", name: "Gold doubloons", diamonds: [120, 220] },
  { id: "hoard", name: "Treasure hoard", diamonds: [300, 300] },
] as const;
export type ChestTier = (typeof CHEST_TIERS)[number];
export interface ChestRoll {
  tier: ChestTier;
  /** The Diamonds it holds for the weekly race. */
  diamonds: number;
}

/** Opens a surprise chest of enemy `e`: a tier by its odds, then an amount within the tier, never above `CHEST.maxDiamonds`. */
export function rollChest(e: Pick<Encounter, "chestOdds">, r: () => number): ChestRoll {
  let pick = r() * e.chestOdds.reduce((a, b) => a + b, 0);
  let i = 0;
  while (i < CHEST_TIERS.length - 1 && pick >= e.chestOdds[i]!) pick -= e.chestOdds[i++]!;
  const tier = CHEST_TIERS[i]!;
  const k = r();
  const diamonds = Math.min(CHEST.maxDiamonds, Math.round(tier.diamonds[0] + (tier.diamonds[1] - tier.diamonds[0]) * k));
  return { tier, diamonds };
}

/** The Diamonds a chest of enemy `e` holds on average (each tier at the middle of its range). */
export const chestAverageDiamonds = (e: Pick<Encounter, "chestOdds">) => CHEST_TIERS.reduce((a, t, i) => a + ((e.chestOdds[i]! / 100) * (t.diamonds[0] + t.diamonds[1])) / 2, 0);

/** The chest a battle against `e` offers, drawn now, with `takenToday` chests already taken today (null: the day's are gone). */
export const chestOffer = (e: Pick<Encounter, "chestOdds">, takenToday: number, r: () => number): ChestRoll | null => (takenToday < CHEST.perDay ? rollChest(e, r) : null);

// ---- the three kinds of shot -------------------------------------------------------------------

export type Ammo = "round" | "chain" | "grape" | "fire";
export const AMMO_IDS: Ammo[] = ["round", "chain", "grape", "fire"];

export interface AmmoDef {
  name: string;
  /** What it is for, on the HUD. */
  role: string;
  /** Range as a share of the class's round-shot range. */
  range: number;
  /** Extra spread of the balls (radians). */
  spread: number;
  /** Balls each gun fires (grapeshot scatters). */
  pellets: number;
  /** Of a whole broadside that hits: hull as a share of the volley; sails and crew as shares of the target's own. */
  hull: number;
  sails: number;
  crew: number;
  /** Loading time as a share of the class's (heated shot takes longer: the ball comes out of the furnace). */
  reload: number;
  /** Seconds a hit sets the ship burning (0: none); the fire eats the hull for as long (`FIRE.burnPerSecond`). */
  ignite: number;
}

export const AMMO: Record<Ammo, AmmoDef> = {
  round: { name: "Round shot", role: "Holes the hull", range: 1, spread: 0, pellets: 1, hull: 1, sails: 0.06, crew: 0.05, reload: 1, ignite: 0 },
  chain: { name: "Chain shot", role: "Shreds sails: slows them", range: 0.72, spread: 0.02, pellets: 1, hull: 0.3, sails: 0.32, crew: 0.03, reload: 1, ignite: 0 },
  grape: { name: "Grapeshot", role: "Cuts down crew: slower reloads", range: 0.55, spread: 0.09, pellets: 3, hull: 0.22, sails: 0.04, crew: 0.22, reload: 1, ignite: 0 },
  // heated shot: red-hot balls that set the ship on fire and leave it scorched
  fire: { name: "Fire shot", role: "Sets them ablaze: burns on", range: 0.82, spread: 0.02, pellets: 1, hull: 0.4, sails: 0.08, crew: 0.04, reload: 1.3, ignite: 8 },
};
/** A ship burns at most this long from fire shot, however many hits. */
export const BURN_MAX = 12;

export const ammoRange = (stats: ClassStats, ammo: Ammo) => stats.range * AMMO[ammo].range;

// ---- mines and fire barrels ------------------------------------------------------------------------------------------

/** A mine dropped astern arms after a moment and goes off under any hull that touches it, its owner's too. */
export const MINE = { arm: 1.6, radius: 2.2, life: 80, hull: 0.16, sails: 0.08, crew: 0.1 } as const;
/** A fire barrel thrown overboard leaves burning oil on the sea; a ship in it catches fire and burns a while after. */
export const FIRE = { throw: 15, radius: 7, life: 14, hullPerSecond: 0.03, burnAfter: 3.5, burnPerSecond: 0.012 } as const;
/** Seconds between two drops (mines or barrels). */
export const DROP_COOLDOWN = 2.5;
/**
 * A burst of speed: every hand to the sheets and the sweeps — for `seconds` the ship drives at
 * `factor` times her speed (even with little canvas set she makes a good part of her best), picking up way quickly;
 * then the crew needs `cooldown` seconds (counted from the start) before they can do it again.
 */
export const BOOST = { factor: 1.5, seconds: 8, cooldown: 40 } as const;
/** Changing shot on a loaded broadside means drawing the charge and reloading, at this share of the reload time. */
export const SWITCH_RELOAD = 0.6;

export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Sailing speed for the angle between the bow and where the wind blows to (0: running before it, π: straight into it).
 * Best on a beam reach, still good running, slower close-hauled and slowest into the wind (kept above a third, so a
 * battle never stalls).
 */
export function windFactor(rel: number) {
  const a = Math.abs(angleDiff(rel, 0));
  const table: [number, number][] = [
    [0, 0.8],
    [Math.PI / 4, 0.95],
    [Math.PI / 2, 1],
    //: close-hauled and head to wind lose less
    [(2 * Math.PI) / 3, 0.78],
    [(5 * Math.PI) / 6, 0.66],
    [Math.PI, 0.55],
  ];
  for (let i = 1; i < table.length; i++) {
    const [a1, f1] = table[i]!;
    const [a0, f0] = table[i - 1]!;
    if (a <= a1) return lerp(f0, f1, (a - a0) / (a1 - a0));
  }
  return 0.35;
}

const SAIL_POWER: Record<SailLevel, number> = { 0: 0.04, 1: 0.4, 2: 0.7, 3: 1 };

export interface ShipState {
  x: number;
  z: number;
  heading: number;
  speed: number;
  /** The rudder as it stands (−1 port … 1 starboard); it follows the wheel at a rudder's pace. */
  rudder: number;
  sail: SailLevel;
  hull: number;
  sails: number;
  /** Men aboard (fractional while grapeshot works through them; shown rounded up). */
  crew: number;
  /** Seconds until each broadside is loaded again (port, starboard). */
  reload: { [K in Side]: number };
  /** The shot chosen for the next loads, and what each broadside holds (or is loading). */
  ammo: Ammo;
  loaded: { [K in Side]: Ammo };
  /** Seconds since the shot was last changed (the AI holds a choice a while). */
  ammoSince: number;
  mines: number;
  barrels: number;
  /** Seconds until the next mine or barrel can go over the side. */
  dropCooldown: number;
  /** Seconds of speed boost left, and until the next one can start. */
  boost: number;
  boostCooldown: number;
  /** Seconds the ship keeps burning. */
  burning: number;
  /** Seconds since the ship began to sink, or null while it floats. */
  sinking: number | null;
  /** The bow is on the ground: the ship stops until it turns away. */
  aground: boolean;
}

export function newShip(stats: ClassStats, x: number, z: number, heading: number): ShipState {
  return {
    x,
    z,
    heading,
    speed: stats.maxSpeed * 0.45,
    rudder: 0,
    sail: 2,
    hull: stats.hull,
    sails: stats.sails,
    crew: stats.crew,
    reload: { 1: 0, [-1]: 0 },
    ammo: "round",
    loaded: { 1: "round", [-1]: "round" },
    ammoSince: 99,
    mines: stats.mines,
    barrels: stats.barrels,
    dropCooldown: 0,
    boost: 0,
    boostCooldown: 0,
    burning: 0,
    sinking: null,
    aground: false,
  };
}

export const forward = (h: number) => ({ x: Math.cos(h), z: -Math.sin(h) });
/** The outward normal of a broadside. */
export const sideNormal = (h: number, side: Side) => ({ x: side * Math.sin(h), z: side * Math.cos(h) });
/** The heading of a side's normal (as an angle in the heading frame). */
export const sideAngle = (h: number, side: Side) => h - (side * Math.PI) / 2;
/** The heading that points from a towards b. */
export const bearing = (ax: number, az: number, bx: number, bz: number) => Math.atan2(-(bz - az), bx - ax);

/**
 * Reload time grows as the crew thins: three quarters of a crew takes
 * 1.25× as long, half a crew 1.6×, a quarter 2.3×, the last hands 4×.
 */
export const reloadSeconds = (stats: ClassStats, s: ShipState) => stats.reload / (0.25 + 0.75 * clamp(s.crew / stats.crew, 0, 1));

/**
 * How much of a ship's speed her canvas still gives: in step with the sails left, so every hit to the
 * sails slows her and with none left she lies dead in the water.
 */
export const canvasLeft = (stats: ClassStats, s: ShipState) => clamp(s.sails / stats.sails, 0, 1);

/**
 * Chooses the shot for the next loads. A broadside still loading takes the new shot at no cost; a loaded one with the
 * other shot draws its charge and reloads (at `SWITCH_RELOAD` of the reload time).
 */
export function selectAmmo(s: ShipState, stats: ClassStats, ammo: Ammo) {
  if (s.ammo === ammo || s.sinking !== null) return;
  s.ammo = ammo;
  s.ammoSince = 0;
  for (const side of [1, -1] as const) {
    if (s.loaded[side] === ammo) continue;
    if (s.reload[side] <= 0) s.reload[side] = reloadSeconds(stats, s) * SWITCH_RELOAD * AMMO[ammo].reload;
    s.loaded[side] = ammo;
  }
}

/** A broadside goes off: returns the shot it held and starts loading the chosen one. */
export function fireSide(s: ShipState, stats: ClassStats, side: Side, reloadFactor = 1): Ammo | null {
  if (s.sinking !== null || s.reload[side] > 0) return null;
  const shot = s.loaded[side];
  s.reload[side] = reloadSeconds(stats, s) * reloadFactor * AMMO[s.ammo].reload;
  s.loaded[side] = s.ammo;
  return shot;
}

export interface SailInput {
  /** The wheel: −1 port, 0 amidships, 1 starboard. */
  wheel: number;
  sail: SailLevel;
}

export interface World {
  /** Where the wind blows to (heading frame). */
  wind: number;
  /** True where a ship would run aground. */
  land: (x: number, z: number) => boolean;
  /** The battle area: ships can't sail out of it. */
  center: { x: number; z: number };
  radius: number;
}

const sinkIfHoled = (s: ShipState) => {
  if (s.hull <= 0 && s.sinking === null) {
    s.hull = 0;
    s.sinking = 0;
  }
};

/** One step of sailing: rudder, speed (sails, wind, torn canvas), turning, grounding, burning and the battle area's edge. */
export function stepShip(s: ShipState, stats: ClassStats, input: SailInput, world: World, dt: number, halfLength: number) {
  if (s.sinking !== null) {
    s.sinking += dt;
    s.speed = Math.max(0, s.speed - dt * 2);
    return;
  }
  s.sail = input.sail;
  s.rudder += clamp(clamp(input.wheel, -1, 1) - s.rudder, -dt * 1.8, dt * 1.8);
  for (const side of [1, -1] as const) s.reload[side] = Math.max(0, s.reload[side] - dt);
  s.ammoSince += dt;
  s.dropCooldown = Math.max(0, s.dropCooldown - dt);
  s.boost = Math.max(0, (s.boost ?? 0) - dt);
  s.boostCooldown = Math.max(0, (s.boostCooldown ?? 0) - dt);
  if (s.burning > 0) {
    s.burning = Math.max(0, s.burning - dt);
    s.hull = Math.max(0, s.hull - stats.hull * FIRE.burnPerSecond * dt);
    sinkIfHoled(s);
    if (s.sinking !== null) return;
  }

  const canvas = canvasLeft(stats, s);
  const sailing = stats.maxSpeed * SAIL_POWER[s.sail] * windFactor(angleDiff(s.heading, world.wind)) * canvas;
  const boosting = s.boost > 0;
  const target = boosting ? Math.max(sailing, stats.maxSpeed * 0.7 * canvas) * BOOST.factor : sailing;
  const rate = boosting ? 1.1 : target > s.speed ? 0.32 : 0.55;
  s.speed += (target - s.speed) * Math.min(1, dt * rate);

  // a ship with no way on can't steer: the slow turn she makes standing still needs a little canvas
  const steer = stats.turnRate * (0.3 * clamp(canvas * 4, 0, 1) + 0.7 * clamp(s.speed / (0.55 * stats.maxSpeed), 0, 1)) * (s.sail === 3 ? 0.85 : 1);
  s.heading -= s.rudder * steer * dt;

  const f = forward(s.heading);
  const nx = s.x + f.x * s.speed * dt;
  const nz = s.z + f.z * s.speed * dt;
  // the whole hull, not just the bow: the bow, the
  // bows and quarters on either side, the beam amidships and the stern; she is stopped if her next place would put more of
  // them on land or rock than her place now (so a ship already touching can still work her way off)
  const sx = -f.z;
  const sz = f.x;
  const beam = halfLength * 0.3;
  const pts: [number, number][] = [
    [halfLength, 0],
    [halfLength * 0.55, beam * 0.9],
    [halfLength * 0.55, -beam * 0.9],
    [0, beam * 1.05],
    [0, -beam * 1.05],
    [-halfLength * 0.6, beam * 0.85],
    [-halfLength * 0.6, -beam * 0.85],
    [-halfLength * 0.95, 0],
  ];
  /** How much of her is on land or rock at (x, z): the points touching, whether the bow is, and which side (+/−). */
  const hullHits = (x: number, z: number) => {
    let n = 0;
    let side = 0;
    let bow = false;
    for (const [a2, b2] of pts)
      if (world.land(x + f.x * a2 + sx * b2, z + f.z * a2 + sz * b2)) {
        n++;
        side += Math.sign(b2);
        if (b2 === 0 && a2 > 0) bow = true;
      }
    return { n, side, bow };
  };
  const before = hullHits(s.x, s.z);
  let mx = nx;
  let mz = nz;
  let after = hullHits(mx, mz);
  // a side brushing the rock: she slides along, pushed off it, instead of going in or sticking there
  if (after.n > before.n && !after.bow && after.side !== 0) {
    const push = Math.max(0.15, Math.abs(s.speed) * dt * 0.8) * -Math.sign(after.side);
    mx += sx * push;
    mz += sz * push;
    after = hullHits(mx, mz);
  }
  s.aground = after.n > before.n || (after.bow && !before.bow);
  if (!s.aground) {
    s.x = mx;
    s.z = mz;
  } else {
    s.speed *= Math.max(0, 1 - dt * 4);
  }
  const dx = s.x - world.center.x;
  const dz = s.z - world.center.z;
  const d = Math.hypot(dx, dz);
  if (d > world.radius) {
    s.x = world.center.x + (dx / d) * world.radius;
    s.z = world.center.z + (dz / d) * world.radius;
  }
}

/** Which broadside faces a point, and how far off that side's beam it lies (radians). */
export function sideToward(s: ShipState, x: number, z: number): { side: Side; off: number } {
  const b = bearing(s.x, s.z, x, z);
  const offStar = Math.abs(angleDiff(b, sideAngle(s.heading, 1)));
  const offPort = Math.abs(angleDiff(b, sideAngle(s.heading, -1)));
  return offStar <= offPort ? { side: 1, off: offStar } : { side: -1, off: offPort };
}

/** Within this angle of the beam a broadside bears on its target (and the guns lay for its range). */
export const FIRING_ARC = 0.42;

export interface Hit {
  hull: number;
  sails: number;
  crew: number;
}

const harm = (s: ShipState, hull: number, sails: number, crew: number): Hit => {
  s.hull = Math.max(0, s.hull - hull);
  s.sails = Math.max(0, s.sails - sails);
  s.crew = Math.max(0, s.crew - crew);
  sinkIfHoled(s);
  return { hull, sails, crew };
};

/**
 * One ball of a broadside strikes. `share` is its part of the whole broadside (1 / (guns × pellets)), so a broadside
 * that all hits does the shot's full effect, whatever the guns. Starts the sinking at 0 hull.
 */
export function applyHit(s: ShipState, stats: ClassStats, ammo: Ammo, share: number, rnd: () => number): Hit {
  if (s.sinking !== null) return { hull: 0, sails: 0, crew: 0 };
  const a = AMMO[ammo];
  const k = share * (0.8 + rnd() * 0.4);
  if (a.ignite > 0) s.burning = Math.min(BURN_MAX, Math.max(s.burning, a.ignite));
  return harm(s, stats.volley * a.hull * k, stats.sails * a.sails * k, stats.crew * a.crew * k * (1 - (stats.hardy ?? 0)));
}

/** A mine goes off under the hull. */
export function applyMine(s: ShipState, stats: ClassStats): Hit {
  if (s.sinking !== null) return { hull: 0, sails: 0, crew: 0 };
  return harm(s, stats.hull * MINE.hull, stats.sails * MINE.sails, stats.crew * MINE.crew * (1 - (stats.hardy ?? 0)));
}

/** A ship in burning oil: hull damage for the time spent in it, and it keeps burning a while after. */
export function applyFire(s: ShipState, stats: ClassStats, dt: number): Hit {
  if (s.sinking !== null) return { hull: 0, sails: 0, crew: 0 };
  s.burning = Math.max(s.burning, FIRE.burnAfter);
  return harm(s, stats.hull * FIRE.hullPerSecond * dt, 0, 0);
}

/** Starts a speed boost if the crew is ready for one (not while sinking). */
export function startBoost(s: ShipState): boolean {
  if (s.sinking !== null || s.boostCooldown > 0) return false;
  s.boost = BOOST.seconds;
  s.boostCooldown = BOOST.cooldown;
  return true;
}

/** Takes a mine or a barrel from the stores if one is left and the last drop is a while back. */
export function takeStore(s: ShipState, kind: "mine" | "barrel") {
  if (s.sinking !== null || s.dropCooldown > 0) return false;
  if (kind === "mine" ? s.mines <= 0 : s.barrels <= 0) return false;
  if (kind === "mine") s.mines--;
  else s.barrels--;
  s.dropCooldown = DROP_COOLDOWN;
  return true;
}

export interface AiDecision {
  wheel: number;
  sail: SailLevel;
  fire: Side | null;
  /** The shot the AI wants loaded (it changes only after holding a choice a while). */
  ammo: Ammo;
  /** A mine astern when you chase it, a fire barrel when you are close abeam. */
  drop: "mine" | "barrel" | null;
}

/**
 * The AI captain: brings a broadside to bear at about 60 % of its shot's range, sailing alongside; closes in when far,
 * opens the distance when too close; turns away from land and from the edge of the battle area; picks grapeshot close
 * to a well-manned ship, chain shot on a ship that is getting away, fire shot on one that isn't burning yet, round
 * shot otherwise; fires when a side bears;
 * drops a mine on a chaser and throws a fire barrel at a ship close abeam.
 */
/**
 * How close an AI captain fights: `pref` the distance it keeps, as a share of its shot's range; `away` how hard it may
 * turn away when closer than that (0: never); `close` beyond what share of the range it heads straight in.
 */
export interface FightStyle {
  pref: number;
  away: number;
  close: number;
}
/** The common gunnery: a broadside at 60 % of the range, opening the distance when too close. */
export const STANDOFF: FightStyle = { pref: 0.6, away: 0.6, close: 1.6 };
/**
 * The pirate lords and their company: they close to a third
 * of the range, hardly ever turn away, and come straight back in once out of range.
 */
export const BRAWL: FightStyle = { pref: 0.32, away: 0.15, close: 0.95 };

export function aiDecide(ai: ShipState, stats: ClassStats, target: ShipState, world: World, halfLength: number, style: FightStyle = STANDOFF): AiDecision {
  const dist = Math.hypot(target.x - ai.x, target.z - ai.z);
  const los = bearing(ai.x, ai.z, target.x, target.z);

  let ammo: Ammo = "round";
  if (dist < ammoRange(stats, "grape") * 1.05 && target.crew > stats.crew * 0.45) ammo = "grape";
  else if (dist < ammoRange(stats, "chain") * 1.05 && target.sails > stats.sails * 0.5 && target.speed > ai.speed * 1.15) ammo = "chain";
  else if (dist < ammoRange(stats, "fire") * 1.05 && target.burning <= 0 && target.hull > stats.hull * 0.35) ammo = "fire";
  if (ammo !== ai.ammo && ai.ammoSince < 8) ammo = ai.ammo;

  const range = ammoRange(stats, ammo);
  const pref = range * style.pref;
  let desired: number;
  if (dist > range * style.close) desired = los;
  else {
    const t1 = los + Math.PI / 2;
    const t2 = los - Math.PI / 2;
    const tangent = Math.abs(angleDiff(t1, ai.heading)) <= Math.abs(angleDiff(t2, ai.heading)) ? t1 : t2;
    const towards = Math.sign(angleDiff(los, tangent));
    desired = tangent + towards * (Math.PI / 2) * 0.7 * clamp((dist - pref) / pref, -style.away, 1);
  }
  // stay inside the battle area
  const fromCenter = Math.hypot(ai.x - world.center.x, ai.z - world.center.z);
  if (fromCenter > world.radius * 0.82) desired = bearing(ai.x, ai.z, world.center.x, world.center.z);
  // keep off the land: try the course, then wider turns either way
  const clear = (h: number) => {
    const f = forward(h);
    for (const k of [1.4, 2.6, 4]) if (world.land(ai.x + f.x * halfLength * k, ai.z + f.z * halfLength * k)) return false;
    return true;
  };
  if (!clear(desired)) {
    for (const d of [0.6, -0.6, 1.2, -1.2, 1.9, -1.9, Math.PI]) {
      if (clear(desired + d)) {
        desired += d;
        break;
      }
    }
  }
  const diff = angleDiff(desired, ai.heading);
  const wheel = clamp(-diff * 2.2, -1, 1);
  // (a brawler shortens sail only once close, so a faster ship doesn't overrun her and sail on out of range)
  const sail: SailLevel = dist > range * (style === STANDOFF ? 1 : style.pref * 1.6) ? 3 : 2;

  let fire: Side | null = null;
  let drop: AiDecision["drop"] = null;
  if (target.sinking === null) {
    const { side, off } = sideToward(ai, target.x, target.z);
    if (off < FIRING_ARC * 0.85 && ai.reload[side] <= 0 && dist < ammoRange(stats, ai.loaded[side]) * 0.95) fire = side;
    if (ai.dropCooldown <= 0) {
      const astern = Math.abs(angleDiff(los, ai.heading + Math.PI)) < 0.6;
      if (ai.mines > 0 && astern && dist < 30) drop = "mine";
      else if (ai.barrels > 0 && off < 0.7 && dist < FIRE.throw + FIRE.radius + 4) drop = "barrel";
    }
  }
  return { wheel, sail, fire, ammo, drop };
}

export interface BattleTally {
  won: boolean;
  shots: number;
  hits: number;
  seconds: number;
  /** The captain's hull left, 0 … 1. */
  hullLeft: number;
  /** The share of the enemy's hull the captain shot away, 0 … 1. */
  damageDealt: number;
  /** Diamonds in the treasure chest the captain took aboard (0: none offered, or it sank first). */
  chest?: number;
}

/**
 * Practice XP, the same for every class (a ship with more guns lands more balls, so XP counts
 * shares, not hits): a win 100 plus up to 50 for accuracy and up to 50 for the hull left (at most 200); a loss 10 plus
 * up to 40 for the damage done (at most 50).
 */
export function practiceXp(t: BattleTally) {
  const accuracy = t.shots > 0 ? clamp(t.hits / t.shots, 0, 1) : 0;
  if (!t.won) return Math.round(10 + clamp(t.damageDealt, 0, 1) * 40);
  return Math.round(100 + accuracy * 50 + clamp(t.hullLeft, 0, 1) * 50);
}

// ---- hulls that touch -----------

/** A hull seen from above: its middle, heading, half its length and half its beam. */
export interface HullBox {
  x: number;
  z: number;
  heading: number;
  half: number;
  beam: number;
}

/**
 * Whether two hulls overlap, as rectangles turned with their headings (separating axes): the axis to push them apart
 * along (unit, pointing from a to b) and by how much; null when they are clear.
 */
export function hullOverlap(a: HullBox, b: HullBox): { nx: number; nz: number; depth: number } | null {
  const axes = [forward(a.heading), forward(a.heading + Math.PI / 2), forward(b.heading), forward(b.heading + Math.PI / 2)];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const reach = (h: HullBox, ax: { x: number; z: number }) => {
    const f = forward(h.heading);
    const s = forward(h.heading + Math.PI / 2);
    return Math.abs(f.x * ax.x + f.z * ax.z) * h.half + Math.abs(s.x * ax.x + s.z * ax.z) * h.beam;
  };
  let best: { nx: number; nz: number; depth: number } | null = null;
  for (const ax of axes) {
    const along = dx * ax.x + dz * ax.z;
    const depth = reach(a, ax) + reach(b, ax) - Math.abs(along);
    if (depth <= 0) return null;
    if (!best || depth < best.depth) best = { nx: along >= 0 ? ax.x : -ax.x, nz: along >= 0 ? ax.z : -ax.z, depth };
  }
  return best;
}
