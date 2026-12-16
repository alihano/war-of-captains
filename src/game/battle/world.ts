/**
 * The open sea ("a much bigger map, with missions — attack a treasure ship, rob a passenger ship,
 * attack the royal ship — and ships for them that players can't buy"). Pure rules, no three.js: the ships that sail
 * only for missions, how strong they are against the captain's own class, the missions and their surprise chests, and
 * how each ship behaves at sea (patrol, escort, flee, strike, fight).
 *
 * Fair at every class: a mission ship's strength is a share of the captain's own class, never of a dearer one; chests
 * stay within the surprise-chest rules (`CHEST`: at most `maxDiamonds` each, at most `perDay` a day).
 */
import { aiDecide, angleDiff, bearing, clamp, ENCOUNTERS, FIRE, FIRING_ARC, forward, sideToward, type AiDecision, type AiSkill, type ClassStats, type SailLevel, type ShipState, type World } from "@/game/battle/rules";
import { HAUNT, PORTS, SCALE, SEA, toWorld, type RegionId } from "@/game/battle/sea-map";

// ---- the ships that sail only for missions ---------------------------------------------------------------------------

export type NpcType = "navy" | "treasure" | "packet" | "royal" | "lord";

export interface NpcDef {
  name: string;
  /** What the HUD calls her. */
  blurb: string;
  /** Strength against the captain's own class (fair at every class): multipliers of its stats. */
  k: { hull: number; sails: number; crew: number; maxSpeed: number; turnRate: number; reload: number; range: number; volley: number };
  /** Mines and fire barrels aboard (added to the class's, at least 0). */
  stores: { mines: number; barrels: number };
  /** Her captain's gunnery. */
  skill: AiSkill;
  /** She strikes her colours (gives up) below these shares of hull, crew or sails; null: fights to the end. */
  strikes: { hull: number; crew: number; sails: number } | null;
}

/** None of these can be bought: they sail only in the open sea, for the missions. */
export const NPCS: Record<NpcType, NpcDef> = {
  // the king's navy: the captain's own class (the same-class rule of the patrols)
  navy: { name: "Navy", blurb: "A navy ship of your own class", k: { hull: 1, sails: 1, crew: 1, maxSpeed: 1, turnRate: 1, reload: 1, range: 1, volley: 1 }, stores: { mines: 0, barrels: 0 }, skill: { reload: 1.2, spread: 0.12, rangeError: 0.2 }, strikes: null },
  // a plate-fleet galleon deep with silver: a big, slow, tough hull and few guns, running for a navy port
  treasure: {
    name: "Treasure Galleon",
    blurb: "Deep with silver, slow and heavy, running for a navy port",
    k: { hull: 1.6, sails: 1.25, crew: 1.4, maxSpeed: 0.8, turnRate: 0.82, reload: 1.35, range: 0.9, volley: 0.6 },
    stores: { mines: -9, barrels: -9 },
    skill: { reload: 1.3, spread: 0.15, rangeError: 0.24 },
    strikes: { hull: 0.25, crew: 0.2, sails: 0.1 },
  },
  // a passenger packet: fast, lightly armed, full of merchants and their purses; she strikes when badly hurt
  packet: {
    name: "Passenger Packet",
    blurb: "Merchants and their purses aboard; light guns, quick under sail",
    k: { hull: 0.9, sails: 1, crew: 1.2, maxSpeed: 0.95, turnRate: 1.05, reload: 1.5, range: 0.8, volley: 0.35 },
    stores: { mines: -9, barrels: -9 },
    skill: { reload: 1.4, spread: 0.16, rangeError: 0.26 },
    strikes: { hull: 0.45, crew: 0.4, sails: 0.25 },
  },
  // a lord of the Black Tide or her company (her stats, look and gunnery are her own: `lords.ts`); never strikes
  lord: { name: "Pirate lord", blurb: "A lord of the Black Tide", k: { hull: 1, sails: 1, crew: 1, maxSpeed: 1, turnRate: 1, reload: 1, range: 1, volley: 1 }, stores: { mines: 0, barrels: 0 }, skill: { reload: 1, spread: 0.08, rangeError: 0.14 }, strikes: null },
  // the king's own ship of the line: the strongest ship at sea, never strikes
  royal: {
    name: "Royal Ship of the Line",
    blurb: "The king's own colours: the strongest ship at sea",
    k: { hull: 1.5, sails: 1.3, crew: 1.35, maxSpeed: 0.95, turnRate: 0.9, reload: 0.95, range: 1.08, volley: 1.15 },
    stores: { mines: 1, barrels: 1 },
    skill: { reload: 0.94, spread: 0.05, rangeError: 0.09 },
    strikes: null,
  },
};

/** A mission ship's stats against the captain's class. */
export function npcStats(type: NpcType, base: ClassStats): ClassStats {
  // the navy sails the captain's own class, as it is
  if (type === "navy") return base;
  const d = NPCS[type];
  return {
    name: d.name,
    hull: Math.round(base.hull * d.k.hull),
    sails: Math.round(base.sails * d.k.sails),
    crew: Math.round(base.crew * d.k.crew),
    maxSpeed: base.maxSpeed * d.k.maxSpeed,
    turnRate: base.turnRate * d.k.turnRate,
    reload: base.reload * d.k.reload,
    range: Math.round(base.range * d.k.range),
    volley: Math.round(base.volley * d.k.volley),
    mines: Math.max(0, base.mines + d.stores.mines),
    barrels: Math.max(0, base.barrels + d.stores.barrels),
  };
}

/** True once a ship that can strike is beaten enough to give up. */
export function strikesNow(type: NpcType, s: ShipState, stats: ClassStats) {
  const st = NPCS[type].strikes;
  if (!st || s.sinking !== null) return false;
  return s.hull / stats.hull < st.hull || s.crew / stats.crew < st.crew || s.sails / stats.sails < st.sails;
}

// ---- missions --------------------------------------------------------------------------------------------------------

export type MissionKind = "treasure" | "packet" | "royal";

export interface MissionDef {
  kind: MissionKind;
  /** The mission's name on the board, and what to do. */
  name: string;
  brief: string;
  stars: number;
  /** The ship she is, and her escorts (navy ships of the captain's class). */
  target: NpcType;
  escorts: number;
  /** Practice XP for doing it. */
  xp: number;
  /** Odds of the surprise chest's tiers (coins, purse, silver, gold, hoard), as the patrols' `chestOdds`. */
  chestOdds: readonly [number, number, number, number, number];
  /** How it is won: sink her (or board her once she strikes), or board her (sinking fails it). */
  win: "sink-or-board" | "board" | "sink";
}

export const MISSIONS: Record<MissionKind, MissionDef> = {
  packet: {
    kind: "packet",
    name: "Rob the Passenger Packet",
    brief: "Make her strike her colours, then come alongside and board her. Sink her and the purses go down with her.",
    stars: 2,
    target: "packet",
    escorts: 0,
    xp: 220,
    chestOdds: [26, 32, 24, 12, 6],
    win: "board",
  },
  treasure: {
    kind: "treasure",
    name: "Attack the Treasure Galleon",
    brief: "A plate-fleet galleon and her escort run for a navy port. Sink her, or board her once she strikes, before she makes port.",
    stars: 4,
    target: "treasure",
    escorts: 1,
    xp: 380,
    chestOdds: [8, 18, 30, 28, 16],
    win: "sink-or-board",
  },
  royal: {
    kind: "royal",
    name: "Attack the King's Ship",
    brief: "A royal ship of the line and her escort, flying the king's colours. The hardest fight at sea: sink her.",
    stars: 5,
    target: "royal",
    escorts: 1,
    xp: 480,
    chestOdds: [12, 22, 28, 24, 14],
    win: "sink",
  },
};
export const MISSION_KINDS: MissionKind[] = ["packet", "treasure", "royal"];

/** Seconds before a new mission of the same kind is posted after one ends. */
export const MISSION_RESPAWN = 75;
/** Seconds before a sunk patrol's place is taken by a new navy ship. */
export const PATROL_RESPAWN = 120;

/** Where a mission ship starts and, for the treasure galleon, the port she runs for. */
export interface MissionPlan {
  x: number;
  z: number;
  heading: number;
  /** Her destination (the treasure galleon's port; the packet sails from port to port; the royal ship cruises round it), and how far out from its middle its waters begin. */
  to: { x: number; z: number; name: string; reach: number };
}

/** Lays out a mission somewhere in the sea, well away from the captain (and off every island). */
export function planMission(kind: MissionKind, from: { x: number; z: number }, land: (x: number, z: number) => boolean, r: () => number): MissionPlan {
  for (let tries = 0; tries < 60; tries++) {
    const to = PORTS[Math.floor(r() * PORTS.length)]!;
    // the royal ship cruises off a navy fort; the others start out at sea, a long way from their port
    const a = r() * Math.PI * 2;
    const far = kind === "royal" ? to.reach + 220 + r() * 200 : SEA.r * (0.18 + r() * 0.3);
    const x = to.x + Math.cos(a) * far;
    const z = to.z + Math.sin(a) * far;
    if (Math.hypot(x - SEA.x, z - SEA.z) > SEA.r * 0.85) continue;
    // a voyage away from the captain, not on top of him
    if (Math.hypot(x - from.x, z - from.z) < SEA.r * 0.12) continue;
    let clear = !land(x, z);
    for (let k = 0; k < 8 && clear; k++) clear = !land(x + Math.cos(k) * 40, z + Math.sin(k) * 40);
    if (!clear) continue;
    return { x, z, heading: bearing(x, z, to.x, to.z), to: { x: to.x, z: to.z, name: to.name, reach: to.reach } };
  }
  const p = toWorld(820, 420);
  return { x: p.x, z: p.z, heading: Math.PI, to: { x: PORTS[0]!.x, z: PORTS[0]!.z, name: PORTS[0]!.name, reach: PORTS[0]!.reach } };
}

/** A navy patrol's loop round its haunt at time t (its own island kept clear), in the world. */
export function patrolPoint(id: RegionId, t: number) {
  const h = HAUNT[id];
  const i = Object.keys(HAUNT).indexOf(id);
  const rx = (h.patrol[0] + h.isle * 1.6) * 1.2;
  const ry = (h.patrol[1] + h.isle * 1.25) * 1.2;
  // the point goes round at a cruising ship's pace (about 5 m/s), whatever the size of the loop
  const u = (t * 5) / (((rx + ry) / 2) * SCALE) + i * 1.7;
  return toWorld(h.x + Math.cos(u) * rx, h.y + Math.sin(u) * ry);
}

/** The skill of the navy ship that patrols a region (the encounter's). */
export const patrolSkill = (id: RegionId): AiSkill => ENCOUNTERS[id].ai;

// ---- seamanship for ships that aren't fighting ---------------------------------------------------------------------

/**
 * Steers for a heading and keeps off the land: tries the course, then wider turns either way (the same look-ahead as the
 * AI captain), at the sail given.
 */
export function steerFor(s: ShipState, desired: number, world: World, halfLength: number, sail: SailLevel): AiDecision {
  const clear = (h: number) => {
    const f = forward(h);
    for (const k of [1.6, 3, 5, 8]) if (world.land(s.x + f.x * halfLength * k, s.z + f.z * halfLength * k)) return false;
    return true;
  };
  let course = desired;
  if (!clear(course)) {
    for (const d of [0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI]) {
      if (clear(desired + d)) {
        course = desired + d;
        break;
      }
    }
  }
  return { wheel: clamp(-angleDiff(course, s.heading) * 2.2, -1, 1), sail, fire: null, ammo: s.ammo, drop: null };
}

/**
 * A merchantman running from the captain: before the wind and away from him, firing a broadside when he comes abeam
 * within range (and dropping nothing: she carries no stores).
 */
export function fleeDecide(s: ShipState, stats: ClassStats, from: ShipState, world: World, halfLength: number, goal: { x: number; z: number } | null): AiDecision {
  const away = bearing(from.x, from.z, s.x, s.z);
  // run away from him, bent towards her port if she has one
  let desired = away;
  if (goal) {
    const toGoal = bearing(s.x, s.z, goal.x, goal.z);
    const d = angleDiff(toGoal, away);
    desired = away + clamp(d, -1.1, 1.1);
  }
  const fromCenter = Math.hypot(s.x - world.center.x, s.z - world.center.z);
  if (fromCenter > world.radius * 0.85) desired = bearing(s.x, s.z, world.center.x, world.center.z);
  const out = steerFor(s, desired, world, halfLength, 3);
  const dist = Math.hypot(from.x - s.x, from.z - s.z);
  if (from.sinking === null) {
    const { side, off } = sideToward(s, from.x, from.z);
    if (off < FIRING_ARC * 0.85 && s.reload[side] <= 0 && dist < stats.range * 0.9) out.fire = side;
  }
  return out;
}

/** How far off a ship sees the captain and comes for him (or runs). */
export const sightRange = (stats: ClassStats) => Math.max(150, stats.range * 2.6);

/** The fighting captain (the patrols, escorts and the royal ship): the AI captain of the battles. */
export const fightDecide = aiDecide;

/** A fire barrel's reach, for the HUD hint. */
export const BARREL_REACH = FIRE.throw + FIRE.radius;
