/**
 * Ships in the three-quarter pixel-art view — original art made in code. Each look is modelled from simple 3D
 * parts (hull stations, decks, masts, billowing square sails, guns, crew) and rasterized per heading with
 * pixel-art shading, outlines and a foam line. Masts always stand upright on screen; square sails face the camera
 * from behind the masts (the classic pixel-ship look).
 *
 * Model units are art pixels at scale 1 (a hull ~84 px long); each class renders at its own scale.
 * Ship-local axes: +x bow, +y starboard, +z up.
 */
import { CASTER, onLine, Raster, shadeRamp, WATERLINE, type Frag, type Material, type Vtx } from "./lib/raster";

/** Fleet colour: the player's crimson, or the ghost's pale green. */
type Team = "PLAYER" | "GHOST" | "ROYAL";
/** Internal look tiers (0 sails = a single small sail, 0 cannons = none). */
export interface LookTiers {
  hull: 1 | 2 | 3 | 4;
  sails: 0 | 1 | 2 | 3 | 4;
  cannons: 0 | 1 | 2 | 3 | 4;
  rigging: 1 | 2 | 3 | 4;
  /**
   * A rig other than the tier's: a two-masted schooner (gaff sails on both masts, a fore topsail, jibs), a topsail
   * schooner (the same with square topsails on both masts) or a cutter (one tall mast, a gaff, two square sails, jibs).
   */
  rig?: "schooner" | "topsail" | "cutter" | "xebec" | "junk" | "tern";
  /** Oars a side (a galley's). */
  oars?: number;
  /** A steamship's funnels (x along the hull). */
  funnels?: number[];
  /** Guns a side, if not the cannon tier's (the cannon tier still sets iron or brass). */
  guns?: number;
  /**
   * Paint of its own, like the 3D ship's: the sides (five
   * shades, dark to light), the wale's colour (the streak along the side) and the sails (five shades).
   */
  paint?: { side?: readonly string[]; wale?: string; sails?: readonly string[] };
}
type Tier = 1 | 2 | 3 | 4;
type P3 = readonly [number, number, number];

/** Ground foreshortening and height projection of the 3/4 camera. */
export const FY = 0.8;
export const FZ = 0.86;
/** Raster size per heading at scale 1 and the pivot (hull centre at the waterline). */
export const CELL = { w: 152, h: 146, px: 74, py: 100 } as const;
export const HULL = { stern: -40, bow: 44, beam: 13 } as const;
export const DEFAULT_LOOK: LookTiers = { hull: 1, sails: 1, cannons: 1, rigging: 1 };

export function lookKey(look: LookTiers | null | undefined) {
  const l = look ?? DEFAULT_LOOK;
  return `${l.hull}${l.sails}${l.cannons}${l.rigging}${l.rig ?? ""}${l.guns ?? ""}`;
}

// ---------------------------------------------------------------------------------------------
// palette
// ---------------------------------------------------------------------------------------------

const hex = (s: string) => parseInt(s.slice(1), 16);
const ramp = (...s: string[]) => s.map(hex);

const INK = hex("#1c110a");
const FOAM = hex("#e8fbf7");
const ROPE = hex("#3a2516");
const GOLD = hex("#e9bd52");
const WINDOW_LIT = hex("#ffd36a");
const WINDOW_DARK = hex("#25160c");
const GRATE = hex("#2a190d");
const LID = hex("#8c2a1f");
const BURNT = hex("#4f3d2b");
const MAST = ramp("#2c1a0e", "#4a2d17", "#6b4322", "#8d5d2f", "#ad7a40");
const IRON = ramp("#121418", "#262a31", "#3e444d", "#5f6773");
const BRASS = ramp("#6a4912", "#9b7224", "#cfa240", "#f3d47a");

const HULL_STYLE: Record<Tier, { side: number[]; inner: number[]; rail: number; wale: number; trim: number | null; deck: number[] }> = {
  1: {
    side: ramp("#2a170c", "#43260f", "#613817", "#7f4c20", "#9c632c"),
    inner: ramp("#2c180c", "#432612", "#5c3519", "#764622"),
    rail: hex("#a8743f"),
    wale: hex("#22130a"),
    trim: null,
    deck: ramp("#5a3a1f", "#7a522b", "#9a6b37", "#b98545", "#d3a058"),
  },
  2: {
    side: ramp("#2b1a10", "#46291a", "#643c22", "#84532d", "#a56c39"),
    inner: ramp("#2c180c", "#432612", "#5c3519", "#764622"),
    rail: hex("#b07b45"),
    wale: hex("#1f1209"),
    trim: hex("#d1a03f"),
    deck: ramp("#5e3d20", "#7f562d", "#a0703a", "#bf8a48", "#d9a65c"),
  },
  3: {
    side: ramp("#0e1726", "#172640", "#22385d", "#30507e", "#4469a0"),
    inner: ramp("#2c180c", "#432612", "#5c3519", "#764622"),
    rail: hex("#b8834b"),
    wale: hex("#0a1220"),
    trim: hex("#d6a945"),
    deck: ramp("#61401f", "#83592e", "#a5733b", "#c48e4a", "#ddaa5f"),
  },
  4: {
    side: ramp("#0b0a0a", "#171413", "#24201e", "#332d2a", "#463e3a"),
    inner: ramp("#2a160b", "#41240f", "#5a3316", "#74441f"),
    rail: hex("#c99351"),
    wale: hex("#8d6a22"),
    trim: hex("#f0c75a"),
    deck: ramp("#644220", "#875c30", "#a9773e", "#c9934e", "#e2b065"),
  },
};

const SAIL_RAMP: Record<Tier, number[]> = {
  1: ramp("#6a5d4b", "#8f826b", "#b4a68a", "#cfc3a5", "#e2d8bc"),
  2: ramp("#746a5a", "#9d927d", "#c3b9a1", "#ddd5bd", "#efe9d6"),
  3: ramp("#7a776d", "#a5a194", "#ccc8ba", "#e7e4d8", "#f8f6ee"),
  4: ramp("#7c7a74", "#a9a69e", "#d1cfc6", "#ecebe4", "#fdfcf8"),
};

export const TEAM_RAMP: Record<Team, number[]> = {
  PLAYER: ramp("#5c1612", "#8f241c", "#c23b30", "#e8695a", "#f4a493"),
  GHOST: ramp("#1f3a36", "#2f5a52", "#4f8a7c", "#7fc2ad", "#c4f1e0"),
  ROYAL: ramp("#0f1a3a", "#1b2d5a", "#2f4f8f", "#5b7fc2", "#a9c1ee"),
};
const GHOST_SAILS = ramp("#3d5450", "#5c7a72", "#86a89a", "#b4d1c0", "#dcefe2");
/** The Royal Man-o'-War's purple sails. */
const ROYAL_SAILS = ramp("#2e1747", "#4a2670", "#6a3a9a", "#9064c0", "#c3a6e3");
const GHOST_HULL = {
  side: ramp("#0f1716", "#1b2826", "#2a3c39", "#3b524e", "#516b66"),
  inner: ramp("#121b1a", "#1f2d2b", "#2c3f3c", "#3d5551"),
  rail: hex("#5f8a80"),
  wale: hex("#0b1110"),
  trim: hex("#7ff5e1"),
  deck: ramp("#26302e", "#36443f", "#4a5c56", "#5f7670", "#7a948c"),
};
const GHOST_LIGHT = hex("#7ff5e1");

// ---------------------------------------------------------------------------------------------
// hull shape
// ---------------------------------------------------------------------------------------------

const XS = HULL.stern;
const XB = HULL.bow;
const QD_X = -17; // quarterdeck break
const FC_X = 27; // forecastle break
const RAIL = 2.6;

/** Half-width of the hull at deck level. */
export function halfWidth(x: number) {
  const B = HULL.beam;
  const t = (x - XS) / (XB - XS);
  if (t <= 0) return B * 0.74;
  if (t >= 1) return 0;
  if (t <= 0.42) return B * (0.74 + 0.26 * Math.sin((t / 0.42) * (Math.PI / 2)));
  const k = (t - 0.42) / 0.58;
  return B * Math.pow(1 - k * k, 0.6);
}
export function deckZ(x: number) {
  return x < QD_X ? 10 : x > FC_X ? 9 + (x - FC_X) * 0.12 : 6;
}
const railZ = (x: number) => deckZ(x) + RAIL;
const waterHalf = (x: number) => halfWidth(x) * 0.82;
const innerHalf = (x: number) => Math.max(0, halfWidth(x) - 1.1);
const STATIONS = [XS, -36, -31, -25, QD_X - 0.01, QD_X + 0.01, -10, -3, 4, 11, 18, 23, FC_X - 0.01, FC_X + 0.01, 31, 35, 38.5, 41.2, 43, XB];

// ---------------------------------------------------------------------------------------------
// rig
// ---------------------------------------------------------------------------------------------

interface SailSpec {
  top: number;
  bot: number;
  wt: number;
  wb: number;
  bulge: number;
}
interface MastSpec {
  x: number;
  h: number;
  sails: SailSpec[];
  /** No square sails on this mast (its sail spec only sizes the mast). */
  bare?: boolean;
}
const sail = (top: number, bot: number, wt: number, wb: number, bulge: number): SailSpec => ({ top, bot, wt, wb, bulge });

/**
 * The rig for a look. Like the 3D ships: the Dinghy (sails 0) is a lateen boat (one short mast, a long
 * yard slung slantwise, a striped triangular sail; its square-sail spec only sizes the mast), the Sloop (sails 1) carries
 * a big gaff mainsail behind its mast, a square topsail above and two jibs.
 */
function rigPlan(look: LookTiers): { masts: MastSpec[]; jib: boolean; staysail: boolean; spanker: boolean; lateen?: boolean; gaffs?: boolean; junk?: boolean } {
  // a xebec: three raked lateen masts; a junk: three masts of ribbed sails
  if (look.rig === "xebec")
    return {
      masts: [
        { x: 22, h: 46, sails: [sail(30, 8, 0, 0, 0)], bare: true },
        { x: 1, h: 54, sails: [sail(30, 8, 0, 0, 0)], bare: true },
        { x: -21, h: 42, sails: [sail(30, 8, 0, 0, 0)], bare: true },
      ],
      jib: false,
      staysail: false,
      spanker: false,
      lateen: true,
    };
  // a three-masted schooner: gaff sails on all three, a square topsail on the fore
  if (look.rig === "tern")
    return {
      masts: [
        { x: 21, h: 62, sails: [sail(48, 36, 21, 26, 4)] },
        { x: -1, h: 66, sails: [sail(30, 8, 0, 0, 0)], bare: true },
        { x: -22, h: 60, sails: [sail(30, 8, 0, 0, 0)], bare: true },
      ],
      jib: true,
      staysail: true,
      spanker: false,
      gaffs: true,
    };
  if (look.rig === "junk")
    return {
      masts: [
        { x: 24, h: 42, sails: [sail(30, 8, 0, 0, 0)], bare: true },
        { x: 2, h: 50, sails: [sail(30, 8, 0, 0, 0)], bare: true },
        { x: -20, h: 38, sails: [sail(30, 8, 0, 0, 0)], bare: true },
      ],
      jib: false,
      staysail: false,
      spanker: false,
      junk: true,
    };
  if (look.rig === "cutter")
    return { masts: [{ x: 4, h: 66, sails: [sail(48, 35, 24, 29, 4.5), sail(60, 49, 18, 22, 3.5)] }], jib: true, staysail: true, spanker: true };
  if (look.rig === "topsail")
    return {
      masts: [
        { x: 17, h: 64, sails: [sail(46, 34, 23, 28, 4.5), sail(58, 48, 17, 21, 3.5)] },
        { x: -9, h: 66, sails: [sail(56, 44, 19, 23, 3.5)] },
      ],
      jib: true,
      staysail: true,
      spanker: true,
      gaffs: true,
    };
  if (look.rig === "schooner")
    return {
      masts: [
        { x: 17, h: 60, sails: [sail(47, 33, 22, 27, 4)] },
        { x: -9, h: 64, sails: [sail(30, 8, 0, 0, 0)], bare: true },
      ],
      jib: true,
      staysail: true,
      spanker: false,
      gaffs: true,
    };
  switch (look.sails) {
    case 0:
      return { masts: [{ x: 6, h: 44, sails: [sail(30, 8, 0, 0, 0)] }], jib: false, staysail: false, spanker: false, lateen: true };
    case 1:
      return { masts: [{ x: 3, h: 60, sails: [sail(50, 34, 26, 32, 5)] }], jib: true, staysail: true, spanker: true };
    case 2:
      return {
        masts: [
          { x: 15, h: 55, sails: [sail(30, 12, 30, 36, 6), sail(47, 32, 24, 29, 4.5)] },
          { x: -11, h: 59, sails: [sail(32, 13, 32, 38, 6.5), sail(51, 34, 25, 31, 5)] },
        ],
        jib: true,
        staysail: false,
        spanker: false,
      };
    case 3:
      return {
        masts: [
          { x: 16, h: 61, sails: [sail(30, 12, 30, 36, 6), sail(46, 32, 25, 30, 5), sail(58, 48, 18, 23, 3.5)] },
          { x: -10, h: 65, sails: [sail(32, 13, 33, 39, 6.5), sail(49, 34, 26, 32, 5), sail(62, 51, 19, 24, 3.5)] },
        ],
        jib: true,
        staysail: true,
        spanker: true,
      };
    default:
      return {
        masts: [
          { x: 23, h: 60, sails: [sail(29, 12, 29, 35, 6), sail(45, 31, 24, 29, 5), sail(57, 47, 17, 22, 3.5)] },
          { x: 0, h: 67, sails: [sail(33, 13, 34, 40, 7), sail(50, 35, 27, 33, 5.5), sail(64, 52, 20, 25, 4)] },
          { x: -26, h: 50, sails: [sail(27, 13, 24, 29, 5), sail(42, 29, 18, 22, 4)] },
        ],
        jib: true,
        staysail: true,
        spanker: true,
      };
  }
}

const gunXs = (look: LookTiers) => {
  const n = look.guns ?? [0, 2, 3, 4, 5][look.cannons]!;
  if (n === 0) return [];
  return Array.from({ length: n }, (_, i) => -22 + (i * 44) / (n - 1));
};

/** Muzzle positions on the starboard (+y) side in art units; mirror y for port. */
export function cannonMounts(look: LookTiers): { x: number; y: number; z: number }[] {
  return gunXs(look).map((x) => ({ x, y: halfWidth(x) + 2.6, z: deckZ(x) + 2.75 }));
}

/** Where a ship-local point lands on screen, in art pixels from the pivot. */
export function projectLocal(lx: number, ly: number, lz: number, angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const wx = lx * c - ly * s;
  const wy = lx * s + ly * c;
  return { x: wx, y: wy * FY - lz * FZ };
}

/** Heading → atlas frame (and whether to mirror it). */
export function headingFrame(angle: number): { index: number; flip: boolean } {
  let a = Math.atan2(Math.sin(angle), Math.cos(angle));
  let flip = false;
  if (a > Math.PI / 2) {
    a = Math.PI - a;
    flip = true;
  } else if (a < -Math.PI / 2) {
    a = -Math.PI - a;
    flip = true;
  }
  const index = Math.round(((a + Math.PI / 2) / Math.PI) * (HEADINGS / 2));
  return { index: Math.max(0, Math.min(FRAME_COUNT - 1, index)), flip };
}
export const frameAngle = (index: number) => -Math.PI / 2 + (index / (HEADINGS / 2)) * Math.PI;
/** Sailing headings per full turn (the left half is mirrored, so HEADINGS / 2 + 1 frames are rendered). */
export const HEADINGS = 16;
export const FRAME_COUNT = HEADINGS / 2 + 1;

// ---------------------------------------------------------------------------------------------
// model
// ---------------------------------------------------------------------------------------------

interface Face {
  v: [P3, P3, P3];
  n: [P3, P3, P3];
  a: [readonly number[], readonly number[], readonly number[]];
  mat: Material;
  part: number;
  flags: number;
  twoSided: boolean;
}
interface Line {
  p0: P3;
  p1: P3;
  color: (t: number, k: number) => number;
  thick: number;
  part: number;
  flags: number;
}
interface Column {
  x: number;
  z0: number;
  z1: number;
  cols: number[];
  part: number;
}
interface Billboard {
  p: P3;
  rows: readonly string[];
  pal: Readonly<Record<string, number>>;
  part: number;
  flags: number;
}
interface Model {
  faces: Face[];
  lines: Line[];
  columns: Column[];
  sprites: Billboard[];
  /** Mast tops (for flags). */
  tops: P3[];
}

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function norm(a: P3, fallback: P3 = [0, 0, 1]): P3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-9 ? fallback : [a[0] / l, a[1] / l, a[2] / l];
}
const LIGHT = norm([0, 0.55, 0.84]);

function hash(a: number, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x2f0b3c55);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

class Builder {
  readonly m: Model = { faces: [], lines: [], columns: [], sprites: [], tops: [] };
  private nextPart = 1;

  part() {
    return this.nextPart++;
  }

  tri(v: [P3, P3, P3], n: [P3, P3, P3], a: [readonly number[], readonly number[], readonly number[]], mat: Material, part: number, flags = CASTER, twoSided = false) {
    this.m.faces.push({ v, n, a, mat, part, flags, twoSided });
  }

  /** Flat quad p0→p3; its normal is turned to face `out`. `a` = per-corner [u, v]. */
  quad(p0: P3, p1: P3, p2: P3, p3: P3, a: readonly (readonly number[])[], mat: Material, part: number, out: P3, flags = CASTER) {
    let n = norm(cross(sub(p1, p0), sub(p3, p0)), norm(cross(sub(p2, p1), sub(p0, p1)), norm(out)));
    if (dot(n, out) < 0) n = [-n[0], -n[1], -n[2]];
    const [a0 = [], a1 = [], a2 = [], a3 = []] = a;
    this.tri([p0, p1, p2], [n, n, n], [a0, a1, a2], mat, part, flags);
    this.tri([p0, p2, p3], [n, n, n], [a0, a2, a3], mat, part, flags);
  }

  /** Smooth curved surface over corners TL, TR, BR, BL (+ an offset field, then `xf`); attributes are [u, v]. */
  patch(c: [P3, P3, P3, P3], nu: number, nv: number, off: (u: number, v: number) => P3, mat: Material, part: number, xf: (p: P3) => P3 = (p) => p) {
    const pts: P3[][] = [];
    for (let j = 0; j <= nv; j++) {
      const row: P3[] = [];
      const v = j / nv;
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const top: P3 = [c[0][0] + (c[1][0] - c[0][0]) * u, c[0][1] + (c[1][1] - c[0][1]) * u, c[0][2] + (c[1][2] - c[0][2]) * u];
        const bot: P3 = [c[3][0] + (c[2][0] - c[3][0]) * u, c[3][1] + (c[2][1] - c[3][1]) * u, c[3][2] + (c[2][2] - c[3][2]) * u];
        const o = off(u, v);
        row.push(xf([top[0] + (bot[0] - top[0]) * v + o[0], top[1] + (bot[1] - top[1]) * v + o[1], top[2] + (bot[2] - top[2]) * v + o[2]]));
      }
      pts.push(row);
    }
    const normals: P3[][] = pts.map((row, j) =>
      row.map((_, i) => {
        const du = sub(row[Math.min(nu, i + 1)]!, row[Math.max(0, i - 1)]!);
        const dv = sub(pts[Math.min(nv, j + 1)]![i]!, pts[Math.max(0, j - 1)]![i]!);
        return norm(cross(du, dv), [1, 0, 0]);
      }),
    );
    // collapsed edges (a triangular sail's head) borrow the next row's normal
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const du = sub(pts[j]![Math.min(nu, i + 1)]!, pts[j]![Math.max(0, i - 1)]!);
        if (Math.hypot(du[0], du[1], du[2]) < 1e-6) normals[j]![i] = normals[Math.min(nv, j + 1)]![i]!;
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const q = [
          [i, j],
          [i + 1, j],
          [i + 1, j + 1],
          [i, j + 1],
        ] as const;
        const V = q.map(([x, y]) => pts[y]![x]!) as [P3, P3, P3, P3];
        const N = q.map(([x, y]) => normals[y]![x]!) as [P3, P3, P3, P3];
        const A = q.map(([x, y]) => [x / nu, y / nv]) as [number[], number[], number[], number[]];
        this.tri([V[0], V[1], V[2]], [N[0], N[1], N[2]], [A[0], A[1], A[2]], mat, part, CASTER, true);
        this.tri([V[0], V[2], V[3]], [N[0], N[2], N[3]], [A[0], A[2], A[3]], mat, part, CASTER, true);
      }
    }
  }

  /** Axis-aligned box resting on z = c[2] − size[2]/2 (no bottom face). */
  box(c: P3, size: P3, ramp: readonly number[], part: number) {
    const [x0, x1] = [c[0] - size[0] / 2, c[0] + size[0] / 2];
    const [y0, y1] = [c[1] - size[1] / 2, c[1] + size[1] / 2];
    const [z0, z1] = [c[2] - size[2] / 2, c[2] + size[2] / 2];
    const mat: Material = (f) => shadeRamp(ramp, f.a[2]!, f.x, f.y);
    const none: number[][] = [];
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], none, mat, part, [0, 0, 1]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], none, mat, part, [0, -1, 0]);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], none, mat, part, [0, 1, 0]);
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], none, mat, part, [-1, 0, 0]);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], none, mat, part, [1, 0, 0]);
  }

  /** Upright octagonal ring/disc (fighting tops, crow's nest). */
  ring(x: number, z: number, r: number, height: number, ramp: readonly number[], inside: number, part: number) {
    const pts = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      return [x + Math.cos(a) * r, Math.sin(a) * r] as const;
    });
    const mat: Material = (f) => shadeRamp(ramp, f.a[2]!, f.x, f.y);
    const top: Material = () => inside;
    for (let i = 0; i < 8; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[(i + 1) % 8]!;
      if (height > 0) this.quad([ax, ay, z], [bx, by, z], [bx, by, z + height], [ax, ay, z + height], [], mat, part, [(ax + bx) / 2 - x, (ay + by) / 2, 0]);
      const up: P3 = [0, 0, 1];
      this.tri([[x, 0, z + height], [ax, ay, z + height], [bx, by, z + height]], [up, up, up], [[], [], []], height > 0 ? top : mat, part);
    }
  }

  line(p0: P3, p1: P3, color: (t: number, k: number) => number, part: number, thick = 1, flags = CASTER) {
    this.m.lines.push({ p0, p1, color, thick, part, flags });
  }

  sprite(p: P3, rows: readonly string[], pal: Readonly<Record<string, number>>, part: number, flags = CASTER) {
    this.m.sprites.push({ p, rows, pal, part, flags });
  }
}

// --- small billboards (one character per pixel) ----------------------------------------------

const CREW_ROWS = [".hhh.", ".sss.", ".sss.", "ttttt", "sttts", ".ttt.", ".ppp.", ".p.p."];
const CAPTAIN_ROWS = ["kkkkk", ".sss.", ".sss.", "ccgcc", "scccs", ".ccc.", ".ppp.", ".p.p."];
const CREW_LOOKS: { h: string; t: string; t2?: string; s: string }[] = [
  { h: "#c8382c", t: "#efe9dc", s: "#e0ac7e" },
  { h: "#2f5fae", t: "#efe9dc", t2: "#c8382c", s: "#b97a50" },
  { h: "#2a2a2a", t: "#c9b48a", s: "#e0ac7e" },
  { h: "#c8382c", t: "#3e5f9e", s: "#8a5634" },
  { h: "#e3c25a", t: "#efe9dc", t2: "#2f5fae", s: "#c98d5f" },
  { h: "#2a2a2a", t: "#8e3a2c", s: "#b97a50" },
];
const BARREL_ROWS = [".bb.", "BbbB", "bbbb", "BbbB", ".bb."];
const WHEEL_ROWS = ["..w..", ".wWw.", "wWkWw", ".wWw.", "..w.."];
const LANTERN_ROWS = [".k.", "kyk", "kYk", ".k."];
const FIGURE_ROWS = ["gG", "Gg", ".g"];

function crewPalette(i: number): { rows: readonly string[]; pal: Record<string, number> } {
  const l = CREW_LOOKS[i % CREW_LOOKS.length]!;
  const rows = l.t2 ? CREW_ROWS.map((r, k) => (k === 4 ? r.replace(/t/g, "u") : r)) : CREW_ROWS;
  return { rows, pal: { h: hex(l.h), s: hex(l.s), t: hex(l.t), u: hex(l.t2 ?? l.t), p: hex("#3a2c24") } };
}

// --- the ship ----------------------------------------------------------------------------------

/**
 * Square sails are turned about their mast by `brace` radians (towards starboard). renderShipRaster turns them to
 * face the camera from behind the masts at every heading — the classic pixel-art ship look: real 3D sails would
 * be seen edge-on at some headings, and the deck and crew stay in front of the canvas.
 */
function buildShip(look: LookTiers, team: Team, damaged: boolean, brace: number): Model {
  const b = new Builder();
  const bc = Math.cos(brace);
  const bs = Math.sin(brace);
  const braced =
    (mx: number) =>
    (p: P3): P3 => {
      const dx = p[0] - mx;
      return [mx + dx * bc - p[1] * bs, dx * bs + p[1] * bc, p[2]];
    };
  const ghost = team === "GHOST";
  const base = ghost ? GHOST_HULL : HULL_STYLE[look.hull as Tier];
  const pt = look.paint;
  const st = pt ? { ...base, side: pt.side ? ramp(...(pt.side as [string, string, string, string, string])) : base.side, wale: pt.wale ? hex(pt.wale) : base.wale } : base;
  const sailRamp = pt?.sails ? ramp(...(pt.sails as [string, string, string, string, string])) : ghost ? GHOST_SAILS : team === "ROYAL" ? ROYAL_SAILS : SAIL_RAMP[Math.max(1, look.sails) as Tier];
  const teamRamp = TEAM_RAMP[team];
  const plan = rigPlan(look);
  const mastXs = plan.masts.map((m) => m.x);
  const scorched = (u: number, v: number, salt: number) => {
    const h = hash(Math.floor(u / 5) + 97, Math.floor(v / 2.5) + 31, salt);
    return h < 0.05 ? 2 : h < 0.24 ? 1 : 0;
  };

  // hatch gratings away from the masts
  const hatches = [-7, 9, 20, 3, -3]
    .filter((x) => mastXs.every((m) => Math.abs(m - x) > 6.5))
    .slice(0, 2)
    .map((x) => ({ x, hx: 3.4, hy: 3 }));

  // ---- materials
  const sideMat: Material = (f: Frag) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    if (v < 0.9) f.flags |= WATERLINE;
    const top = railZ(u);
    if (st.trim !== null && v > top - 1.5 && v < top - 0.55) return st.trim;
    if (v > 2.7 && v < 3.7) return st.wale;
    if (look.cannons >= 3 && u > XS + 4 && u < XB - 9 && v > top - 4.8 && v < top - 2.8 && Math.abs((((u + 32) % 8) + 8) % 8 - 4) < 1.2) {
      return v > top - 3.3 ? LID : WINDOW_DARK;
    }
    let off = onLine(v / 1.7, f.g[1]! / 1.7) ? -1 : 0;
    if (damaged) {
      const s = scorched(u, v, 3);
      if (s === 2) return INK;
      off -= s * 2;
    }
    return shadeRamp(st.side, f.a[2]!, f.x, f.y, 0.5, off);
  };
  const deckMat: Material = (f: Frag) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    for (const h of hatches) {
      if (Math.abs(u - h.x) <= h.hx && Math.abs(v) <= h.hy) {
        if (Math.abs(u - h.x) > h.hx - 0.8 || Math.abs(v) > h.hy - 0.8) return st.deck[1]!;
        return onLine(u / 1.4, f.g[0]! / 1.4) || onLine(v / 1.4, f.g[1]! / 1.4) ? st.deck[1]! : GRATE;
      }
    }
    const pv = (v + 40) / 4.2;
    const plank = Math.floor(pv);
    let off = hash(plank, 5) < 0.35 ? -0.6 : 0;
    if (onLine(pv, f.g[1]! / 4.2)) off = -2;
    else if (onLine((u + hash(plank, 9) * 15) / 15, f.g[0]! / 15)) off = -1.4;
    if (damaged) {
      const s = scorched(u * 0.8, v, 7);
      if (s === 2) return INK;
      off -= s * 2;
    }
    return shadeRamp(st.deck, Math.min(0.82, f.a[2]!), f.x, f.y, 0.4, off);
  };
  const innerMat: Material = (f: Frag) => {
    const u = f.a[0]!;
    if (f.a[1]! > railZ(u) - 0.75) return st.rail;
    return shadeRamp(st.inner, f.a[2]!, f.x, f.y, 0.3, onLine(u / 5, f.g[0]! / 5) ? -1 : 0);
  };
  const bulkheadMat: Material = (f: Frag) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    if (Math.abs(u) < 1.6 && v < 9.2) return WINDOW_DARK;
    return shadeRamp(st.inner, f.a[2]!, f.x, f.y, 0, onLine(v / 1.6, f.g[1]! / 1.6) ? 0 : 1);
  };
  const sternTop = railZ(XS) + 1.6;
  const transomMat: Material = (f: Frag) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    if (v < 0.9) f.flags |= WATERLINE;
    if (st.trim !== null && v > sternTop - 0.9) return st.trim;
    const halfAtV = waterHalf(XS) + ((halfWidth(XS) - waterHalf(XS)) * v) / sternTop;
    if (v > sternTop - 5.4 && v < sternTop - 3 && Math.abs(u) < halfAtV - 1.6 && Math.abs((((u + 20) % 3.6) + 3.6) % 3.6 - 1.8) < 1) {
      return look.rigging >= 3 ? (ghost ? GHOST_LIGHT : WINDOW_LIT) : WINDOW_DARK;
    }
    if (v > 2.7 && v < 3.7) return st.wale;
    return shadeRamp(st.side, f.a[2]!, f.x, f.y, 0.5, onLine(v / 1.7, f.g[1]! / 1.7) ? -1 : 0);
  };
  const sailMat = (course: boolean, salt: number): Material => {
    const tier = Math.max(1, look.sails) as Tier;
    return (f: Frag) => {
      const u = f.a[0]!;
      const v = f.a[1]!;
      if (damaged) {
        const cx = Math.floor(u * 5);
        const cy = Math.floor(v * 4);
        if (hash(cx, cy, salt) < 0.26) {
          const hx = cx + 0.3 + hash(cx, cy, salt + 1) * 0.4;
          const hy = cy + 0.3 + hash(cx, cy, salt + 2) * 0.4;
          const d2 = (u * 5 - hx) ** 2 + (v * 4 - hy) ** 2;
          if (d2 < 0.05) return -1;
          if (d2 < 0.11) return BURNT;
        }
      }
      const gu = f.g[0]!;
      const gv = f.g[1]!;
      if (tier === 4 && (u < gu * 1.5 || u > 1 - gu * 1.5 || v > 1 - gv * 1.5)) return ghost ? GHOST_LIGHT : GOLD;
      let off = 0;
      if (v < gv * 1.2) off -= 1;
      if (onLine(u * 5, gu * 5)) off -= 1;
      if (tier === 1 && hash(Math.floor(u * 4), Math.floor(v * 3), salt + 5) < 0.2) off -= 0.6;
      const r = course && v > 0.4 && v < 0.6 ? teamRamp : sailRamp;
      // cloth curls away at the leeches and sags at the foot
      const fold = 0.7 + 0.3 * (1 - (2 * u - 1) ** 2) - (v > 0.82 ? 0.08 : 0);
      return shadeRamp(r, f.a[2]! * fold, f.x, f.y, 0.9, off);
    };
  };
  const woodLine = (light: number, dark: number) => (_t: number, k: number) => (k === 0 ? MAST[light]! : MAST[dark]!);

  // ---- hull sides (smooth shading across stations)
  const hullPart = { 1: b.part(), [-1]: b.part() } as Record<number, number>;
  for (const s of [1, -1]) {
    const bottom = STATIONS.map((x): P3 => [x, s * waterHalf(x), 0]);
    const top = STATIONS.map((x): P3 => [x, s * halfWidth(x), railZ(x)]);
    const segN: (P3 | null)[] = [];
    for (let i = 0; i < STATIONS.length - 1; i++) {
      const sliver = STATIONS[i + 1]! - STATIONS[i]! < 0.1;
      let n = norm(cross(sub(bottom[i + 1]!, bottom[i]!), sub(top[i]!, bottom[i]!)), [0, s, 0]);
      if (dot(n, [0, s, 0.3]) < 0) n = [-n[0], -n[1], -n[2]];
      segN.push(sliver ? null : n);
    }
    const vN = STATIONS.map((_, i) => {
      const a = segN[i - 1] ?? null;
      const c = segN[i] ?? null;
      const sum: P3 = [(a?.[0] ?? 0) + (c?.[0] ?? 0), (a?.[1] ?? 0) + (c?.[1] ?? 0), (a?.[2] ?? 0) + (c?.[2] ?? 0)];
      return norm(sum, [0, s, 0]);
    });
    for (let i = 0; i < STATIONS.length - 1; i++) {
      const xa = STATIONS[i]!;
      const xb = STATIONS[i + 1]!;
      const n0 = segN[i] ? vN[i]! : norm([xb > xa ? 1 : -1, 0, 0]);
      const n1 = segN[i] ? vN[i + 1]! : n0;
      const B0 = bottom[i]!;
      const B1 = bottom[i + 1]!;
      const T0 = top[i]!;
      const T1 = top[i + 1]!;
      const aB0 = [xa, 0];
      const aB1 = [xb, 0];
      const aT0 = [xa, T0[2]];
      const aT1 = [xb, T1[2]];
      b.tri([B0, B1, T1], [n0, n1, n1], [aB0, aB1, aT1], sideMat, hullPart[s]!);
      b.tri([B0, T1, T0], [n0, n1, n0], [aB0, aT1, aT0], sideMat, hullPart[s]!);
    }
  }
  // transom
  const transom = b.part();
  b.quad(
    [XS, -waterHalf(XS), 0],
    [XS, waterHalf(XS), 0],
    [XS, halfWidth(XS), sternTop],
    [XS, -halfWidth(XS), sternTop],
    [
      [-waterHalf(XS), 0],
      [waterHalf(XS), 0],
      [halfWidth(XS), sternTop],
      [-halfWidth(XS), sternTop],
    ],
    transomMat,
    transom,
    [-1, 0, 0],
  );
  // decks, step bulkheads and the inner faces of the bulwarks
  const deckPart = b.part();
  const bulkPart = b.part();
  const innerPart = { 1: b.part(), [-1]: b.part() } as Record<number, number>;
  for (let i = 0; i < STATIONS.length - 1; i++) {
    const xa = STATIONS[i]!;
    const xb = STATIONS[i + 1]!;
    const za = deckZ(xa);
    const zb = deckZ(xb);
    const wa = innerHalf(xa);
    const wb = innerHalf(xb);
    if (Math.abs(za - zb) > 1) {
      b.quad([xa, -wa, za], [xb, -wb, zb], [xb, wb, zb], [xa, wa, za], [[-wa, za], [-wb, zb], [wb, zb], [wa, za]], bulkheadMat, bulkPart, [za > zb ? 1 : -1, 0, 0]);
    } else {
      b.quad([xa, -wa, za], [xb, -wb, zb], [xb, wb, zb], [xa, wa, za], [[xa, -wa], [xb, -wb], [xb, wb], [xa, wa]], deckMat, deckPart, [0, 0, 1]);
    }
    for (const s of [1, -1]) {
      b.quad(
        [xa, s * wa, za],
        [xb, s * wb, zb],
        [xb, s * halfWidth(xb), railZ(xb)],
        [xa, s * halfWidth(xa), railZ(xa)],
        [
          [xa, za],
          [xb, zb],
          [xb, railZ(xb)],
          [xa, railZ(xa)],
        ],
        innerMat,
        innerPart[s]!,
        [0, -s, 0.5],
      );
    }
  }

  const dz = deckZ;
  // ---- deck furniture (not on small boats)
  if (look.sails > 0) {
  for (const [x, y] of [
    [-24, 6],
    [-22.5, 3.2],
    [33, 5.5],
  ] as const) {
    b.box([x, y, dz(x) + 1.2], [2.8, 2.8, 2.4], st.inner, b.part());
  }
  const barrelPal = { b: hex("#9a6738"), B: hex("#3b2a22") };
  for (const [x, y] of [
    [31, -5.5],
    [32.6, -3],
    [-27.5, -6],
  ] as const) {
    b.sprite([x, y, dz(x)], BARREL_ROWS, barrelPal, b.part());
  }
  b.sprite([-35, 0, dz(-35)], WHEEL_ROWS, { w: hex("#5a3519"), W: hex("#a8733f"), k: hex("#2a170c") }, b.part());

  }

  // ---- cannons
  const metal = look.cannons === 4 ? BRASS : IRON;
  for (const x of gunXs(look)) {
    const wi = innerHalf(x);
    for (const s of [1, -1]) {
      b.box([x, s * (wi - 2.2), dz(x) + 0.9], [3.6, 2.6, 1.8], st.inner, b.part());
      b.line(
        [x, s * (wi - 3.2), dz(x) + 2.3],
        [x, s * (halfWidth(x) + 2.6), dz(x) + 2.75],
        (t, k) => (t > 0.92 ? metal[0]! : k === 0 ? metal[2]! : metal[0]!),
        b.part(),
        2,
      );
    }
  }

  // ---- crew (count grows with the rigging tier)
  const spots = (
    [
      [9, -6],
      [20, 5],
      [-6, 7],
      [29, -2],
      [-13, -5],
      [3, 4],
      [13, 6.5],
    ] as [number, number][]
  ).filter(([x, y]) => mastXs.every((m) => Math.abs(m - x) > 3.5 || Math.abs(y) > 3.5));
  if (look.sails > 0) b.sprite([-33.5, 2.6, dz(-33.5)], CAPTAIN_ROWS, { k: hex("#1f1a17"), s: hex("#e0ac7e"), c: hex("#7b1f1a"), g: hex("#e9bd52"), p: hex("#2c2420") }, b.part());
  for (let i = 0; i < Math.min(spots.length, look.sails === 0 ? 1 : 1 + look.rigging); i++) {
    const [x, y] = look.sails === 0 ? ([-35, -4] as const) : spots[i]!;
    const { rows, pal } = crewPalette(i + look.hull);
    b.sprite([x, y, dz(x)], rows, pal, b.part());
  }

  // ---- bowsprit
  const sprit = b.part();
  b.line([XB - 9, 0, 11.5], [XB + 19, 0, 18.5], woodLine(3, 1), sprit, 2);
  b.line([XB + 19, 0, 18.5], [XB + 25, 0, 20], () => MAST[2]!, sprit, 1);

  // ---- masts, yards, square sails, tops
  for (const [mi, m] of plan.masts.entries()) {
    const base = dz(m.x);
    const course = m.sails[0]!;
    const mastPart = b.part();
    const lowerTop = base + course.top + 2;
    b.m.columns.push({ x: m.x, z0: base, z1: lowerTop, cols: [MAST[2]!, MAST[3]!, MAST[1]!], part: mastPart });
    b.m.columns.push({ x: m.x, z0: lowerTop, z1: base + m.h, cols: [MAST[3]!, MAST[1]!], part: mastPart });
    b.m.tops.push([m.x, 0, base + m.h + 1]);
    for (const [si, sp] of plan.lateen || m.bare ? [] : m.sails.entries()) {
      const part = b.part();
      // each mast's sails sit a little further out so they never share a plane with another mast's
      const sx = m.x + 1.6 + mi * 1.2;
      const zt = base + sp.top;
      const zb = base + sp.bot;
      b.patch(
        [
          [sx, -sp.wt / 2, zt],
          [sx, sp.wt / 2, zt],
          [sx, sp.wb / 2, zb],
          [sx, -sp.wb / 2, zb],
        ],
        6,
        4,
        (u, v) => {
          const across = 1 - (2 * u - 1) ** 2;
          return [sp.bulge * 1.3 * across * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, v * 1.1))), 0, v > 0.99 ? 1.3 * across : 0];
        },
        sailMat(si === 0, mi * 11 + si * 3),
        part,
        braced(m.x),
      );
      const yard = b.part();
      const turn = braced(m.x);
      b.line(turn([sx - 0.4, -(sp.wt / 2 + 1.5), zt + 0.5]), turn([sx - 0.4, sp.wt / 2 + 1.5, zt + 0.5]), woodLine(3, 1), yard, 2);
      if (si === 0) b.line(turn([sx - 0.4, -(sp.wb / 2 + 1), zb]), turn([sx - 0.4, sp.wb / 2 + 1, zb]), woodLine(2, 1), yard, 1);
    }
    if (m.sails.length > 1) b.ring(m.x, lowerTop - 0.6, 3.4, 0, MAST, MAST[1]!, b.part());
    if (look.rigging >= 2 && m === plan.masts.reduce((a, c) => (c.h > a.h ? c : a))) {
      b.ring(m.x, base + m.h - 8, 2.6, 3, MAST, hex("#24160c"), b.part());
    }
    // shrouds
    for (const s of [1, -1]) {
      for (const dx of [-4, 1]) {
        const x = m.x + dx;
        b.line([m.x, 0, base + course.top + 1], [x, s * halfWidth(x), railZ(x)], () => ROPE, 250, 1, 0);
      }
      b.line([m.x, 0, base + (m.sails[1]?.top ?? m.h)], [m.x, s * 3.4, lowerTop - 0.6], () => ROPE, 250, 1, 0);
    }
  }
  // stays between masts and to the bowsprit
  const byX = [...plan.masts].sort((a, c) => c.x - a.x);
  for (let i = 0; i < byX.length - 1; i++) {
    const fore = byX[i]!;
    const aft = byX[i + 1]!;
    b.line([aft.x, 0, dz(aft.x) + aft.h * 0.9], [fore.x, 0, dz(fore.x) + fore.sails[0]!.top + 2], () => ROPE, 250, 1, 0);
  }
  const foremost = byX[0]!;
  b.line([foremost.x, 0, dz(foremost.x) + foremost.h * 0.88], [XB + 25, 0, 20], () => ROPE, 250, 1, 0);

  // ---- fore-and-aft sails
  const belly = (amount: number) => (u: number, v: number): P3 => [0, amount * Math.sin(Math.PI * u) * Math.sin(Math.PI * v), 0];
  if (plan.jib) {
    const head: P3 = [foremost.x + 1, 0, dz(foremost.x) + foremost.h * 0.8];
    b.patch([head, head, [XB - 3, 0, 15], [XB + 16, 0, 17.6]], 4, 4, belly(3.5), sailMat(false, 71), b.part());
  }
  if (plan.staysail) {
    const head: P3 = [foremost.x + 1, 0, dz(foremost.x) + foremost.h * 0.55];
    b.patch([head, head, [foremost.x + 7, 0, dz(foremost.x) + 6.5], [XB - 2, 0, 13.5]], 4, 3, belly(3), sailMat(false, 73), b.part());
  }
  if (plan.spanker) {
    const aft = byX[byX.length - 1]!;
    const base = dz(aft.x);
    const throat: P3 = [aft.x - 1, 0, base + aft.h * 0.58];
    const peak: P3 = [aft.x - 18, 0, base + aft.h * 0.58 + 7];
    const clew: P3 = [aft.x - 20, 0, base + 8];
    const tack: P3 = [aft.x - 1, 0, base + 7];
    b.patch([throat, peak, clew, tack], 4, 4, belly(3), sailMat(false, 79), b.part());
    const spar = b.part();
    b.line(throat, [peak[0] - 1, 0, peak[2] + 0.4], woodLine(3, 1), spar, 1);
    b.line(tack, [aft.x - 22, 0, base + 7.5], woodLine(3, 1), spar, 1);
  }

  // ---- a schooner's gaff sails: one behind each mast, the foresail ending short of the mainmast, the mainsail running
  // back towards the stern
  if (plan.gaffs) {
    const fwd = [...plan.masts].sort((a, c) => c.x - a.x);
    fwd.forEach((m, i) => {
      const aftOf = fwd[i + 1];
      const base = dz(m.x);
      const len = aftOf ? m.x - aftOf.x - 3 : 22;
      const throat: P3 = [m.x - 1, 0, base + m.h * 0.62];
      const peak: P3 = [m.x - len * 0.82, 0, base + m.h * 0.62 + 8];
      const clew: P3 = [m.x - len, 0, base + 8];
      const tack: P3 = [m.x - 1, 0, base + 7];
      b.patch([throat, peak, clew, tack], 4, 4, belly(3), sailMat(false, 81 + i * 2), b.part());
      const spar = b.part();
      b.line(throat, [peak[0] - 1, 0, peak[2] + 0.4], woodLine(3, 1), spar, 1);
      b.line(tack, [m.x - len - 2, 0, base + 7.5], woodLine(3, 1), spar, 1);
    });
  }

  // ---- the lateen rig: a long yard slung across the mast, low over the bow and high over the stern, and a big
  // triangular sail under it, cut in cream and the fleet's colour in stripes
  if (plan.lateen && plan.masts.length > 1) {
    for (const [mi, m] of plan.masts.entries()) {
      const base = dz(m.x);
      const tack: P3 = [m.x + 15, 0, base + m.h * 0.45];
      const peak: P3 = [m.x - 19, 0, base + m.h + 9];
      const clew: P3 = [m.x - 11, 0, base + 5];
      b.patch([peak, tack, clew, clew], 5, 5, belly(5), sailMat(false, 91 + mi * 3), b.part());
      const yard = b.part();
      b.line([tack[0] + 1.5, 0, tack[2] - 1], [peak[0] - 1.5, 0, peak[2] + 1], woodLine(3, 1), yard, 2);
    }
  } else if (plan.lateen) {
    const m = plan.masts[0]!;
    const base = dz(m.x);
    const tack: P3 = [XB - 2, 0, dz(XB - 2) + 6];
    const peak: P3 = [-34, 0, base + m.h + 16];
    const clew: P3 = [-24, 0, dz(-24) + 4];
    const striped: Material = (fr: Frag) => {
      const u = fr.a[0]!;
      const v = fr.a[1]!;
      let off = 0;
      if (v < fr.g[1]! * 1.2) off -= 1;
      const band = Math.floor(v * 7) % 2 === 1;
      const r = band ? teamRamp : sailRamp;
      return shadeRamp(r, fr.a[2]! * (0.78 + 0.22 * Math.sin(Math.PI * u)), fr.x, fr.y, 0.9, off);
    };
    b.patch([peak, tack, clew, clew], 6, 6, belly(8), striped, b.part());
    const yard = b.part();
    b.line([tack[0] + 1.5, 0, tack[2] - 1], [peak[0] - 1.5, 0, peak[2] + 1], woodLine(3, 1), yard, 2);
  }

  // ---- a junk's ribbed sails: one on each mast, stiffened by battens
  if (plan.junk) {
    for (const [mi, m] of plan.masts.entries()) {
      const base = dz(m.x);
      const throat: P3 = [m.x + 6, 0, base + m.h * 0.9];
      const peak: P3 = [m.x - 22, 0, base + m.h * 0.9 + 6];
      const clew: P3 = [m.x - 25, 0, base + 9];
      const tack: P3 = [m.x + 6, 0, base + 8];
      b.patch([throat, peak, clew, tack], 4, 6, belly(2), sailMat(false, 101 + mi * 3), b.part());
      const battens = b.part();
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const lerp = (a: P3, c: P3): P3 => [a[0] + (c[0] - a[0]) * t, 0.4, a[2] + (c[2] - a[2]) * t];
        b.line(lerp(tack, throat), lerp(clew, peak), woodLine(1, 0), battens, 1);
      }
    }
  }
  // ---- a steamship's funnels: tall black columns
  for (const fx of look.funnels ?? []) {
    const base = dz(fx);
    b.m.columns.push({ x: fx, z0: base, z1: base + 36, cols: [hex("#1c1c1c"), hex("#2c2c2c"), hex("#101010")], part: b.part() });
    b.m.columns.push({ x: fx, z0: base + 30, z1: base + 33, cols: [hex("#8a1a10"), hex("#a8241a"), hex("#5a100a")], part: b.part() });
  }
  // ---- a galley's oars
  if (look.oars) {
    const oars = b.part();
    for (let i = 0; i < look.oars; i++) {
      const x = -22 + (46 * (i + 0.5)) / look.oars;
      for (const s2 of [1, -1]) b.line([x, s2 * halfWidth(x), railZ(x) - 3], [x - 7, s2 * (halfWidth(x) + 8), 0.5], woodLine(2, 1), oars, 1);
    }
  }

  // ---- lookout extras
  if (look.rigging >= 3) {
    const pal = { k: hex("#2b1a10"), y: ghost ? GHOST_LIGHT : WINDOW_LIT, Y: ghost ? hex("#d8fff7") : hex("#fff4c2") };
    for (const s of [1, -1]) b.sprite([XS + 0.5, s * (halfWidth(XS) - 1.2), sternTop + 0.4], LANTERN_ROWS, pal, b.part(), 0);
  }
  if (look.rigging >= 4) b.sprite([XB - 0.8, 0, dz(XB) - 2.5], FIGURE_ROWS, { g: GOLD, G: hex("#fff0a8") }, b.part(), 0);

  return b.m;
}

// ---------------------------------------------------------------------------------------------
// rasterize + atlas
// ---------------------------------------------------------------------------------------------

function lightAt(n: P3, twoSided: boolean, L: P3) {
  let d = dot(n, L);
  if (twoSided) d = Math.abs(d);
  return Math.min(1, Math.max(0, 0.18 + 0.82 * Math.max(0, d)));
}

export interface ShipRender {
  raster: Raster;
  /** Pivot (hull centre at the waterline) inside the raster. */
  px: number;
  py: number;
  /** Mast tops relative to the pivot. */
  tops: { x: number; y: number }[];
}

/**
 * Rasterizes one heading. `scale` resizes the model (hull ~84 px at 1); `light` defaults to a left/right
 * symmetric front light (for mirrored sailing frames) — moored ships use the island's building light.
 */
export function renderShipRaster(look: LookTiers, team: Team, damaged: boolean, angle: number, opts: { scale?: number; light?: P3 } = {}): ShipRender {
  const sc = opts.scale ?? 1;
  const L = opts.light ? norm(opts.light) : LIGHT;
  const w = Math.ceil(CELL.w * sc) + 8;
  const h = Math.ceil(CELL.h * sc) + 8;
  const px = Math.round(w / 2);
  const py = Math.ceil(CELL.py * sc) + 4;
  // sails face north (away from the camera) at every heading
  const model = buildShip(look, team, damaged, -Math.PI / 2 - angle);
  const r = new Raster(w, h);
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const proj = (p: P3, a?: readonly number[]): Vtx => {
    const x = p[0] * sc;
    const y = p[1] * sc;
    const z = p[2] * sc;
    const wx = x * c - y * s;
    const wy = x * s + y * c;
    return { x: px + wx, y: py + wy * FY - z * FZ, d: wy * FZ + z * FY, a };
  };
  for (const f of model.faces) {
    const v = [0, 1, 2].map((k) => {
      const n = f.n[k]!;
      const I = lightAt([n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]], f.twoSided, L);
      const a = f.a[k]!;
      return proj(f.v[k]!, [a[0] ?? 0, a[1] ?? 0, I]);
    });
    r.tri(v[0]!, v[1]!, v[2]!, f.mat, f.part, f.flags);
  }
  for (const l of model.lines) r.line(proj(l.p0), proj(l.p1), l.color, l.part, l.flags, l.thick);
  for (const col of model.columns) {
    const t = proj([col.x, 0, col.z1]);
    const bt = proj([col.x, 0, col.z0]);
    r.column(t.x, t.y, bt.y, t.d, bt.d, sc < 0.6 ? col.cols.slice(0, 2) : col.cols, col.part);
  }
  for (const sp of model.sprites) {
    const p = proj(sp.p);
    r.sprite(p.x, p.y, p.d, sp.rows, sp.pal, sp.part, FY / FZ, sp.flags);
  }
  r.innerOutline(INK, 1.6);
  r.foam(FOAM);
  r.outerOutline(INK);
  const tops = model.tops.map((p) => {
    const v = proj(p);
    return { x: v.x - px, y: v.y - py };
  });
  return { raster: r, px, py, tops };
}

/** Number of masts (= flags) for a look. */
export const mastCount = (look: LookTiers) => rigPlan(look).masts.length;

export type ShipArt = "dinghy" | "xebec" | "sloop" | "galley" | "brigantine" | "junk" | "galleon" | "corsair" | "ghost" | "wargalleon" | "manowar" | "leviathan";

/** How each class looks on the island: model scale and two visual tiers (base, upgraded). */
export const SHIP_ART: Record<ShipArt, { scale: number; team: Team; tiers: [LookTiers, LookTiers] }> = {
  // (the panels draw these two at twice the size)
  dinghy: {
    scale: 0.47,
    team: "PLAYER",
    tiers: [
      { hull: 1, sails: 1, cannons: 1, rigging: 1, guns: 4 },
      { hull: 2, sails: 1, cannons: 1, rigging: 3, guns: 4 },
    ],
  },
  xebec: {
    scale: 0.52,
    team: "PLAYER",
    tiers: [
      { hull: 1, sails: 1, cannons: 1, rigging: 2, rig: "xebec", guns: 5, paint: { side: ["#0c1a10", "#14281a", "#1f4a2c", "#2b5f3a", "#3c774c"], wale: "#a8302a", sails: ["#7c7a74", "#a9a69e", "#d1cfc6", "#ecebe4", "#fdfcf8"] } },
      { hull: 2, sails: 1, cannons: 1, rigging: 3, rig: "xebec", guns: 5, paint: { side: ["#0c1a10", "#14281a", "#1f4a2c", "#2b5f3a", "#3c774c"], wale: "#a8302a", sails: ["#7c7a74", "#a9a69e", "#d1cfc6", "#ecebe4", "#fdfcf8"] } },
    ],
  },
  sloop: {
    scale: 0.58,
    team: "PLAYER",
    tiers: [
      { hull: 2, sails: 1, cannons: 2, rigging: 2, rig: "schooner", guns: 6 },
      { hull: 2, sails: 1, cannons: 2, rigging: 3, rig: "schooner", guns: 6 },
    ],
  },
  galley: {
    scale: 0.74,
    team: "PLAYER",
    tiers: [
      { hull: 2, sails: 2, cannons: 2, rigging: 2, guns: 5, oars: 9, paint: { side: ["#120c08", "#1f150e", "#2a1d14", "#3a2a1c", "#4d3826"], wale: "#8a2a1e", sails: ["#6b5a3a", "#8f7a52", "#b39c6c", "#cdb889", "#e2d2a8"] } },
      { hull: 2, sails: 2, cannons: 2, rigging: 3, guns: 5, oars: 9, paint: { side: ["#120c08", "#1f150e", "#2a1d14", "#3a2a1c", "#4d3826"], wale: "#8a2a1e", sails: ["#6b5a3a", "#8f7a52", "#b39c6c", "#cdb889", "#e2d2a8"] } },
    ],
  },
  brigantine: {
    scale: 0.84,
    team: "PLAYER",
    tiers: [
      { hull: 2, sails: 2, cannons: 2, rigging: 2 },
      { hull: 3, sails: 3, cannons: 3, rigging: 3 },
    ],
  },
  junk: {
    scale: 0.95,
    team: "PLAYER",
    tiers: [
      { hull: 3, sails: 1, cannons: 2, rigging: 3, rig: "junk", guns: 7, paint: { side: ["#120a06", "#1f130b", "#2b1a10", "#3d2414", "#52321c"], wale: "#9a2a1c", sails: ["#3a1408", "#5c2210", "#7e3118", "#9c4026", "#b9583a"] } },
      { hull: 3, sails: 1, cannons: 3, rigging: 4, rig: "junk", guns: 7, paint: { side: ["#120a06", "#1f130b", "#2b1a10", "#3d2414", "#52321c"], wale: "#9a2a1c", sails: ["#3a1408", "#5c2210", "#7e3118", "#9c4026", "#b9583a"] } },
    ],
  },
  galleon: {
    scale: 1.06,
    team: "PLAYER",
    tiers: [
      { hull: 3, sails: 4, cannons: 3, rigging: 3 },
      { hull: 4, sails: 4, cannons: 4, rigging: 4 },
    ],
  },
  corsair: {
    scale: 1.08,
    team: "PLAYER",
    tiers: [
      { hull: 3, sails: 1, cannons: 3, rigging: 3, rig: "tern", guns: 9, paint: { side: ["#140a08", "#1f100c", "#2a1714", "#3a221c", "#4e3026"], wale: "#d8cfb4", sails: ["#5e5a4e", "#807a6a", "#a29b88", "#bdb6a2", "#d4cebc"] } },
      { hull: 3, sails: 1, cannons: 4, rigging: 4, rig: "tern", guns: 9, paint: { side: ["#140a08", "#1f100c", "#2a1714", "#3a221c", "#4e3026"], wale: "#d8cfb4", sails: ["#5e5a4e", "#807a6a", "#a29b88", "#bdb6a2", "#d4cebc"] } },
    ],
  },
  ghost: {
    scale: 1.1,
    team: "GHOST",
    tiers: [
      { hull: 4, sails: 4, cannons: 3, rigging: 3 },
      { hull: 4, sails: 4, cannons: 4, rigging: 4 },
    ],
  },
  wargalleon: {
    scale: 1.17,
    team: "PLAYER",
    tiers: [
      { hull: 4, sails: 4, cannons: 4, rigging: 4, guns: 8, paint: { side: ["#3a0d0a", "#5a1712", "#7a2018", "#9a2c20", "#b8402c"], wale: "#d4a13e", sails: ["#7c7a74", "#a9a69e", "#d1cfc6", "#ecebe4", "#fdfcf8"] } },
      { hull: 4, sails: 4, cannons: 4, rigging: 4, guns: 8, paint: { side: ["#3a0d0a", "#5a1712", "#7a2018", "#9a2c20", "#b8402c"], wale: "#d4a13e", sails: ["#7c7a74", "#a9a69e", "#d1cfc6", "#ecebe4", "#fdfcf8"] } },
    ],
  },
  leviathan: {
    scale: 1.32,
    team: "PLAYER",
    tiers: [
      { hull: 4, sails: 4, cannons: 4, rigging: 4, guns: 10, funnels: [8, -4], paint: { side: ["#08080a", "#0e0e10", "#161618", "#202023", "#2c2c30"], wale: "#7a160e", sails: ["#121214", "#1c1c1f", "#28282c", "#36363b", "#48484e"] } },
      { hull: 4, sails: 4, cannons: 4, rigging: 4, guns: 10, funnels: [8, -4], paint: { side: ["#08080a", "#0e0e10", "#161618", "#202023", "#2c2c30"], wale: "#7a160e", sails: ["#121214", "#1c1c1f", "#28282c", "#36363b", "#48484e"] } },
    ],
  },
  manowar: {
    scale: 1.24,
    team: "ROYAL",
    tiers: [
      { hull: 4, sails: 4, cannons: 4, rigging: 4 },
      { hull: 4, sails: 4, cannons: 4, rigging: 4 },
    ],
  },
};

export function renderShipClass(art: ShipArt, tier: 0 | 1, angle: number, light?: P3): ShipRender {
  const def = SHIP_ART[art];
  return renderShipRaster(def.tiers[tier], def.team, art === "ghost", angle, { scale: def.scale, light });
}
