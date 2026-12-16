/**
 * The harbours that can be taken ("the forts and the towns on the chart can be captured — in a battle
 * we can destroy and take them; every town has 1, 2 or 3 ships guarding it which answer anyone who attacks; whoever
 * destroys the fort last takes the town"). Every town and navy fort of the sea — on the small isles and on the great
 * lands — with where its quay, its houses and its fort (a town's harbour battery) lie. Pure layout and rules, no Three.js:
 * the battle scene draws them and fights them.
 */
import { ALL_ISLES, coastPoint, FORT_ISLETS, greatLandHeight, ISLE_SHAPES, isleHeight, isletHeight, LAND_FIELDS, toWorld, type FortIslet } from "./sea-map";
import { TRIBUTE_PER_GUARD } from "./rules";

export type SiteKind = "town" | "fort";

export interface HarbourSite {
  id: string;
  name: string;
  kind: SiteKind;
  /** The shore the town is laid along (a point near the water's edge) and the way out to sea (unit). */
  sx: number;
  sz: number;
  ox: number;
  oz: number;
  /** The town's plots along the shore and its rows of houses. */
  cols: number;
  rows: number;
  /** A fort's garrison town beside it (a town has none). */
  garrison: { sx: number; sz: number } | null;
  /** The fort (a town's harbour battery): its middle, half its side, its yaw (front to the sea). */
  fx: number;
  fz: number;
  half: number;
  yaw: number;
  /** Ships guarding the harbour: 1, 2 or 3. */
  guards: 1 | 2 | 3;
  /** The small isle it is on (index into ISLE_SHAPES), or null on a great land. */
  isle: number | null;
  /** The little island its fort stands on, in front of the town (null: the fort is on the shore). */
  islet: FortIslet | null;
}

/** Half the side of a navy fort and of a town's harbour battery (m). */
//
export const FORT_HALF = 22;
export const BATTERY_HALF = 12;
/** Height of the fort's curtain walls above their foot (m). */
export const FORT_WALL_H = 7;
/**
 * How much the fort takes before it falls, in whole broadsides of the captain's own class (so every class needs the same
 * work: the damage of a shot scales with the volley, as between ships).
 */
export const SITE_BROADSIDES: Record<SiteKind, number> = { fort: 6, town: 4 };
/** What each kind of shot does to stone, as a share of a round shot. */
export const STONE_DAMAGE = { round: 1, chain: 0.2, grape: 0.12, fire: 0.7 } as const;
/**
 * The fort's guns: their reach from the front wall, as a share of the captain's own round-shot range (a fort outranges a
 * ship a little, never by much: ranges are 42–68 m), seconds between volleys, balls a volley and each ball's share of a
 * broadside.
 */
export const FORT_GUNS: Record<SiteKind, { reach: number; every: number; balls: number; share: number }> = {
  fort: { reach: 1.15, every: 5.5, balls: 4, share: 0.06 },
  town: { reach: 1.05, every: 6.5, balls: 3, share: 0.05 },
};
/** XP for taking one. */
export const SITE_XP: Record<SiteKind, number> = { fort: 400, town: 250 };
/** The chest it yields (tier odds, as the missions'). */
export const SITE_CHEST: Record<SiteKind, readonly [number, number, number, number, number]> = {
  fort: [6, 16, 30, 28, 20],
  town: [12, 24, 30, 22, 12],
};

/** A small seeded random source. */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hashOf = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The ground under (x, z) for a site: its isle's, or the great lands'. */
export function groundOf(site: { isle: number | null; islet?: FortIslet | null }) {
  const sh = site.isle === null ? null : ISLE_SHAPES[site.isle]!;
  const base = sh ? (x: number, z: number) => isleHeight(sh, x, z) : greatLandHeight;
  return site.islet ? (x: number, z: number) => Math.max(base(x, z), isletHeight(x, z)) : base;
}

/** The yaw that turns a model's +z towards (dx, dz). */
const faceTo = (dx: number, dz: number) => Math.atan2(dx, dz);

/**
 * Where a fort of side 2·half can stand: the candidates in turn, the first whose corners are all on land and not too
 * steep apart. Null if none.
 */
function fortSpot(cands: { x: number; z: number }[], half: number, ox: number, oz: number, ground: (x: number, z: number) => number, steep = 9) {
  const tx = -oz;
  const tz = ox;
  for (const c of cands) {
    const hs = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ].map(([u, v]) => ground(c.x + tx * u! + ox * v!, c.z + tz * u! + oz * v!));
    if (Math.min(...hs) > 0.6 && Math.max(...hs) - Math.min(...hs) < steep) return c;
  }
  return null;
}

function layout(id: string, name: string, kind: SiteKind, sx: number, sz: number, ox: number, oz: number, isle: number | null, cols: number, rows: number): HarbourSite | null {
  const ground = groundOf({ isle });
  const R = rng(hashOf(id));
  const tx = -oz;
  const tz = ox;
  const half = kind === "fort" ? FORT_HALF : BATTERY_HALF;
  /** The water's edge on the line out to sea through (px, pz). */
  const coastFrom = (px: number, pz: number) => {
    let wasLand = false;
    for (let d = -50; d <= 70; d += 1.5) {
      const x = px + ox * d;
      const z = pz + oz * d;
      if (ground(x, z) > 0.4) wasLand = true;
      else if (wasLand) return { x: x - ox * 1.5, z: z - oz * 1.5 };
    }
    return null;
  };
  /** A fort with its front wall standing in the water at the shore. */
  const atShore = (px: number, pz: number) => {
    const c = coastFrom(px, pz);
    if (!c) return null;
    for (const k of [3, 0, -3, 6]) {
      const x = c.x - ox * (half - k);
      const z = c.z - oz * (half - k);
      const corner = (u: number, v: number) => ground(x + tx * u + ox * v, z + tz * u + oz * v);
      const back = [corner(-half, -half), corner(half, -half)];
      const front = [corner(-half, half), corner(half, half)];
      if (Math.min(...back) > 0.4 && Math.min(...front) > -9 && Math.abs(back[0]! - back[1]!) < 10) return { x, z };
    }
    return null;
  };
  /** Or a little island just off the town, where the water is open and not too deep. */
  const offshore = (c: { x: number; z: number }) => {
    const flat = half * 1.45;
    const r = flat + 9;
    for (let d = 48; d <= 130; d += 6) {
      const x = c.x + ox * d;
      const z = c.z + oz * d;
      const h = ground(x, z);
      if (h > -2.5 || h < -16) continue;
      let open = true;
      for (let k = 0; k < 16 && open; k++) {
        const a = (k / 16) * Math.PI * 2;
        if (ground(x + Math.cos(a) * (r + 12), z + Math.sin(a) * (r + 12)) > -2) open = false;
      }
      if (open) return { x, z, flat, r };
    }
    return null;
  };
  let garrison: HarbourSite["garrison"] = null;
  let spot: { x: number; z: number } | null = null;
  let islet: FortIslet | null = null;
  // some harbours keep their fort on an islet in front of the town (half the forts, a third of the towns' batteries)
  const wantIslet = hashOf(id + ":islet") % (kind === "fort" ? 2 : 3) === 0;
  const shore = coastFrom(sx, sz);
  if (wantIslet && shore) {
    islet = offshore(shore);
    if (islet) spot = { x: islet.x, z: islet.z };
  }
  if (!spot) {
    if (kind === "fort") spot = atShore(sx, sz);
    else {
      // a town's harbour battery at one end of the quay, or the other
      const end = (cols / 2) * 8.4 + half + 6;
      spot = atShore(sx + tx * end, sz + tz * end) ?? atShore(sx - tx * end, sz - tz * end);
    }
  }
  if (!spot && !islet && shore) {
    islet = offshore(shore);
    if (islet) spot = { x: islet.x, z: islet.z };
  }
  // a steep or awkward shore: up from the water, steeper ground allowed (the walls stand on a deep foot)
  if (!spot) {
    const more: { x: number; z: number }[] = [];
    for (const back of [half - 2, half + 6, half + 18, half + 34, half + 52]) for (const along of [0, 30, -30, 60, -60]) more.push({ x: sx - ox * back + tx * along, z: sz - oz * back + tz * along });
    spot = fortSpot(more, half, ox, oz, ground, 20);
  }
  if (!spot) return null;
  if (kind === "fort") {
    // the garrison town: on the shore behind its islet, or along the shore beside the fort
    const side = R() < 0.5 ? -1 : 1;
    garrison = islet ? { sx, sz } : { sx: sx + tx * side * (half + 34), sz: sz + tz * side * (half + 34) };
  }
  if (islet) FORT_ISLETS.push(islet);
  return { id, name, kind, sx, sz, ox, oz, cols, rows, garrison, fx: spot.x, fz: spot.z, half, yaw: faceTo(ox, oz), guards: (1 + (hashOf(id + ":g") % 3)) as 1 | 2 | 3, isle, islet };
}

/** The shore and the way out to sea for a town on a great land: down to the nearest water, away from the land round it. */
function greatShore(wx: number, wz: number) {
  const h = greatLandHeight;
  const e = 6;
  let x = wx;
  let z = wz;
  let found = false;
  for (let k = 0; k < 160; k++) {
    if (h(x, z) < 0.4) {
      found = true;
      break;
    }
    let gx = h(x - e, z) - h(x + e, z);
    let gz = h(x, z - e) - h(x, z + e);
    const gl = Math.hypot(gx, gz);
    if (gl < 1e-4) {
      gx = 1;
      gz = 0;
    } else {
      gx /= gl;
      gz /= gl;
    }
    x += gx * 5;
    z += gz * 5;
  }
  if (!found) return null;
  let lx = 0;
  let lz = 0;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    for (const rr of [40, 90, 160]) {
      const hh = h(x + Math.cos(a) * rr, z + Math.sin(a) * rr);
      if (hh > 0.4) {
        lx += Math.cos(a) * Math.min(hh, 20);
        lz += Math.sin(a) * Math.min(hh, 20);
      }
    }
  }
  const ll = Math.hypot(lx, lz);
  if (ll < 1e-3) return null;
  const ox = -lx / ll;
  const oz = -lz / ll;
  let sx = x;
  let sz = z;
  for (let k = 0; k < 80 && h(sx, sz) < 0.4; k++) {
    sx -= ox * 3;
    sz -= oz * 3;
  }
  return { sx: sx - ox * 6, sz: sz - oz * 6, ox, oz };
}

/** The face of a small isle's harbour (the side its town looks out from), from the isle's own seed. */
export function isleHarbourFace(seed: number) {
  return rng(seed * 7 + 3)() * Math.PI * 2;
}

let cache: HarbourSite[] | null = null;
/** Every harbour that can be taken: the towns and forts of the small isles, then of the great lands. */
export function harbourSites(): HarbourSite[] {
  if (cache) return cache;
  const out: HarbourSite[] = [];
  ALL_ISLES.forEach((isle, k) => {
    if (isle.port !== "town" && isle.port !== "fort") return;
    const sh = ISLE_SHAPES[k]!;
    const face = isleHarbourFace(sh.seed);
    const c0 = coastPoint(sh, face, 0.92);
    const c1 = coastPoint(sh, face, 0.7);
    const c2 = coastPoint(sh, face, 1.2);
    const ol = Math.hypot(c2.x - c1.x, c2.z - c1.z) || 1;
    const name = isle.name ?? `Isle ${k}`;
    const site = layout(`isle:${k}`, name, isle.port, c0.x, c0.z, (c2.x - c1.x) / ol, (c2.z - c1.z) / ol, k, isle.port === "town" ? 8 : 5, isle.port === "town" ? 3 : 2);
    if (site) out.push(site);
  });
  for (const f of LAND_FIELDS)
    for (const tw of f.land.towns) {
      const w = toWorld(tw.x, tw.y);
      const s = greatShore(w.x, w.z);
      if (!s) continue;
      const site = layout(`land:${tw.name}`, tw.name, tw.kind, s.sx, s.sz, s.ox, s.oz, null, tw.kind === "town" ? 11 : 5, tw.kind === "town" ? 4 : 2);
      if (site) out.push(site);
    }
  cache = out;
  return out;
}

/** The harbour of a small isle (by its index), or of a great land's town (by name). */
export function siteOfIsle(k: number) {
  return harbourSites().find((s) => s.isle === k) ?? null;
}
export function siteOfTown(name: string) {
  return harbourSites().find((s) => s.isle === null && s.name === name) ?? null;
}

/** The fort's whole strength in broadsides, and what one ball of a broadside does to it. */
export function stoneHit(kind: keyof typeof STONE_DAMAGE, share: number) {
  return STONE_DAMAGE[kind] * share;
}

/** Whether a point lies inside a site's fort (its walls and bastions, a little round them). */
export function inFort(site: Pick<HarbourSite, "fx" | "fz" | "ox" | "oz" | "half">, x: number, z: number, pad = 2.5) {
  const dx = x - site.fx;
  const dz = z - site.fz;
  const u = dx * -site.oz + dz * site.ox;
  const v = dx * site.ox + dz * site.oz;
  return Math.abs(u) < site.half + pad && Math.abs(v) < site.half + pad;
}

/**
 * The harbours the captain holds ("the port stays mine, but after a while they come to take it back —
 * longer than 2 hours — with a warning that it is under attack and a mark over it"), as kept in the browser: when he took
 * each, and when the crown's squadron comes for it. For ATTACK_MS it is under attack: beat the squadron there and he keeps
 * it (the next attack comes later); let it be and the crown has it back.
 */
export interface HeldPort {
  since: number;
  attackAt: number;
  /** Tribute is paid up to this moment; `since` when missing. */
  paidTo?: number;
}
export type HeldMap = Record<string, HeldPort>;
export type HeldStatus = "held" | "attacked" | "lost";
/** Between attacks: a day. The attack lasts 45 minutes. */
export const HOLD_MS: readonly [number, number] = [24 * 3_600_000, 24 * 3_600_000];
export const ATTACK_MS = 45 * 60_000;
/** Ships the crown sends to take a port back, and the XP for beating them. */
export const RAID_SHIPS: Record<SiteKind, number> = { fort: 3, town: 2 };
export const DEFEND_XP: Record<SiteKind, number> = { fort: 250, town: 150 };
export const HELD_KEY = "woc-harbours-held-v2";

export function nextAttack(from: number, rand: () => number = Math.random) {
  return Math.round(from + HOLD_MS[0] + rand() * (HOLD_MS[1] - HOLD_MS[0]));
}
export function heldStatus(h: HeldPort, now: number): HeldStatus {
  return now < h.attackAt ? "held" : now < h.attackAt + ATTACK_MS ? "attacked" : "lost";
}
export function loadHeld(): HeldMap {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(HELD_KEY) : null;
    const m = raw ? (JSON.parse(raw) as HeldMap) : {};
    return Object.fromEntries(Object.entries(m).filter(([, h]) => h && typeof h.since === "number" && typeof h.attackAt === "number"));
  } catch {
    return {};
  }
}
export function saveHeld(m: HeldMap) {
  try {
    localStorage.setItem(HELD_KEY, JSON.stringify(m));
  } catch {
    // (private window: the port is held this voyage only)
  }
}
/** Tribute (TRIBUTE_PER_GUARD in battle/rules) stops when the crown's squadron comes; the island checks the day's limit. */
const TRIBUTE_KEY = "woc.tribute.v1";

/** Moves what every held port has paid since the last time into the tribute waiting for the island; saves the ports. */
export function accrueTribute(m: HeldMap, now: number): HeldMap {
  const sites = new Map(harbourSites().map((s) => [s.id, s]));
  let add = 0;
  const out: HeldMap = {};
  for (const [id, h] of Object.entries(m)) {
    const from = h.paidTo ?? h.since;
    const to = Math.min(now, h.attackAt);
    const guards = sites.get(id)?.guards ?? 1;
    if (to > from) add += ((to - from) / 86_400_000) * TRIBUTE_PER_GUARD * guards;
    out[id] = { ...h, paidTo: Math.max(from, to) };
  }
  if (add > 0) {
    try {
      localStorage.setItem(TRIBUTE_KEY, String(pendingTribute() + add));
    } catch {
      // (private window: nothing to keep it in)
    }
  }
  saveHeld(out);
  return out;
}
/** Tribute waiting for the island (whole Diamonds are banked; the fraction keeps growing). */
export function pendingTribute(): number {
  try {
    const n = Number(localStorage.getItem(TRIBUTE_KEY) ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}
/** The island banked `n` Diamonds of tribute (or the day's limit took the rest: `all`). */
export function takeTribute(n: number, all = false) {
  try {
    localStorage.setItem(TRIBUTE_KEY, String(all ? pendingTribute() % 1 : Math.max(0, pendingTribute() - n)));
  } catch {
    // (nothing kept)
  }
}

/** Drops (and saves) the ports whose attack went undefended; says which were lost. */
export function settleHeld(now: number): { held: HeldMap; lost: string[] } {
  // what every port paid up to now (a lost port up to the attack) is kept for the island first
  const all = accrueTribute(loadHeld(), now);
  const lost = Object.keys(all).filter((id) => heldStatus(all[id]!, now) === "lost");
  if (!lost.length) return { held: all, lost };
  const held = Object.fromEntries(Object.entries(all).filter(([id]) => !lost.includes(id)));
  saveHeld(held);
  return { held, lost };
}
/** The ports under attack now, by name (for the island's warning). */
export function portsUnderAttack(now: number) {
  const held = loadHeld();
  return harbourSites().filter((s) => held[s.id] && heldStatus(held[s.id]!, now) === "attacked");
}
