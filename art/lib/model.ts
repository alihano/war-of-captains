/**
 * A small 3D modelling kit for pixel-art props and buildings: flat/smooth faces with per-corner [u, v]
 * attributes (face-local art px, for planks, bricks, windows), boxes, gable and hip roofs, lines, upright
 * columns and billboards — rasterized in the three-quarter view by `raster.ts`.
 * Axes: +x east, +y south (towards the camera), +z up. Units: art pixels.
 */
import { CASTER, Raster, type Frag, type Material, type Vtx } from "./raster";

export type P3 = readonly [number, number, number];

export const FY = 0.8;
export const FZ = 0.86;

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
export interface Column {
  x: number;
  y: number;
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

const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function norm(a: P3, fallback: P3 = [0, 0, 1]): P3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-9 ? fallback : [a[0] / l, a[1] / l, a[2] / l];
}

export class Model {
  readonly faces: Face[] = [];
  readonly lines: Line[] = [];
  readonly columns: Column[] = [];
  readonly sprites: Billboard[] = [];
  private nextPart = 1;

  part() {
    return this.nextPart++;
  }

  tri(v: [P3, P3, P3], n: [P3, P3, P3], a: [readonly number[], readonly number[], readonly number[]], mat: Material, part: number, flags = CASTER, twoSided = false) {
    this.faces.push({ v, n, a, mat, part, flags, twoSided });
  }

  /** Flat quad p0→p3 with per-corner [u, v]; the normal is turned to face `out`. */
  quad(p0: P3, p1: P3, p2: P3, p3: P3, uv: readonly (readonly number[])[], mat: Material, part: number, out: P3, flags = CASTER) {
    let n = norm(cross(sub(p1, p0), sub(p3, p0)), norm(cross(sub(p2, p1), sub(p0, p1)), norm(out)));
    if (dot(n, out) < 0) n = [-n[0], -n[1], -n[2]];
    const [a0 = [], a1 = [], a2 = [], a3 = []] = uv;
    this.tri([p0, p1, p2], [n, n, n], [a0, a1, a2], mat, part, flags);
    this.tri([p0, p2, p3], [n, n, n], [a0, a2, a3], mat, part, flags);
  }

  /**
   * Axis-aligned box [x0..x1] × [y0..y1] × [z0..z1]. Wall attributes are [u along the wall, v height above z0];
   * the top gets [x, y]. `mats` may give one material for all faces or per face.
   */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mats: Material | Partial<Record<"top" | "south" | "north" | "east" | "west", Material>>, part: number, flags = CASTER) {
    const m = (k: "top" | "south" | "north" | "east" | "west") => (typeof mats === "function" ? mats : (mats[k] ?? mats.south!));
    const h = z1 - z0;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], m("top"), part, [0, 0, 1], flags);
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [[0, 0], [x1 - x0, 0], [x1 - x0, h], [0, h]], m("south"), part, [0, 1, 0], flags);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [[0, 0], [x1 - x0, 0], [x1 - x0, h], [0, h]], m("north"), part, [0, -1, 0], flags);
    this.quad([x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [[0, 0], [y1 - y0, 0], [y1 - y0, h], [0, h]], m("east"), part, [1, 0, 0], flags);
    this.quad([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [[0, 0], [y1 - y0, 0], [y1 - y0, h], [0, h]], m("west"), part, [-1, 0, 0], flags);
  }

  /**
   * Gable roof over [x0..x1] × [y0..y1], eaves at `zEave`, ridge along x at `zRidge` (overhang included in the
   * extents). Slopes get [u along the ridge, v down-slope distance]; gable ends get the wall material.
   */
  gableX(x0: number, y0: number, x1: number, y1: number, zEave: number, zRidge: number, roof: Material, gable: Material, part: number, gablePart = part) {
    const yr = (y0 + y1) / 2;
    const slope = Math.hypot(yr - y0, zRidge - zEave);
    const L = x1 - x0;
    this.quad([x0, yr, zRidge], [x1, yr, zRidge], [x1, y1, zEave], [x0, y1, zEave], [[0, 0], [L, 0], [L, slope], [0, slope]], roof, part, [0, 1, 1]);
    this.quad([x1, yr, zRidge], [x0, yr, zRidge], [x0, y0, zEave], [x1, y0, zEave], [[0, 0], [L, 0], [L, slope], [0, slope]], roof, part, [0, -1, 1]);
    for (const [x, out] of [
      [x0, -1],
      [x1, 1],
    ] as const) {
      const up: P3 = [out, 0, 0];
      this.tri([[x, y0, zEave], [x, y1, zEave], [x, yr, zRidge]], [up, up, up], [[0, 0], [y1 - y0, 0], [(y1 - y0) / 2, zRidge - zEave]], gable, gablePart);
    }
  }

  /** Gable roof with the ridge along y (gables face south and north). */
  gableY(x0: number, y0: number, x1: number, y1: number, zEave: number, zRidge: number, roof: Material, gable: Material, part: number, gablePart = part) {
    const xr = (x0 + x1) / 2;
    const slope = Math.hypot(xr - x0, zRidge - zEave);
    const L = y1 - y0;
    this.quad([xr, y0, zRidge], [xr, y1, zRidge], [x1, y1, zEave], [x1, y0, zEave], [[0, 0], [L, 0], [L, slope], [0, slope]], roof, part, [1, 0, 1]);
    this.quad([xr, y1, zRidge], [xr, y0, zRidge], [x0, y0, zEave], [x0, y1, zEave], [[0, 0], [L, 0], [L, slope], [0, slope]], roof, part, [-1, 0, 1]);
    for (const [y, out] of [
      [y0, -1],
      [y1, 1],
    ] as const) {
      const n: P3 = [0, out, 0];
      this.tri([[x0, y, zEave], [x1, y, zEave], [xr, y, zRidge]], [n, n, n], [[0, 0], [x1 - x0, 0], [(x1 - x0) / 2, zRidge - zEave]], gable, gablePart);
    }
  }

  /** Hip roof (four slopes) — used for towers. */
  hip(x0: number, y0: number, x1: number, y1: number, zEave: number, zApex: number, roof: Material, part: number) {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const apex: P3 = [cx, cy, zApex];
    const corners: P3[] = [
      [x0, y1, zEave],
      [x1, y1, zEave],
      [x1, y0, zEave],
      [x0, y0, zEave],
    ];
    for (let i = 0; i < 4; i++) {
      const a = corners[i]!;
      const b = corners[(i + 1) % 4]!;
      const n = norm(cross(sub(b, a), sub(apex, a)));
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const slope = Math.hypot((a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy, zApex - zEave);
      this.tri([a, b, apex], [n, n, n], [[0, slope], [len, slope], [len / 2, 0]], roof, part);
    }
  }

  line(p0: P3, p1: P3, color: (t: number, k: number) => number, part: number, thick = 1, flags = CASTER) {
    this.lines.push({ p0, p1, color, thick, part, flags });
  }

  column(x: number, y: number, z0: number, z1: number, cols: number[], part: number) {
    this.columns.push({ x, y, z0, z1, cols, part });
  }

  sprite(p: P3, rows: readonly string[], pal: Readonly<Record<string, number>>, part: number, flags = CASTER) {
    this.sprites.push({ p, rows, pal, part, flags });
  }
}

export interface RenderOptions {
  /** Raster size and the anchor (ground origin) inside it. */
  w: number;
  h: number;
  px: number;
  py: number;
  /** Rotation of the model about z (radians). */
  yaw?: number;
  /** Direction towards the light (world space). */
  light?: P3;
  ambient?: number;
  ink: number;
  /** Depth gap for inner contour lines. */
  contourGap?: number;
  outline?: boolean;
  foam?: number | null;
}

/** Default building light: from the upper left and slightly in front (docs/ART_BIBLE.md §3). */
export const BUILDING_LIGHT: P3 = norm([-0.55, 0.3, 0.78]);

export function renderModel(m: Model, o: RenderOptions): Raster {
  const r = new Raster(o.w, o.h);
  const yaw = o.yaw ?? 0;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const L = o.light ?? BUILDING_LIGHT;
  const amb = o.ambient ?? 0.22;
  const proj = (p: P3, a?: readonly number[]): Vtx => {
    const wx = p[0] * c - p[1] * s;
    const wy = p[0] * s + p[1] * c;
    return { x: o.px + wx, y: o.py + wy * FY - p[2] * FZ, d: wy * FZ + p[2] * FY, a };
  };
  for (const f of m.faces) {
    const v = [0, 1, 2].map((k) => {
      const n = f.n[k]!;
      const nw: P3 = [n[0] * c - n[1] * s, n[0] * s + n[1] * c, n[2]];
      let d = dot(nw, L);
      if (f.twoSided) d = Math.abs(d);
      const I = Math.min(1, Math.max(0, amb + (1 - amb) * Math.max(0, d)));
      const a = f.a[k]!;
      return proj(f.v[k]!, [a[0] ?? 0, a[1] ?? 0, I]);
    });
    r.tri(v[0]!, v[1]!, v[2]!, f.mat, f.part, f.flags);
  }
  for (const l of m.lines) r.line(proj(l.p0), proj(l.p1), l.color, l.part, l.flags, l.thick);
  for (const col of m.columns) {
    const t = proj([col.x, col.y, col.z1]);
    const b = proj([col.x, col.y, col.z0]);
    r.column(t.x, t.y, b.y, t.d, b.d, col.cols, col.part);
  }
  for (const sp of m.sprites) {
    const p = proj(sp.p);
    r.sprite(p.x, p.y, p.d, sp.rows, sp.pal, sp.part, FY / FZ, sp.flags);
  }
  r.innerOutline(o.ink, o.contourGap ?? 1.6);
  if (o.foam !== undefined && o.foam !== null) r.foam(o.foam);
  if (o.outline !== false) r.outerOutline(o.ink);
  return r;
}

export type { Frag, Material };
