/**
 * Free building placement: the captain puts every building where they like on a grid laid over the
 * island — 2 m cells, turned in 90° steps. Coastal buildings (Shipyard, Fishery, ports) must face the sea with open
 * water in front. Pure: the island's ground comes in as an `IslandMap`, so the server can check placements the same way.
 */

/** Cell size in metres (world units). */
export const CELL = 2;
/**
 * The grid over the island (it covers the terrain, at most x −163 … 189, z −130 … 142; cells beyond the land are
 * simply sea): world x/z of its north-west corner and its size in cells.
 */
export const GRID = { x0: -164, z0: -130, cols: 177, rows: 137 } as const;

export type PlaceKind = "captains_house" | "shipyard" | "vault" | "fishery" | "lumber_camp" | "training_grounds" | "marketplace" | "tavern" | "port" | "house" | "well" | "watchtower";
export type Rot = 0 | 1 | 2 | 3;

export interface Placement {
  id: string;
  kind: PlaceKind;
  /** The footprint's north-west cell (after turning). */
  c: number;
  r: number;
  /** Quarter turns; the building's front faces south (+z) at 0, east at 1, north at 2, west at 3. */
  rot: Rot;
}

export interface Footprint {
  /** Cells along x and z before turning. */
  w: number;
  d: number;
  /** Where the model's origin sits from the footprint's centre (metres, before turning). */
  ox: number;
  oz: number;
  /** Coastal: open water in front — a lane across local x (metres), `depth` cells beyond one cell of beach. */
  coast?: { x0: number; x1: number; depth: number };
  /** Decorations are free and go up at once. */
  decor?: boolean;
}

export const FOOTPRINTS: Record<PlaceKind, Footprint> = {
  captains_house: { w: 6, d: 6, ox: 1, oz: -2.3 },
  vault: { w: 6, d: 5, ox: 0, oz: 0 },
  shipyard: { w: 7, d: 4, ox: -0.4, oz: 0, coast: { x0: -2.5, x1: 2.5, depth: 3 } },
  fishery: { w: 7, d: 6, ox: -0.8, oz: -0.4, coast: { x0: 1.7, x1: 3.8, depth: 4 } },
  lumber_camp: { w: 7, d: 5, ox: 0, oz: -0.2 },
  training_grounds: { w: 6, d: 6, ox: 0, oz: -1 },
  marketplace: { w: 4, d: 3, ox: 0, oz: 0 },
  tavern: { w: 4, d: 4, ox: 0.3, oz: -0.7 },
  port: { w: 2, d: 2, ox: 0, oz: 0.5, coast: { x0: -1.6, x1: 1.6, depth: 5 } },
  house: { w: 3, d: 3, ox: -0.3, oz: 0, decor: true },
  well: { w: 1, d: 1, ox: 0, oz: 0, decor: true },
  watchtower: { w: 3, d: 3, ox: 0, oz: 0, decor: true },
};

export const PLACE_LABEL: Record<PlaceKind, string> = {
  captains_house: "Captain's House",
  vault: "Treasure Vault",
  shipyard: "Shipyard",
  fishery: "Fishery",
  lumber_camp: "Lumber Camp",
  training_grounds: "Training Grounds",
  marketplace: "Marketplace",
  tavern: "Tavern",
  port: "port",
  house: "home",
  well: "well",
  watchtower: "watchtower",
};

/**
 * Ground a footprint stands on must be this high above the sea. A coastal building may reach out over the shallows
 * (down to `SHALLOWS`) as long as its back row is on land; the lane in front may cross a sand bar (up to `BAR`) but must
 * end in open water (`WATER`).
 */
const LAND = 0.35;
const SHALLOWS = -0.8;
const BAR = 0.3;
const WATER = -0.08;
/**
 * Most height difference under one footprint (a stone terrace makes up the rest): 2.4 under a small one, and a third of
 * its length under a big one, whose terrace is long enough to carry the taller wall (with 2.4 for
 * every size, the Captain's House was refused on gentle hillsides that look flat — over a third of the island's land).
 */
const maxStep = (f: Footprint) => Math.max(2.4, (Math.max(f.w, f.d) * CELL) / 3);

/** What the grid needs to know about the island: ground height at a cell's centre, and why a cell can't be built on. */
export interface IslandMap {
  height(c: number, r: number): number;
  /** A reason ("Rocks in the way.") or null. */
  blocked(c: number, r: number): string | null;
}

export const yaw = (rot: Rot) => (rot * Math.PI) / 2;
export const dims = (kind: PlaceKind, rot: Rot) => {
  const f = FOOTPRINTS[kind];
  return rot % 2 ? { w: f.d, d: f.w } : { w: f.w, d: f.d };
};
export const cellAt = (x: number, z: number) => ({ c: Math.floor((x - GRID.x0) / CELL), r: Math.floor((z - GRID.z0) / CELL) });
export const inGrid = (c: number, r: number) => c >= 0 && r >= 0 && c < GRID.cols && r < GRID.rows;

/** World centre of a placement's footprint. */
export function centreOf(p: Pick<Placement, "kind" | "c" | "r" | "rot">) {
  const { w, d } = dims(p.kind, p.rot);
  return { x: GRID.x0 + (p.c + w / 2) * CELL, z: GRID.z0 + (p.r + d / 2) * CELL };
}

/** A point in the placement's own frame (metres from the footprint centre, front = +z) in world x/z. */
export function toWorld(p: Pick<Placement, "kind" | "c" | "r" | "rot">, lx: number, lz: number) {
  const t = yaw(p.rot);
  const o = centreOf(p);
  return { x: o.x + lx * Math.cos(t) + lz * Math.sin(t), z: o.z - lx * Math.sin(t) + lz * Math.cos(t) };
}

/** Where the building's model stands (world x/z) and its turn. */
export function modelOrigin(p: Pick<Placement, "kind" | "c" | "r" | "rot">) {
  const f = FOOTPRINTS[p.kind];
  return { ...toWorld(p, f.ox, f.oz), yaw: yaw(p.rot) };
}

export function footprintCells(p: Pick<Placement, "kind" | "c" | "r" | "rot">): [number, number][] {
  const { w, d } = dims(p.kind, p.rot);
  const out: [number, number][] = [];
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) out.push([p.c + i, p.r + j]);
  return out;
}

/** Cells under a line of points in the placement's frame (local x from `x0` to `x1` at depth `lz`). */
function cellsAlong(p: Pick<Placement, "kind" | "c" | "r" | "rot">, x0: number, x1: number, lz: number, skip: Set<string>) {
  const out: [number, number][] = [];
  for (let lx = x0; lx <= x1 + 1e-6; lx += 0.5) {
    const w = toWorld(p, lx, lz);
    const { c, r } = cellAt(w.x, w.z);
    const key = `${c},${r}`;
    if (skip.has(key)) continue;
    skip.add(key);
    out.push([c, r]);
  }
  return out;
}

/**
 * The cells in front of a coastal building: its beach cell row (`beach`), the water lane beyond (`water`) and the lane's
 * open end (`open`, part of `water`).
 */
export function laneCells(p: Pick<Placement, "kind" | "c" | "r" | "rot">): { beach: [number, number][]; water: [number, number][]; open: [number, number][] } {
  const f = FOOTPRINTS[p.kind];
  if (!f.coast) return { beach: [], water: [], open: [] };
  const half = (f.d * CELL) / 2;
  const seen = new Set(footprintCells(p).map(([c, r]) => `${c},${r}`));
  const beach: [number, number][] = [];
  const water: [number, number][] = [];
  let open: [number, number][] = [];
  for (let lz = half + 0.25; lz < half + CELL * (1 + f.coast.depth); lz += 0.5) {
    const row = cellsAlong(p, f.coast.x0, f.coast.x1, lz, seen);
    if (lz < half + CELL) beach.push(...row);
    else {
      water.push(...row);
      if (lz >= half + CELL * f.coast.depth) open = open.concat(row);
    }
  }
  return { beach, water, open };
}

/** A footprint's back row (away from the sea for coastal buildings). */
export function backCells(p: Pick<Placement, "kind" | "c" | "r" | "rot">) {
  const f = FOOTPRINTS[p.kind];
  const hw = (f.w * CELL) / 2;
  return cellsAlong(p, -hw + 0.5, hw - 0.5, -(f.d * CELL) / 2 + CELL / 2, new Set());
}

/** Every cell a placement takes (its footprint and, for coastal buildings, the beach and water in front). */
export function takenCells(p: Pick<Placement, "kind" | "c" | "r" | "rot">) {
  const lane = laneCells(p);
  return [...footprintCells(p), ...lane.beach, ...lane.water];
}

/** The cells the other placements take, and whose they are (`ignore`: a placement being moved). */
export function occupancy(layout: readonly Placement[], ignore?: string) {
  const taken = new Map<string, PlaceKind>();
  for (const o of layout) if (o.id !== ignore) for (const [c, r] of takenCells(o)) taken.set(`${c},${r}`, o.kind);
  return taken;
}

/** Why `p` can't go there (a sentence for the player), or null when it can. `ignore`: a placement being moved. */
export function placementProblem(map: IslandMap, layout: readonly Placement[], p: Placement, ignore?: string): string | null {
  return problemAt(map, occupancy(layout, ignore ?? p.id), p);
}

function problemAt(map: IslandMap, taken: Map<string, PlaceKind>, p: Placement): string | null {
  const f = FOOTPRINTS[p.kind];
  const cells = footprintCells(p);
  const lane = laneCells(p);
  if (![...cells, ...lane.beach, ...lane.water].every(([c, r]) => inGrid(c, r))) return "That's off the island.";
  let lo = Infinity;
  let hi = -Infinity;
  for (const [c, r] of cells) {
    const h = map.height(c, r);
    if (h < (f.coast ? SHALLOWS : LAND)) return f.coast ? "Too far out — it must stand on the shore." : "Too close to the water.";
    const why = map.blocked(c, r);
    if (why) return why;
    lo = Math.min(lo, Math.max(0, h));
    hi = Math.max(hi, h);
  }
  if (hi - lo > maxStep(f)) return "The ground is too steep here.";
  if (f.coast && backCells(p).some(([c, r]) => map.height(c, r) < LAND)) return "Too far out — its back must stand on the shore.";
  for (const [c, r] of lane.beach) {
    const why = map.blocked(c, r);
    if (why) return why;
  }
  for (const [c, r] of lane.water) {
    if (map.height(c, r) > BAR) return "Needs open water in front — turn it to face the sea.";
    const why = map.blocked(c, r);
    if (why) return why;
  }
  if (lane.open.some(([c, r]) => map.height(c, r) > WATER)) return "Needs open water in front — turn it to face the sea.";
  for (const [c, r] of takenCells(p)) {
    const other = taken.get(`${c},${r}`);
    if (other) return `That's where your ${PLACE_LABEL[other]} stands.`;
  }
  return null;
}

/** Anchors a footprint so its centre sits on cell (c, r). */
export function centredOn(kind: PlaceKind, rot: Rot, c: number, r: number) {
  const { w, d } = dims(kind, rot);
  return { c: c - Math.floor(w / 2), r: r - Math.floor(d / 2) };
}

/**
 * The turn a coastal building (fishery, shipyard, port) should take on cell (c, r) so its jetty runs out to sea rather
 * than sideways along the sand. The captain's own turn is kept
 * when it works there; otherwise the first turn that does; otherwise the one whose lane reaches the deepest water.
 * Other buildings keep `rot`.
 */
export function seawardRot(map: IslandMap, layout: readonly Placement[], kind: PlaceKind, c: number, r: number, rot: Rot, id: string): Rot {
  if (!FOOTPRINTS[kind].coast) return rot;
  let best = rot;
  let bestDepth = Infinity;
  for (let i = 0; i < 4; i++) {
    const k = ((rot + i) % 4) as Rot;
    const p: Placement = { id, kind, rot: k, ...centredOn(kind, k, c, r) };
    if (!placementProblem(map, layout, p, id)) return k;
    const lane = laneCells(p);
    const cells = [...lane.beach, ...lane.water];
    if (!cells.length) continue;
    const mean = cells.reduce((a, [cc, rr]) => a + (inGrid(cc, rr) ? map.height(cc, rr) : -10), 0) / cells.length;
    if (mean < bestDepth) {
      bestDepth = mean;
      best = k;
    }
  }
  return best;
}

/**
 * The nearest good spot to (x, z) for a new building (searching outwards ring by ring); coastal buildings try every
 * turn. Null when the island has no room left.
 */
export function suggestSpot(map: IslandMap, layout: readonly Placement[], kind: PlaceKind, near: { x: number; z: number }, rot: Rot = 0, id = "new"): Placement | null {
  const start = cellAt(near.x, near.z);
  const taken = occupancy(layout, id);
  const rots: Rot[] = FOOTPRINTS[kind].coast ? [rot, ((rot + 1) % 4) as Rot, ((rot + 2) % 4) as Rot, ((rot + 3) % 4) as Rot] : [rot];
  const maxRing = Math.max(GRID.cols, GRID.rows);
  for (let ring = 0; ring < maxRing; ring++)
    for (let dc = -ring; dc <= ring; dc++)
      for (let dr = -ring; dr <= ring; dr++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
        for (const t of rots) {
          const a = centredOn(kind, t, start.c + dc, start.r + dr);
          const p: Placement = { id, kind, c: a.c, r: a.r, rot: t };
          if (!problemAt(map, taken, p)) return p;
        }
      }
  return null;
}
