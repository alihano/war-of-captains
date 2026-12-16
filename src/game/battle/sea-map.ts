/**
 * The Corsair Sea: one geography for the parchment
 * Sea Chart and the 3D open sea. The chart is drawn in its own units (W × H, y down); the 3D sea is the same water at
 * `SCALE` metres a chart unit, with Port Haven's 3D island where the chart puts the captain's harbour. Islands, names and
 * places are our own (a made-up sea). Pure geometry: no three.js, no React.
 *
 * Size ("much bigger, longer from one island to the next — so big the ships' movement doesn't show on
 * the map"): 30 m a chart unit, a sea of about 30 × 19 km. A ship at full sail (about 9 m/s) crosses a third of a chart
 * unit a second, a pixel or less on the map; from one island to the next takes ten minutes and more, so the captain can
 * set a course and let the ship sail it (the open sea's autopilot).
 */

/** The chart's size: wide and deep enough for the Spanish Main and Hispaniola. */
export const CHART_W = 1200;
export const CHART_H = 800;
/** Port Haven, the captain's harbour, on the chart. */
export const HOME = { x: 250, y: 330 } as const;
/** Metres of the 3D sea per chart unit (distances). */
export const SCALE = 30;
/** Metres of an island's radius per chart unit of its `r`: islands are big but the sea between them far bigger. */
export const ISLE_SCALE = 15;
/** How big the chart draws an island against its `r` (true to the 3D sea, so a ship by a coast is by it on the map too). */
export const CHART_ISLE = ISLE_SCALE / SCALE;
/** Port Haven's own island on the chart (its 3D island is about 330 × 255 m). */
export const HOME_R = 7;
/** Off the mouth of Port Haven's harbour (the 3D island's pier, lay(5), and its mouth, lay(21.5) + 52). */
export const HARBOUR = { x: 7.5, z: 84 } as const;
/** Where Port Haven's 3D island sits in the world (the middle of its terrain). */
const HOME_WORLD = { x: 12, z: 6 } as const;

export const toWorld = (x: number, y: number) => ({ x: HOME_WORLD.x + (x - HOME.x) * SCALE, z: HOME_WORLD.z + (y - HOME.y) * SCALE });
export const toChart = (x: number, z: number) => ({ x: HOME.x + (x - HOME_WORLD.x) / SCALE, y: HOME.y + (z - HOME_WORLD.z) / SCALE });

/** The open sea: the whole chart and a little beyond; a ship can't sail out of it. */
export const SEA = (() => {
  const c = toWorld(CHART_W / 2, CHART_H / 2);
  // (the whole chart, its corners all but just)
  return { x: c.x, z: c.z, r: 680 * SCALE };
})();


export const rnd = (seed: number) => {
  let s = seed * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
};

// ---- relief: value noise, smooth for hills, ridged for mountains -----------------------------------------------------
const hash2 = (x: number, y: number, s: number) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const smooth = (t: number) => t * t * (3 - 2 * t);
function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash2(xi, yi, s) + (hash2(xi + 1, yi, s) - hash2(xi, yi, s)) * xf;
  const b = hash2(xi, yi + 1, s) + (hash2(xi + 1, yi + 1, s) - hash2(xi, yi + 1, s)) * xf;
  return a + (b - a) * yf;
}
/** Rounded hills, 0 … 1. */
function fbm(x: number, y: number, s: number) {
  let v = 0;
  let a = 0.5;
  let f = 1;
  for (let o = 0; o < 4; o++) {
    v += vnoise(x * f, y * f, s + o * 17) * a;
    a *= 0.5;
    f *= 2.03;
  }
  return v / 0.9375;
}
/** Sharp ridges and crags, 0 … 1. */
function ridged(x: number, y: number, s: number) {
  let v = 0;
  let a = 0.55;
  let f = 1;
  let w = 1;
  for (let o = 0; o < 5; o++) {
    const n = 1 - Math.abs(vnoise(x * f, y * f, s + o * 31) * 2 - 1);
    const r = n * n * w;
    v += r * a;
    w = Math.min(1, r * 1.8);
    a *= 0.5;
    f *= 2.1;
  }
  return Math.min(1, v / 0.9);
}


// ---- great lands: a mainland coast and a big island (after a reference map: "not only islands — big
// lands too") ------------------------------------------------------------------------------------------------------------
//
// A land is a polygon on the chart (land inside); its coast in the world wanders off the polygon by a fractal noise, so it
// is ragged at every scale, the same on the chart and in 3D. Its ground rises from a beach through coastal hills to
// mountain ranges inland. The signed distance to the polygon (inland +, at sea −) is precomputed on a coarse grid, so
// `seaHeight` stays cheap.

export interface LandTown {
  name: string;
  /** On the coast (chart units), and what is there. */
  x: number;
  y: number;
  kind: "town" | "fort";
}
export interface Land {
  name: string;
  /** Its outline on the chart, land inside (the mainland's runs off the chart's edges). */
  pts: [number, number][];
  seed: number;
  /** The height of its highest ranges (m). */
  peak: number;
  towns: LandTown[];
  /** Where the chart writes its name (big italic). */
  label: { x: number; y: number; rot: number; size: number };
}

/**
 * The real Caribbean: longitude and latitude to the chart,
 * equirectangular at the sea's middle latitude — 90.5° W is the chart's left edge, 27.9° N its top. The geography is the
 * real one, scaled down to a game's sea (the chart is about 36 × 24 km); Port Haven sits in the open sea south of
 * Cuba's western end.
 */
export const geo = (lon: number, lat: number): [number, number] => [(lon + 90.5) * 40, (27.9 - lat) * 42];
const G = (pts: [number, number][]) => pts.map(([lon, lat]) => geo(lon, lat));

export const LANDS: Land[] = [
  {
    // the mainland: Yucatán and Central America down the west, the Spanish Main along the south (the polygon runs on
    // past the chart's edges, so the land does too)
    name: "The Spanish Main",
    pts: [
      [-300, 1100], [-300, 345],
      ...G([
        [-90.5, 19.8], [-90.3, 21.0], [-89.65, 21.3], [-88.6, 21.5], [-87.6, 21.55], [-87.05, 21.6], [-86.8, 21.15],
        [-87.1, 20.6], [-87.45, 20.2], [-87.6, 19.6], [-87.75, 18.9], [-88.2, 18.5], [-88.3, 17.9], [-88.2, 17.5],
        [-88.4, 16.9], [-88.8, 16.1], [-88.5, 15.8], [-87.95, 15.85], [-87.4, 15.8], [-86.8, 15.78], [-85.95, 15.95],
        [-85.3, 15.9], [-84.5, 15.75], [-83.6, 15.25], [-83.15, 15.0], [-83.35, 14.6], [-83.4, 14.0], [-83.55, 13.3],
        [-83.6, 12.6], [-83.75, 12.0], [-83.7, 11.4], [-83.7, 10.9], [-83.4, 10.5], [-83.03, 10.0], [-82.6, 9.6],
        [-82.25, 9.35], [-81.5, 9.0], [-80.8, 8.95], [-80.2, 9.2], [-79.9, 9.35], [-79.65, 9.55], [-79.0, 9.55],
        [-78.6, 9.45], [-77.9, 8.9], [-77.3, 8.4], [-76.8, 8.1], [-76.75, 8.9], [-76.2, 9.4], [-75.75, 9.45],
        [-75.55, 10.0], [-75.5, 10.4], [-75.25, 10.8], [-74.8, 11.0], [-74.2, 11.25], [-73.6, 11.3], [-72.9, 11.55],
        [-72.3, 11.85], [-71.95, 12.2], [-71.67, 12.45], [-71.3, 12.3], [-71.15, 11.85], [-71.4, 11.6], [-71.6, 11.0],
        [-71.3, 10.95], [-70.85, 11.25], [-70.5, 11.6], [-70.25, 11.9], [-70.0, 12.2], [-69.85, 11.95], [-69.85, 11.6],
        [-69.67, 11.45], [-69.0, 11.5], [-68.4, 11.2], [-68.2, 10.9], [-68.0, 10.5], [-67.5, 10.5], [-66.93, 10.6],
        [-66.1, 10.6], [-65.5, 10.2], [-64.7, 10.1], [-64.17, 10.45], [-63.8, 10.65], [-63.2, 10.72], [-62.5, 10.72],
        [-61.9, 10.72], [-62.2, 10.55], [-62.6, 10.3], [-62.0, 10.0], [-61.4, 9.85], [-60.8, 9.5],
      ]),
      [1400, 800], [1400, 1100],
    ],
    seed: 1301,
    peak: 520,
    towns: [
      ...[
        { name: "Campeche", lon: -90.48, lat: 19.85, kind: "town" as const },
        { name: "Belize", lon: -88.2, lat: 17.5, kind: "town" as const },
        { name: "Trujillo", lon: -85.95, lat: 15.95, kind: "fort" as const },
        { name: "Portobelo", lon: -79.65, lat: 9.55, kind: "fort" as const },
        { name: "Cartagena", lon: -75.5, lat: 10.4, kind: "fort" as const },
        { name: "Santa Marta", lon: -74.2, lat: 11.25, kind: "town" as const },
        { name: "Maracaibo", lon: -71.6, lat: 11.0, kind: "town" as const },
        { name: "Puerto Cabello", lon: -68.0, lat: 10.5, kind: "fort" as const },
        { name: "La Guaira", lon: -66.93, lat: 10.6, kind: "town" as const },
        { name: "Cumaná", lon: -64.17, lat: 10.45, kind: "town" as const },
      ].map(({ name, lon, lat, kind }) => {
        const [x, y] = geo(lon, lat);
        return { name, x, y, kind };
      }),
    ],
    label: { x: 760, y: 780, rot: -3, size: 34 },
  },
  {
    name: "Florida",
    pts: [
      [316, -200],
      ...G([[-82.6, 27.95], [-82.75, 27.4], [-82.4, 27.0], [-82.1, 26.6], [-81.8, 26.15], [-81.7, 25.85], [-81.3, 25.55], [-81.1, 25.15], [-80.85, 25.2], [-80.5, 25.3], [-80.35, 25.55], [-80.15, 25.77], [-80.05, 26.4], [-80.05, 26.7], [-80.2, 27.2], [-80.35, 27.7], [-80.45, 27.95]]),
      [404, -200],
    ],
    seed: 1321,
    peak: 30,
    // four real towns
    towns: [
      ...[
        { name: "Miami", lon: -80.19, lat: 25.77, kind: "town" as const },
        { name: "West Palm Beach", lon: -80.05, lat: 26.71, kind: "town" as const },
        { name: "Naples", lon: -81.8, lat: 26.14, kind: "town" as const },
        { name: "Fort Myers", lon: -81.95, lat: 26.62, kind: "fort" as const },
      ].map(({ name, lon, lat, kind }) => {
        const [x, y] = geo(lon, lat);
        return { name, x, y, kind };
      }),
    ],
    label: { x: 360, y: 40, rot: -70, size: 22 },
  },
  {
    name: "Cuba",
    pts: G([
      [-84.95, 21.86], [-84.5, 22.35], [-84.0, 22.7], [-83.2, 22.95], [-82.35, 23.15], [-81.6, 23.1], [-81.15, 23.2],
      [-80.4, 23.0], [-79.6, 22.6], [-78.6, 22.4], [-77.8, 21.95], [-77.25, 21.6], [-76.6, 21.3], [-76.1, 21.1],
      [-75.6, 20.75], [-74.9, 20.65], [-74.5, 20.35], [-74.13, 20.22], [-74.4, 20.05], [-75.2, 19.92], [-75.85, 19.98],
      [-76.8, 19.88], [-77.73, 19.83], [-77.35, 20.2], [-77.12, 20.35], [-77.5, 20.7], [-78.0, 20.72], [-78.5, 21.25],
      [-78.86, 21.6], [-79.5, 21.7], [-79.98, 21.75], [-80.45, 22.05], [-81.15, 22.1], [-81.6, 22.2], [-82.0, 22.35],
      [-82.3, 22.65], [-82.8, 22.55], [-83.4, 22.2], [-83.9, 22.0], [-84.45, 21.8],
    ]),
    seed: 1341,
    peak: 380,
    towns: [
      ...[
        { name: "Havana", lon: -82.35, lat: 23.13, kind: "fort" as const },
        { name: "Santiago de Cuba", lon: -75.85, lat: 19.99, kind: "fort" as const },
        { name: "Trinidad", lon: -79.98, lat: 21.76, kind: "town" as const },
        { name: "Baracoa", lon: -74.5, lat: 20.36, kind: "town" as const },
      ].map(({ name, lon, lat, kind }) => {
        const [x, y] = geo(lon, lat);
        return { name, x, y, kind };
      }),
    ],
    label: { x: 470, y: 262, rot: 14, size: 30 },
  },
  {
    name: "Hispaniola",
    pts: G([
      [-74.45, 18.35], [-74.1, 18.65], [-73.4, 18.55], [-72.8, 18.6], [-72.35, 18.55], [-72.75, 19.1], [-72.7, 19.45],
      [-73.4, 19.82], [-72.85, 19.95], [-72.2, 19.76], [-71.65, 19.88], [-70.7, 19.82], [-69.9, 19.65], [-69.5, 19.3],
      [-69.1, 19.3], [-68.75, 18.95], [-68.32, 18.6], [-68.7, 18.25], [-68.97, 18.42], [-69.9, 18.47], [-70.3, 18.25],
      [-70.73, 18.4], [-71.1, 18.2], [-71.42, 17.62], [-71.75, 18.0], [-72.53, 18.22], [-73.2, 18.15], [-73.75, 18.2],
    ]),
    seed: 1361,
    peak: 610,
    towns: [
      ...[
        { name: "Santo Domingo", lon: -69.9, lat: 18.47, kind: "fort" as const },
        { name: "Port-au-Prince", lon: -72.35, lat: 18.55, kind: "town" as const },
        { name: "Cap-Français", lon: -72.2, lat: 19.77, kind: "town" as const },
        { name: "Jacmel", lon: -72.53, lat: 18.23, kind: "town" as const },
      ].map(({ name, lon, lat, kind }) => {
        const [x, y] = geo(lon, lat);
        return { name, x, y, kind };
      }),
    ],
    label: { x: 776, y: 366, rot: -2, size: 22 },
  },
  {
    name: "Jamaica",
    pts: G([
      [-78.37, 18.27], [-77.92, 18.48], [-77.4, 18.47], [-77.1, 18.42], [-76.8, 18.3], [-76.45, 18.18], [-76.2, 17.95],
      [-76.55, 17.88], [-76.8, 17.95], [-77.18, 17.73], [-77.6, 17.85], [-77.85, 18.03], [-78.13, 18.2],
    ]),
    seed: 1381,
    peak: 420,
    towns: [
      ...[
        { name: "Port Royal", lon: -76.84, lat: 17.94, kind: "fort" as const },
        { name: "Montego Bay", lon: -77.92, lat: 18.47, kind: "town" as const },
      ].map(({ name, lon, lat, kind }) => {
        const [x, y] = geo(lon, lat);
        return { name, x, y, kind };
      }),
    ],
    label: { x: 528, y: 402, rot: -6, size: 13 },
  },
  {
    name: "Puerto Rico",
    pts: G([[-67.25, 18.5], [-66.6, 18.48], [-66.1, 18.47], [-65.6, 18.38], [-65.6, 18.1], [-66.2, 17.95], [-66.6, 17.98], [-67.2, 17.95], [-67.18, 18.2]]),
    seed: 1391,
    peak: 330,
    towns: [
      ...[{ name: "San Juan", lon: -66.1, lat: 18.47, kind: "fort" as const }].map(({ name, lon, lat, kind }) => {
        const [x, y] = geo(lon, lat);
        return { name, x, y, kind };
      }),
    ],
    label: { x: 960, y: 412, rot: 0, size: 15 },
  },
];

/** The coast's wander off the polygon (m): broad bays and headlands, then coves and points. */
export function coastNoise(x: number, z: number, seed: number) {
  return (fbm(x / 1100, z / 1100, seed) - 0.5) * 170 + (fbm(x / 240, z / 240, seed + 5) - 0.5) * 60 + (fbm(x / 55, z / 55, seed + 9) - 0.5) * 16;
}

interface LandField {
  land: Land;
  /** The polygon in the world. */
  poly: { x: number; z: number }[];
  /** The signed-distance grid (inland +), its origin, cell and size. */
  grid: Float32Array;
  x0: number;
  z0: number;
  cell: number;
  nx: number;
  nz: number;
}

function polyDistance(poly: { x: number; z: number }[], x: number, z: number) {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d < best) best = d;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside ? best : -best;
}

/** The lands' distance fields, over the chart and a margin (beyond it, a point is deep inland or far out to sea). */
export const LAND_FIELDS: LandField[] = LANDS.map((land) => {
  const poly = land.pts.map(([cx, cy]) => toWorld(cx, cy));
  // the grid covers the land's polygon clipped to the chart (plus a margin)
  const a = toWorld(-60, -60);
  const b = toWorld(CHART_W + 60, CHART_H + 60);
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    minZ = Math.min(minZ, p.z);
    maxX = Math.max(maxX, p.x);
    maxZ = Math.max(maxZ, p.z);
  }
  const margin = 1600;
  const x0 = Math.max(a.x, minX - margin);
  const z0 = Math.max(a.z, minZ - margin);
  const x1 = Math.min(b.x, maxX + margin);
  const z1 = Math.min(b.z, maxZ + margin);
  const cell = 90;
  const nx = Math.ceil((x1 - x0) / cell) + 1;
  const nz = Math.ceil((z1 - z0) / cell) + 1;
  const grid = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) grid[j * nx + i] = polyDistance(poly, x0 + i * cell, z0 + j * cell);
  return { land, poly, grid, x0, z0, cell, nx, nz };
});

/** How far inland a point is (m; at sea, negative), the coast's wander included. */
export function landDistance(f: LandField, x: number, z: number) {
  const gx = (x - f.x0) / f.cell;
  const gz = (z - f.z0) / f.cell;
  let d: number;
  if (gx < 0 || gz < 0 || gx > f.nx - 1 || gz > f.nz - 1) d = polyDistance(f.poly, x, z) > 0 ? 9000 : -9000;
  else {
    const i = Math.min(f.nx - 2, Math.floor(gx));
    const j = Math.min(f.nz - 2, Math.floor(gz));
    const u = gx - i;
    const v = gz - j;
    const g = f.grid;
    const n = f.nx;
    d = (g[j * n + i]! * (1 - u) + g[j * n + i + 1]! * u) * (1 - v) + (g[(j + 1) * n + i]! * (1 - u) + g[(j + 1) * n + i + 1]! * u) * v;
  }
  return d + coastNoise(x, z, f.land.seed);
}

/**
 * Ground height of a great land at (x, z): the shelf falling off into deep water, a beach, coastal hills rolling up
 * from it, and further in the mountain ranges, ridged and craggy.
 */
export function landHeight(f: LandField, x: number, z: number) {
  const d = landDistance(f, x, z);
  if (d < 0) return Math.max(-10, -0.4 + d * 0.06);
  if (d < 26) return (d / 26) * 0.9;
  const s = f.land.seed;
  const hills = fbm(x / 650, z / 650, s + 11);
  const coastal = 0.9 + smooth(Math.min(1, (d - 26) / 300)) * (5 + 55 * hills * hills);
  const r = ridged(x / 1300, z / 1300, s + 21);
  const inland = smooth(Math.min(1, Math.max(0, (d - 160) / 1100)));
  return coastal + f.land.peak * inland * (0.25 + 0.75 * r) * (0.75 + 0.25 * fbm(x / 300, z / 300, s + 31));
}

/** The great lands' ground at (x, z) (deep water: −10). */
export function greatLandHeight(x: number, z: number) {
  let h = -10;
  for (const f of LAND_FIELDS) {
    if (x < f.x0 - 3000 || z < f.z0 - 3000 || x > f.x0 + f.nx * f.cell + 3000 || z > f.z0 + f.nz * f.cell + 3000) {
      // well outside its grid: deep inland (the mainland runs on past the chart) or far at sea
      if (polyDistance(f.poly, x, z) > 0) h = Math.max(h, 40);
      continue;
    }
    h = Math.max(h, landHeight(f, x, z));
  }
  return h;
}

/**
 * The coast on the chart: the polygon resampled every few units and moved out or in by the coast's wander, so the
 * chart draws the same coast as the 3D sea. Chart units.
 */
export function landCoast(f: LandField, step = 2): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const pts = f.land.pts;
  const inChart = (x: number, y: number) => x > -40 && y > -40 && x < CHART_W + 40 && y < CHART_H + 40;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[(i + 1) % pts.length]!;
    const len = Math.hypot(bx - ax, by - ay);
    // an edge out beyond the chart (the mainland's far side) is drawn as it is
    if (!inChart(ax, ay) && !inChart(bx, by)) {
      out.push({ x: ax, y: ay });
      continue;
    }
    // the edge's outward normal: the side where the polygon's distance is negative
    let nx = -(by - ay) / len;
    let ny = (bx - ax) / len;
    const mid = toWorld((ax + bx) / 2 + nx, (ay + by) / 2 + ny);
    if (polyDistance(f.poly, mid.x, mid.z) > 0) {
      nx = -nx;
      ny = -ny;
    }
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const cx = ax + (bx - ax) * t;
      const cy = ay + (by - ay) * t;
      // the coast lies where the distance with its wander is nought: search a few units in and out along the normal
      const at = (m: number) => {
        const p = toWorld(cx + nx * m, cy + ny * m);
        return landDistance(f, p.x, p.z);
      };
      let lo = -9;
      let hi = 9;
      if (at(lo) > 0 && at(hi) < 0) {
        for (let it = 0; it < 12; it++) {
          const m = (lo + hi) / 2;
          if (at(m) > 0) lo = m;
          else hi = m;
        }
        const m = (lo + hi) / 2;
        out.push({ x: cx + nx * m, y: cy + ny * m });
      } else out.push({ x: cx, y: cy });
    }
  }
  return out;
}

export interface Isle {
  x: number;
  y: number;
  /** Radius on the chart. */
  r: number;
  seed: number;
  name?: string;
  /** How much longer than wide (the chart's default 1.35). */
  stretch?: number;
  /** Which way its length lies (radians from east towards south on the chart; random if not given). */
  rot?: number;
  /** Its relief, if not left to chance (the Bahamas are low and flat, the Lesser Antilles volcanic). */
  kind?: "mountain" | "hills" | "flat";
  /** A town on it, a navy fort, or a lighthouse (drawn in 3D; ports are where the merchantmen run to). */
  port?: "town" | "fort" | "lighthouse";
}

/** The waters' regions: each a haunt where a navy ship patrols, with its island (if any). */
export type RegionId = "navy_patrol" | "coast_guard" | "privateer_hunter" | "storm_blockade" | "the_admiral";
/** each in open water, its loop clear of every coast. */
export const HAUNT: Record<RegionId, { x: number; y: number; isle: number; seed: number; patrol: [number, number] }> = {
  // the Swan Islands, south of Port Haven
  navy_patrol: { x: 264, y: 441, isle: 12, seed: 11, patrol: [44, 22] },
  // Grand Cayman
  coast_guard: { x: 370, y: 361, isle: 26, seed: 23, patrol: [40, 18] },
  // the open Caribbean
  privateer_hunter: { x: 640, y: 560, isle: 0, seed: 0, patrol: [40, 34] },
  // the Atlantic, north-east of the Bahamas
  storm_blockade: { x: 800, y: 120, isle: 20, seed: 37, patrol: [74, 30] },
  // off the Lesser Antilles
  the_admiral: { x: 1030, y: 540, isle: 16, seed: 51, patrol: [48, 30] },
};

/**
 * An island where it really lies: its middle (lon, lat), half its length and half its width on the chart, which way its
 * length lies (degrees from east towards south) and its relief.
 */
const real = (o: { name: string; lon: number; lat: number; len: number; wid: number; ang?: number; seed: number; kind?: Isle["kind"]; port?: Isle["port"] }): Isle => {
  const [x, y] = geo(o.lon, o.lat);
  return { x, y, r: o.wid * 2, stretch: Math.max(1, o.len / o.wid), rot: ((o.ang ?? 0) * Math.PI) / 180, seed: o.seed, name: o.name, kind: o.kind, port: o.port };
};

/** The islands, where they really are. The great islands (Cuba, Hispaniola, Jamaica, Puerto Rico) are lands. */
export const ISLES: Isle[] = [
  // the Bahamas: long, low, flat
  real({ name: "Grand Bahama", lon: -78.3, lat: 26.62, len: 18, wid: 3.5, ang: -8, seed: 3, kind: "flat" }),
  real({ name: "Great Abaco", lon: -77.25, lat: 26.3, len: 15, wid: 3.2, ang: 70, seed: 5, kind: "flat" }),
  real({ name: "Andros", lon: -77.95, lat: 24.4, len: 24, wid: 10, ang: 80, seed: 7, kind: "flat" }),
  real({ name: "Nassau", lon: -77.35, lat: 25.05, len: 5, wid: 2.4, ang: 0, seed: 9, kind: "flat", port: "town" }),
  real({ name: "Eleuthera", lon: -76.25, lat: 25.15, len: 16, wid: 2.2, ang: 55, seed: 13, kind: "flat" }),
  real({ name: "Cat Island", lon: -75.5, lat: 24.4, len: 9, wid: 2.3, ang: 70, seed: 17, kind: "flat" }),
  real({ name: "Long Island", lon: -75.1, lat: 23.2, len: 13, wid: 2, ang: 60, seed: 19, kind: "flat" }),
  real({ name: "Rum Cay", lon: -74.85, lat: 23.67, len: 2.6, wid: 1.8, seed: 29, kind: "flat" }),
  real({ name: "Crooked Island", lon: -74.1, lat: 22.6, len: 8, wid: 4.5, ang: 40, seed: 31, kind: "flat" }),
  real({ name: "Mayaguana", lon: -73.0, lat: 22.38, len: 6, wid: 2.4, ang: -10, seed: 41, kind: "flat" }),
  real({ name: "Great Inagua", lon: -73.4, lat: 21.05, len: 9, wid: 5, ang: -10, seed: 43, kind: "flat", port: "lighthouse" }),
  real({ name: "Bimini", lon: -79.25, lat: 25.7, len: 2.5, wid: 1.5, ang: 90, seed: 47, kind: "flat" }),
  real({ name: "Ragged Island", lon: -75.7, lat: 22.2, len: 2.5, wid: 1.5, ang: 60, seed: 53, kind: "flat" }),
  real({ name: "Providenciales", lon: -72.25, lat: 21.8, len: 4.5, wid: 2.2, ang: 0, seed: 61, kind: "flat" }),
  real({ name: "Grand Turk", lon: -71.14, lat: 21.47, len: 2.2, wid: 1.4, ang: 90, seed: 67, kind: "flat" }),
  // round Cuba and the western Caribbean
  real({ name: "Isla de la Juventud", lon: -82.85, lat: 21.7, len: 13, wid: 11, ang: 0, seed: 71, kind: "hills" }),
  real({ name: "Cayman Brac", lon: -79.85, lat: 19.7, len: 3.4, wid: 1.2, ang: 0, seed: 73, kind: "flat" }),
  real({ name: "Cozumel", lon: -86.62, lat: 20.42, len: 7, wid: 3, ang: 60, seed: 79, kind: "flat" }),
  real({ name: "Roatán", lon: -86.5, lat: 16.35, len: 9, wid: 1.8, ang: -15, seed: 83, kind: "hills" }),
  real({ name: "Providencia", lon: -81.37, lat: 13.35, len: 2.2, wid: 1.8, seed: 89, kind: "hills" }),
  real({ name: "San Andrés", lon: -81.7, lat: 12.55, len: 2.6, wid: 1.3, ang: 90, seed: 97, kind: "flat" }),
  real({ name: "Corn Islands", lon: -83.0, lat: 12.17, len: 1.6, wid: 1.2, seed: 101, kind: "flat" }),
  // round Hispaniola and the Jamaica Channel
  real({ name: "Tortuga", lon: -72.8, lat: 20.25, len: 6, wid: 1.8, ang: -3, seed: 103, kind: "hills", port: "town" }),
  real({ name: "Gonâve", lon: -73.12, lat: 18.98, len: 8, wid: 2.6, ang: -18, seed: 107, kind: "hills", port: "town" }),
  real({ name: "Navassa", lon: -75.02, lat: 18.4, len: 1.6, wid: 1.2, seed: 109, kind: "flat" }),
  real({ name: "Isla Beata", lon: -71.55, lat: 17.32, len: 2.4, wid: 1.6, ang: 30, seed: 113, kind: "flat" }),
  real({ name: "Saona", lon: -68.75, lat: 17.95, len: 5, wid: 1.6, ang: -5, seed: 127, kind: "flat" }),
  real({ name: "Mona", lon: -67.9, lat: 18.08, len: 2.4, wid: 1.9, seed: 131, kind: "flat" }),
  // the Virgin Islands and the Lesser Antilles, down the east: steep and green
  real({ name: "Vieques", lon: -65.35, lat: 17.95, len: 5.5, wid: 1.6, ang: -5, seed: 137, kind: "hills" }),
  real({ name: "St. Thomas", lon: -64.9, lat: 18.34, len: 3, wid: 1.2, seed: 139, kind: "mountain" }),
  real({ name: "Tortola", lon: -64.62, lat: 18.43, len: 3, wid: 1.3, seed: 149, kind: "mountain" }),
  real({ name: "St. Croix", lon: -64.75, lat: 17.73, len: 5.5, wid: 1.7, ang: -5, seed: 151, kind: "hills" }),
  real({ name: "Anguilla", lon: -63.05, lat: 18.22, len: 3.6, wid: 1.2, ang: -30, seed: 157, kind: "flat" }),
  real({ name: "Saba", lon: -63.23, lat: 17.63, len: 1.2, wid: 1.1, seed: 163, kind: "mountain" }),
  real({ name: "St. Kitts", lon: -62.75, lat: 17.3, len: 4, wid: 1.8, ang: 40, seed: 167, kind: "mountain" }),
  real({ name: "Nevis", lon: -62.59, lat: 17.15, len: 1.8, wid: 1.6, seed: 173, kind: "mountain" }),
  real({ name: "Antigua", lon: -61.8, lat: 17.07, len: 3.6, wid: 3, seed: 179, kind: "hills" }),
  real({ name: "Barbuda", lon: -61.8, lat: 17.63, len: 3, wid: 2.4, seed: 181, kind: "flat" }),
  real({ name: "Montserrat", lon: -62.19, lat: 16.74, len: 2.4, wid: 1.6, ang: 70, seed: 191, kind: "mountain" }),
  real({ name: "Guadeloupe", lon: -61.55, lat: 16.2, len: 8, wid: 5.5, ang: 10, seed: 193, kind: "mountain", port: "town" }),
  real({ name: "Dominica", lon: -61.35, lat: 15.42, len: 8, wid: 3.4, ang: 80, seed: 197, kind: "mountain" }),
  real({ name: "Martinique", lon: -61.0, lat: 14.65, len: 8, wid: 3.6, ang: 70, seed: 199, kind: "mountain", port: "fort" }),
  real({ name: "St. Lucia", lon: -60.97, lat: 13.9, len: 6, wid: 2.8, ang: 80, seed: 211, kind: "mountain" }),
  real({ name: "St. Vincent", lon: -61.2, lat: 13.25, len: 4.8, wid: 2.6, ang: 75, seed: 223, kind: "mountain" }),
  real({ name: "Grenada", lon: -61.68, lat: 12.12, len: 4.8, wid: 2.6, ang: 60, seed: 227, kind: "mountain" }),
  real({ name: "Tobago", lon: -60.7, lat: 11.25, len: 5, wid: 1.8, ang: -30, seed: 229, kind: "hills" }),
  real({ name: "Trinidad", lon: -61.25, lat: 10.45, len: 13, wid: 11, ang: 0, seed: 233, kind: "hills" }),
  // off the Spanish Main
  real({ name: "Margarita", lon: -63.95, lat: 11.0, len: 8, wid: 3, ang: 0, seed: 239, kind: "hills" }),
  real({ name: "Bonaire", lon: -68.27, lat: 12.15, len: 5, wid: 1.6, ang: 70, seed: 241, kind: "flat" }),
  real({ name: "Curaçao", lon: -68.95, lat: 12.18, len: 7, wid: 1.7, ang: -40, seed: 251, kind: "hills", port: "town" }),
  real({ name: "Aruba", lon: -69.97, lat: 12.55, len: 5, wid: 1.5, ang: -40, seed: 257, kind: "flat" }),
];

const HAUNT_ISLE_NAMES: Partial<Record<RegionId, string>> = { navy_patrol: "Swan Islands", coast_guard: "Grand Cayman", storm_blockade: "Fort Tempest", the_admiral: "Isla de Aves" };

/**
 * Archipelagos of small cays strung along a bank, where they really are, each with its real name
 * written along it on the chart. Every cay is a real island of the 3D sea too; none falls on another island or a coast,
 * near Port Haven or across a navy patrol's loop.
 */
export const CHAINS: { name: string; path: [number, number][]; seed: number; label: { x: number; y: number; rot: number } }[] = [
  { name: "Exuma Cays", path: [geo(-76.65, 24.75), geo(-76.3, 24.2), geo(-75.95, 23.75), geo(-75.75, 23.5)], seed: 401, label: { x: geo(-76.0, 24.3)[0], y: geo(-76.0, 24.3)[1], rot: 62 } },
  { name: "Florida Keys", path: [geo(-81.8, 24.56), geo(-81.2, 24.66), geo(-80.7, 24.85), geo(-80.35, 25.2)], seed: 431, label: { x: geo(-81.1, 24.4)[0], y: geo(-81.1, 24.4)[1], rot: -12 } },
  { name: "Jardines de la Reina", path: [geo(-79.6, 20.85), geo(-79.0, 20.75), geo(-78.4, 20.65)], seed: 461, label: { x: geo(-79.0, 20.5)[0], y: geo(-79.0, 20.5)[1], rot: 4 } },
  { name: "Berry Islands", path: [geo(-77.85, 25.85), geo(-77.75, 25.45)], seed: 491, label: { x: geo(-77.4, 25.7)[0], y: geo(-77.4, 25.7)[1], rot: 0 } },
  { name: "Caicos Islands", path: [geo(-72.0, 21.95), geo(-71.6, 21.85), geo(-71.5, 21.6)], seed: 521, label: { x: geo(-71.7, 22.2)[0], y: geo(-71.7, 22.2)[1], rot: 0 } },
  { name: "Grenadines", path: [geo(-61.25, 12.95), geo(-61.45, 12.6), geo(-61.6, 12.35)], seed: 551, label: { x: geo(-61.0, 12.6)[0], y: geo(-61.0, 12.6)[1], rot: 60 } },
  { name: "Cay Sal Bank", path: [geo(-80.4, 23.9), geo(-80.0, 23.6), geo(-79.6, 23.5)], seed: 581, label: { x: geo(-80.0, 23.35)[0], y: geo(-80.0, 23.35)[1], rot: 0 } },
  { name: "Morant Cays", path: [geo(-76.1, 17.45), geo(-75.85, 17.38)], seed: 611, label: { x: geo(-75.95, 17.2)[0], y: geo(-75.95, 17.2)[1], rot: 0 } },
  { name: "Pedro Cays", path: [geo(-77.95, 17.05), geo(-77.6, 16.95)], seed: 641, label: { x: geo(-77.8, 16.75)[0], y: geo(-77.8, 16.75)[1], rot: 0 } },
];

/** A cay of a chain: on the chart, off everything else. */
function chainCays(): Isle[] {
  const out: Isle[] = [];
  const fixed = [...ISLES, ...(Object.values(HAUNT).filter((h) => h.isle > 0).map((h) => ({ x: h.x, y: h.y, r: h.isle, stretch: 1.35 })) as Isle[])];
  for (const ch of CHAINS) {
    const R = rnd(ch.seed);
    for (let k = 0; k < ch.path.length - 1; k++) {
      const [x0, y0] = ch.path[k]!;
      const [x1, y1] = ch.path[k + 1]!;
      const len = Math.hypot(x1 - x0, y1 - y0);
      for (let d = 0; d < len; d += 11 + R() * 9) {
        const t = d / len;
        const x = x0 + (x1 - x0) * t + (R() - 0.5) * 12;
        const y = y0 + (y1 - y0) * t + (R() - 0.5) * 12;
        const r = 3 + R() * 5;
        const reach = r * CHART_ISLE * 1.6;
        if (x < 18 || y < 18 || x > CHART_W - 18 || y > CHART_H - 18) continue;
        if (Math.hypot(x - HOME.x, y - HOME.y) < 70) continue;
        // (the patrol's loop as world.ts sails it, and a margin for the ship and the cay's own shallows)
        if (Object.values(HAUNT).some((h) => Math.hypot((x - h.x) / ((h.patrol[0] + h.isle * 1.6) * 1.2 + 18), (y - h.y) / ((h.patrol[1] + h.isle * 1.25) * 1.2 + 18)) < 1)) continue;
        if ([...fixed, ...out].some((o) => Math.hypot(x - o.x, y - o.y) < o.r * CHART_ISLE * (o.stretch ?? 1.35) + reach + 7)) continue;
        const w = toWorld(x, y);
        if (LAND_FIELDS.some((f) => landDistance(f, w.x, w.z) > -(reach * SCALE + 260))) continue;
        out.push({ x, y, r, seed: ch.seed * 10 + out.length, stretch: 1.1 + R() * 0.9 });
      }
    }
  }
  return out;
}

/** Every island of the sea except Port Haven's own: the named ones, the haunts' islands (the forts of the navy) and the cays. */
export const ALL_ISLES: Isle[] = [
  ...ISLES,
  ...(Object.entries(HAUNT) as [RegionId, (typeof HAUNT)[RegionId]][])
    .filter(([, h]) => h.isle > 0)
    .map(([id, h]) => ({ x: h.x, y: h.y, r: h.isle, seed: h.seed, name: HAUNT_ISLE_NAMES[id], port: id === "storm_blockade" || id === "the_admiral" ? ("fort" as const) : undefined })),
  ...chainCays(),
];


export interface IsleShape {
  /** Centre in the world, radius (m), stretch and turn. */
  x: number;
  z: number;
  R: number;
  stretch: number;
  rot: number;
  harm: { a: number; p: number; k: number }[];
  /** Height of the highest hill (m). */
  peak: number;
  seed: number;
  /**
   * Its relief: a mountain isle with steep rocky
   * peaks and ridges, a hilly one with rounded green hills, or a low flat cay.
   */
  kind: "mountain" | "hills" | "flat";
  /** Where its highest ground stands, off the middle (world offset), and how far the hills rise into the sky. */
  peakAt: { x: number; z: number };
}

/** A coast is rough at every scale: a couple of broad bays and capes, then smaller and smaller wiggles (as the chart draws it). */
export function isleShape(i: Isle): IsleShape {
  const R = rnd(i.seed);
  const harm = [2, 3, 4, 5, 7, 9, 12, 16].map((k) => ({ a: (0.1 + R() * 0.16) / Math.pow(k / 2, 1.05), p: R() * Math.PI * 2, k }));
  const rot0 = R() * Math.PI;
  const rot = i.rot ?? rot0;
  const w = toWorld(i.x, i.y);
  const Rw = i.r * ISLE_SCALE;
  // a quarter of them low and flat (never the big ones), the rest hills or mountains — the bigger, the likelier a mountain
  const roll = R();
  const kind: IsleShape["kind"] = i.kind ?? (Rw < 260 && roll < 0.35 ? "flat" : roll < (Rw > 350 ? 0.35 : 0.6) ? "hills" : "mountain");
  const peak0 = kind === "flat" ? 3 + R() * 3 : kind === "hills" ? Math.min(110, 22 + Rw * 0.13) : Math.min(240, 50 + Rw * 0.3);
  // a little cay stays low: a rocky knoll or a few dunes, never a mountain on a speck of land
  const peak = Rw < 130 ? Math.min(peak0, 4 + Rw * 0.28) : peak0;
  const off = Rw * 0.25;
  const pa = R() * Math.PI * 2;
  return { x: w.x, z: w.z, R: Rw, stretch: i.stretch ?? 1.35, rot, harm, peak, seed: i.seed, kind, peakAt: { x: Math.cos(pa) * off, z: Math.sin(pa) * off } };
}

/** The coast's radius factor at angle t (1 = the island's radius). */
export const coastK = (sh: IsleShape, t: number) => {
  let k = 1;
  for (const h of sh.harm) k += h.a * Math.sin(t * h.k + h.p);
  return k;
};

/** Where (x, z) lies against an island's coast: 0 at its middle, 1 on the shore, more out to sea. */
export function coastRatio(sh: IsleShape, x: number, z: number) {
  const dx = x - sh.x;
  const dz = z - sh.z;
  const c = Math.cos(sh.rot);
  const s = Math.sin(sh.rot);
  const lx = (dx * c + dz * s) / sh.stretch;
  const lz = -dx * s + dz * c;
  const r = Math.hypot(lx, lz);
  return r / (sh.R * coastK(sh, Math.atan2(lz, lx)));
}

/** A world point on an island's coast at ratio `u` (1 = the shore) and angle t. */
export function coastPoint(sh: IsleShape, t: number, u: number) {
  const r = sh.R * coastK(sh, t) * u;
  const lx = Math.cos(t) * r * sh.stretch;
  const lz = Math.sin(t) * r;
  const c = Math.cos(sh.rot);
  const s = Math.sin(sh.rot);
  return { x: sh.x + lx * c - lz * s, z: sh.z + lx * s + lz * c };
}

/**
 * Ground height of one island at (x, z): a beach, then its relief — a flat cay's low dunes, rolling green hills, or a
 * mountain's steep ridges climbing to a craggy peak (set off the middle) — then the shelf falling into deep water.
 */
export function isleHeight(sh: IsleShape, x: number, z: number) {
  const u = coastRatio(sh, x, z);
  if (u >= 1) return Math.max(-10, -0.4 - (u - 1) * sh.R * 0.16);
  const inland = 1 - u;
  if (inland < 0.06) return (inland / 0.06) * 0.9;
  // how far in from the beach, 0 … 1, and how near the highest ground
  const t = (inland - 0.06) / 0.94;
  const scale = Math.max(60, sh.R * 0.45);
  const nx = (x - sh.x) / scale;
  const nz = (z - sh.z) / scale;
  if (sh.kind === "flat") return 0.9 + sh.peak * Math.min(1, t * 2.2) * (0.55 + 0.45 * fbm(nx * 2.5, nz * 2.5, sh.seed));
  const dPeak = Math.hypot(x - sh.x - sh.peakAt.x, z - sh.z - sh.peakAt.z) / (sh.R * sh.stretch);
  const massif = Math.max(0, 1 - dPeak * 1.15);
  if (sh.kind === "hills") {
    const hills = fbm(nx * 1.6, nz * 1.6, sh.seed);
    // rounded hills over the island, a little higher towards the middle, rising quickly off the beach
    return 0.9 + sh.peak * smooth(Math.min(1, t * 3)) * (0.25 + 0.75 * hills * hills) * (0.55 + 0.45 * massif);
  }
  // a mountain: a steep massif under jagged ridges, crags all over its upper slopes
  const r = ridged(nx * 1.3, nz * 1.3, sh.seed);
  const body = Math.pow(massif, 1.25);
  const foot = smooth(Math.min(1, t * 4));
  return 0.9 + sh.peak * foot * (0.08 + 0.92 * body * (0.45 + 0.55 * r)) + sh.peak * 0.06 * foot * fbm(nx * 4, nz * 4, sh.seed + 9);
}

// ---- sea stacks: pillars of rock off some coasts ----------------------------------------------------

export interface SeaStack {
  x: number;
  z: number;
  /** Radius at the waterline (m) and height (m); how much longer than wide, and which way it lies. */
  r: number;
  h: number;
  seed: number;
  stretch: number;
  rot: number;
  /** What it is: a broad rugged mass, a tall spire, a tilted slab, a sea arch or a reef of low rocks. */
  kind: "mass" | "spire" | "slab" | "arch" | "reef";
}

/** A few rock pillars standing in the shallows off the mountain and hill isles' coasts (none off a flat cay). */
export function stacksOf(sh: IsleShape): SeaStack[] {
  if (sh.kind === "flat") return [];
  const R = rnd(sh.seed * 7 + 3);
  const count = sh.R < 130 ? (R() < 0.25 ? 1 : 0) : sh.kind === "mountain" ? 2 + Math.floor(R() * 4) : R() < 0.5 ? 1 + Math.floor(R() * 2) : 0;
  const out: SeaStack[] = [];
  for (let k = 0; k < count; k++) {
    const p = coastPoint(sh, R() * Math.PI * 2, 1.12 + R() * 0.16);
    // broad, rugged masses rather than pillars: about as tall as they are wide,
    // now and then a taller crag
    const r = Math.min(40, 9 + sh.R * (0.025 + R() * 0.035));
    const roll = R();
    const kind: SeaStack["kind"] = roll < 0.32 ? "mass" : roll < 0.52 ? "spire" : roll < 0.7 ? "slab" : roll < 0.84 ? "arch" : "reef";
    const tall = kind === "spire" ? 1.8 + R() * 1.2 : kind === "reef" ? 0.25 : kind === "slab" ? 0.6 + R() * 0.4 : kind === "arch" ? 1.1 + R() * 0.5 : 0.7 + R() * 0.7;
    const stretch = kind === "slab" ? 2 + R() * 0.7 : kind === "arch" ? 2.2 + R() * 0.5 : kind === "reef" ? 1.6 + R() * 0.8 : kind === "spire" ? 1 + R() * 0.3 : 1.1 + R() * 0.7;
    out.push({ x: p.x, z: p.z, r: kind === "spire" ? r * 0.7 : r, h: r * tall, seed: sh.seed * 100 + k, stretch, rot: R() * Math.PI, kind });
  }
  return out;
}

export const ISLE_SHAPES: IsleShape[] = ALL_ISLES.map(isleShape);
/** Every sea stack of the sea. */
export const SEA_STACKS: SeaStack[] = ISLE_SHAPES.flatMap(stacksOf);

/** The highest ground at (x, z), islands and great lands (deep water: −10). */
/**
 * The little islands some harbours' forts stand on, in front of the town, registered by the harbours
 * (battle/sites.ts): a flat top for the fort, sand shelving into the sea.
 */
export interface FortIslet {
  x: number;
  z: number;
  /** Radius of the flat top, and of the whole islet down to 3 m under water. */
  flat: number;
  r: number;
}
export const FORT_ISLETS: FortIslet[] = [];
export const ISLET_TOP = 1.8;
export function isletHeight(x: number, z: number) {
  let h = -50;
  for (const it of FORT_ISLETS) {
    if (Math.abs(x - it.x) > it.r + 40 || Math.abs(z - it.z) > it.r + 40) continue;
    const d = Math.hypot(x - it.x, z - it.z);
    const u = (d - it.flat) / (it.r - it.flat);
    h = Math.max(h, d <= it.flat ? ISLET_TOP : d <= it.r ? ISLET_TOP - (ISLET_TOP + 3) * u * u : -3 - (d - it.r) * 0.3);
  }
  return h;
}

export function seaHeight(x: number, z: number) {
  let h = greatLandHeight(x, z);
  if (FORT_ISLETS.length) h = Math.max(h, isletHeight(x, z));
  for (const sh of ISLE_SHAPES) {
    // most islands are far: a cheap box test first
    const reach = sh.R * sh.stretch * 1.6 + 30;
    if (Math.abs(x - sh.x) > reach || Math.abs(z - sh.z) > reach) continue;
    h = Math.max(h, isleHeight(sh, x, z));
  }
  // the sea stacks are rock all the way down
  for (const st of SEA_STACKS) {
    const reach = st.r * st.stretch * 1.45;
    if (Math.abs(x - st.x) > reach || Math.abs(z - st.z) > reach) continue;
    const c = Math.cos(st.rot);
    const sn = Math.sin(st.rot);
    const lx = ((x - st.x) * c + (z - st.z) * sn) / st.stretch;
    const lz = -(x - st.x) * sn + (z - st.z) * c;
    // (a little beyond the waterline radius: the rock's rugged lobes stand out past it)
    if (Math.hypot(lx, lz) < st.r * 1.3) h = Math.max(h, st.h * 0.5);
  }
  return h;
}

/** Which waters a point is in: the haunt it is nearest to, Port Haven's own waters near home. */
export function regionAt(x: number, z: number): RegionId {
  const c = toChart(x, z);
  let best: RegionId = "navy_patrol";
  let bd = Infinity;
  for (const [id, h] of Object.entries(HAUNT) as [RegionId, (typeof HAUNT)[RegionId]][]) {
    const d = Math.hypot(c.x - h.x, c.y - h.y);
    if (d < bd) {
      bd = d;
      best = id;
    }
  }
  return best;
}

/** The ports a merchantman can run for (their island's centre and how far off its quay lies). */
export const PORTS = [
  ...ALL_ISLES.filter((i) => i.port).map((i) => {
    const sh = isleShape(i);
    return { name: i.name ?? (i.port === "fort" ? "Navy fort" : "Port"), x: sh.x, z: sh.z, reach: sh.R * sh.stretch + 45, kind: i.port! };
  }),
  // the great lands' towns: their roadstead, a few hundred metres off the coast
  ...LAND_FIELDS.flatMap((f) => f.land.towns.map((t) => ({ name: t.name, ...roadstead(f, t), reach: 140, kind: t.kind }))),
];

/** Off a town on a great land: the nearest water some 300 m out from its coast. */
export function roadstead(f: LandField, t: { x: number; y: number }) {
  const w = toWorld(t.x, t.y);
  let best = { x: w.x, z: w.z };
  let bd = Infinity;
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2;
    for (let r = 100; r <= 4000; r += 50) {
      const x = w.x + Math.cos(ang) * r;
      const z = w.z + Math.sin(ang) * r;
      if (landDistance(f, x, z) < -260 && seaHeight(x, z) < -5) {
        if (r < bd) {
          bd = r;
          best = { x, z };
        }
        break;
      }
    }
  }
  return best;
}
