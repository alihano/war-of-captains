/**
 * Detailed procedural buildings: cut-stone masonry (per-block colours), shingled tile roofs, half-timbered upper floors,
 * shuttered windows with flower boxes, studded doors with lanterns, towers, the keep, the captain's manor, a tavern,
 * a Marketplace hall, a well, a lantern-lit pier and a working shipyard.
 * Builders return geometry plus flag anchors (the scene hangs animated flags there). Models stand on y = 0, face +z.
 */
import * as THREE from "three";
import { barrel, between, col, crate, Kit, mat, ropeCoil, shade, stump, type PaintFn } from "./models";
import { noise3, rng } from "./noise";

export interface Built {
  geometry: THREE.BufferGeometry;
  /** Tops of flag poles, in model space. */
  flags: THREE.Vector3[];
  /** Effect anchors (model space): chimney tops, treasure to sparkle over, fires. */
  smokes: THREE.Vector3[];
  sparkles: THREE.Vector3[];
  fires: THREE.Vector3[];
}

/** Kit that also tracks flag-pole tops through placements. */
export class BKit extends Kit {
  flags: THREE.Vector3[] = [];
  smokes: THREE.Vector3[] = [];
  sparkles: THREE.Vector3[] = [];
  fires: THREE.Vector3[] = [];

  flagPole(x: number, y: number, z: number, h = 2.6) {
    this.add(new THREE.CylinderGeometry(0.05, 0.065, h, 6), "#3e2a1a", mat(x, y + h / 2, z));
    this.add(new THREE.SphereGeometry(0.09, 6, 4), GOLD, mat(x, y + h + 0.05, z));
    this.flags.push(new THREE.Vector3(x, y + h - 0.08, z));
    return this;
  }

  placeBuilt(b: Built, m: THREE.Matrix4) {
    this.place(b.geometry, m);
    for (const key of ["flags", "smokes", "sparkles", "fires"] as const) for (const f of b[key]) this[key].push(f.clone().applyMatrix4(m));
    return this;
  }

  done(): Built {
    return { geometry: this.build(), flags: this.flags, smokes: this.smokes, sparkles: this.sparkles, fires: this.fires };
  }
}

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const BEAM = "#4b301c";
const IRON = "#34373c";
const GOLD = "#dcaa3f";
const STONE = "#c2b195";
const STONE_DARK = "#9a8b76";
const WOOD = "#9b6b3e";

// ---- surface paints --------------------------------------------------------------------------

/** Running-bond cut stone: each block gets its own tone (use with perFace on segmented boxes). */
export function masonry(base: string, rowH = 0.42, colW = 0.7, seed = 3): PaintFn {
  const b = col(base);
  return (p, n, out) => {
    const row = Math.floor(p.y / rowH + 1e-3);
    const horiz = Math.abs(n.y) > 0.8 ? p.x + p.z * 1.7 : Math.abs(n.x) > Math.abs(n.z) ? p.z : p.x;
    const c = Math.floor(horiz / colW + (row & 1) * 0.5);
    out.copy(b).multiplyScalar(0.78 + noise3(row * 3, c * 5, 0, seed) * 0.36);
  };
}

function ringMasonry(base: string, radius: number, rowH = 0.42, colW = 0.7, seed = 4): PaintFn {
  const b = col(base);
  return (p, n, out) => {
    const row = Math.floor(p.y / rowH + 1e-3);
    const c = Math.abs(n.y) > 0.8 ? Math.floor(p.x / colW) : Math.floor((Math.atan2(p.z, p.x) * radius) / colW + (row & 1) * 0.5);
    out.copy(b).multiplyScalar(0.78 + noise3(row * 3, c * 5, 0, seed) * 0.36);
  };
}

function plaster(base: string): PaintFn {
  const b = col(base);
  return (p, _n, out) => {
    const stain = noise3(p.x * 0.9, p.y * 0.9, p.z * 0.9, 17);
    out.copy(b).multiplyScalar(0.9 + stain * 0.14 - Math.max(0, 1.0 - p.y) * 0.12);
  };
}

const segBox = (w: number, h: number, d: number, size = 0.75) => new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / size)), Math.max(1, Math.round(h / size)), Math.max(1, Math.round(d / size)));

function stoneBox(k: Kit, w: number, h: number, d: number, m: THREE.Matrix4, base = STONE, seed = 1) {
  k.add(new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 0.7)), Math.max(1, Math.round(h / 0.42)), Math.max(1, Math.round(d / 0.7))), masonry(base), m, 0.03, seed, true);
}

// ---- building parts --------------------------------------------------------------------------

// ---- the Sea Battle's forts: a Spanish colonial fort of
// coral stone — battered curtain walls under a rounded cordon, a parapet cut with embrasures and guns run out, arrowhead
// bastions with a stone sentry box (garita) at each point, a flat-roofed barracks and a square watchtower inside. ----------
const CORAL = "#bfae8c";
const rngOf = (seed: number) => {
  let x = (seed * 9301 + 49297) % 233280;
  return () => {
    x = (x * 9301 + 49297) % 233280;
    return x / 233280;
  };
};
const CORAL_DARK = "#9d8d70";
const GUN_IRON = "#2b2d30";

/** A box whose outer face (+z) leans in by `lean` m from foot to top: a battered wall. */
function batteredBox(w: number, h: number, d: number, lean: number) {
  const g = new THREE.BoxGeometry(w, h, d, Math.max(1, Math.round(w / 0.7)), Math.max(1, Math.round(h / 0.42)), Math.max(1, Math.round(d / 0.7)));
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) + h / 2;
    if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) - lean * (y / h));
  }
  g.computeVertexNormals();
  return g;
}

/** A gun run out through an embrasure, on its carriage, pointing +z. */
function fortGun(k: Kit, x: number, y: number, z: number, yaw = 0) {
  const m = new THREE.Matrix4().makeRotationY(yaw);
  const at = (lx: number, ly: number, lz: number) => new THREE.Vector3(lx, ly, lz).applyMatrix4(m).add(new THREE.Vector3(x, y, z));
  const c = at(0, 0.25, -0.6);
  k.add(new THREE.BoxGeometry(0.9, 0.5, 1.4), BEAM, new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
  const b = at(0, 0.62, 0.1);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0, "YXZ"));
  k.add(new THREE.CylinderGeometry(0.17, 0.24, 2.2, 8), GUN_IRON, new THREE.Matrix4().compose(b, q, new THREE.Vector3(1, 1, 1)));
}

/**
 * A stretch of curtain wall, `len` long along x, its outer face to +z: battered coral stone `h` high under a rounded
 * cordon, a walkway, and a parapet along the outer edge cut with embrasures, a gun run out in every other one. Base y 0.
 */
export function curtainWall(seed: number, len: number, h: number, thick: number): Built {
  const k = new BKit();
  const body = h - 1.2;
  k.add(batteredBox(len, body, thick, 1.1), masonry(CORAL), mat(0, body / 2, 0), 0.03, seed, true);
  // the cordon: a rounded moulding along the top of the scarp
  k.add(new THREE.CylinderGeometry(0.28, 0.28, len, 8), CORAL_DARK, mat(0, body - 0.15, thick / 2 - 1.05, 0, 0, Math.PI / 2));
  // the walkway's paving, and the parapet: merlons with embrasures between
  k.add(new THREE.BoxGeometry(len, 0.12, thick - 1.4), "#a89878", mat(0, body + 0.06, -0.55));
  const bay = 3.4;
  const n = Math.max(2, Math.floor(len / bay));
  const step = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + step * (i + 0.5);
    k.add(new THREE.BoxGeometry(step - 1.1, 1.2, 1.1), masonry(CORAL), mat(x, body + 0.6, thick / 2 - 1.6), 0.03, seed + i, true);
    if (i < n - 1 && i % 2 === 0) fortGun(k, x + step / 2, body, thick / 2 - 2.3);
  }
  return k.done();
}

/**
 * The same stretch of wall with a breach blown in it:
 * a ragged gap in the middle a third of its length, the broken ends stepping down, a slope of rubble spilling out of it.
 */
export function breachedWall(seed: number, len: number, h: number, thick: number): Built {
  const k = new BKit();
  const body = h - 1.2;
  const gap = len * 0.32;
  const side = (len - gap) / 2;
  const r = rngOf(seed);
  for (const sx of [-1, 1]) {
    const cx = sx * (gap / 2 + side / 2);
    k.add(batteredBox(side, body, thick, 1.1), masonry(CORAL), mat(cx, body / 2, 0), 0.03, seed + sx, true);
    k.add(new THREE.CylinderGeometry(0.28, 0.28, side, 8), CORAL_DARK, mat(cx, body - 0.15, thick / 2 - 1.05, 0, 0, Math.PI / 2));
    // the broken end: steps of shattered masonry going down into the gap
    for (let i = 0; i < 3; i++) {
      const w = 1.4 + r() * 0.8;
      const hh = body * (0.78 - i * 0.24) * (0.85 + r() * 0.3);
      k.add(batteredBox(w, hh, thick * (0.9 - i * 0.12), 0.9), masonry(CORAL_DARK), mat(sx * (gap / 2 - w / 2 - i * 1.3 + 1.4), hh / 2, (r() - 0.5) * 0.6), 0.05, seed + 10 + i + sx * 5, true);
    }
    // the parapet survives on the far half of each side
    const n = Math.max(1, Math.floor(side / 3.4));
    for (let i = 0; i < n; i++) {
      const x = sx * (len / 2 - (side / n) * (i + 0.5));
      if (Math.abs(x) < gap / 2 + 2.5) continue;
      k.add(new THREE.BoxGeometry(side / n - 1.1, 1.2, 1.1), masonry(CORAL), mat(x, body + 0.6, thick / 2 - 1.6), 0.03, seed + 20 + i, true);
    }
  }
  // the rubble: blocks and broken stone heaped in the gap and spilling out of it
  for (let i = 0; i < 26; i++) {
    const x = (r() - 0.5) * gap * 1.05;
    const out = r();
    const z = -thick / 2 + out * (thick + 4.5);
    const y = Math.max(0.2, (1 - Math.abs(x) / (gap * 0.6)) * (2.6 - out * 1.8)) * r();
    const sz = 0.5 + r() * 1.1;
    k.add(new THREE.DodecahedronGeometry(sz, 0), r() < 0.5 ? CORAL : CORAL_DARK, mat(x, y, z, r() * 3, r() * 3, r() * 3, 1, 0.7 + r() * 0.5, 1), 0.08, seed + 40 + i);
  }
  for (let i = 0; i < 5; i++) k.add(new THREE.BoxGeometry(1.2 + r(), 0.7, 0.9), masonry(CORAL), mat((r() - 0.5) * gap, 0.35, thick / 2 + 1 + r() * 3, 0, r() * 3, 0), 0.05, seed + 70 + i, true);
  return k.done();
}

/**
 * A bastion: an arrowhead of battered stone pointing out along +z from the corner (origin), its two faces and flanks
 * under a parapet with guns, and a garita — a round stone sentry box with a domed cap — at its point.
 */
export function bastion(seed: number, h: number): Built {
  const k = new BKit();
  const body = h - 1.2;
  // plan: the gorge on the corner, flanks out to the faces, the point outward (+z)
  const pts: [number, number][] = [
    [-5.5, -4],
    [5.5, -4],
    [6.5, 3],
    [0, 10],
    [-6.5, 3],
  ];
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: body, bevelEnabled: false, steps: Math.max(1, Math.round(body / 0.42)) });
  g.rotateX(-Math.PI / 2);
  // battered: the walls lean in a little towards the top
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const sc = 1 - 0.1 * (y / body);
    p.setX(i, p.getX(i) * sc);
    p.setZ(i, (p.getZ(i) - 2) * sc + 2);
  }
  g.computeVertexNormals();
  k.add(g, masonry(CORAL), undefined, 0.03, seed, true);
  // the parapet along the faces and flanks, with guns between
  const edges: [[number, number], [number, number]][] = [
    [pts[1]!, pts[2]!],
    [pts[2]!, pts[3]!],
    [pts[3]!, pts[4]!],
    [pts[4]!, pts[0]!],
  ];
  edges.forEach(([[x1, z1], [x2, z2]], ei) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const ang = Math.atan2(x2 - x1, z2 - z1);
    // inward normal (towards the bastion's middle), to set the parapet just inside the edge
    const mx = (x1 + x2) / 2;
    const mz = (z1 + z2) / 2;
    const nx = -mx;
    const nz = 2 - mz;
    const nl = Math.hypot(nx, nz) || 1;
    const segs = Math.max(2, Math.round(len / 3.2));
    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs;
      const x = (x1 + (x2 - x1) * t) * 0.9 + (nx / nl) * 0.4;
      const z = ((z1 + (z2 - z1) * t - 2) * 0.9 + 2) + (nz / nl) * 0.4;
      k.add(new THREE.BoxGeometry(1.0, 1.2, (len / segs) * 0.62), masonry(CORAL), mat(x, body + 0.6, z, 0, ang, 0), 0.03, seed + ei * 9 + i, true);
      if (i < segs - 1 && (ei === 1 || ei === 2)) {
        const t2 = (i + 1) / segs;
        const gx = (x1 + (x2 - x1) * t2) * 0.9 + (nx / nl) * 1.4;
        const gz = ((z1 + (z2 - z1) * t2 - 2) * 0.9 + 2) + (nz / nl) * 1.4;
        fortGun(k, gx, body, gz, Math.atan2(-nx, -nz));
      }
    }
  });
  k.add(new THREE.BoxGeometry(10, 0.12, 8), "#a89878", mat(0, body + 0.06, 1.5));
  // the garita at the point
  const gz = 10 * 0.9 + 2 * 0.1 - 0.6;
  k.add(new THREE.CylinderGeometry(0.75, 0.6, 0.6, 12), CORAL_DARK, mat(0, body + 0.1, gz));
  k.add(new THREE.CylinderGeometry(0.72, 0.72, 1.9, 12), masonry(CORAL), mat(0, body + 1.35, gz), 0.03, seed + 77, true);
  k.add(new THREE.BoxGeometry(0.22, 0.5, 0.2), "#3a3128", mat(0, body + 1.6, gz + 0.66));
  k.add(new THREE.SphereGeometry(0.82, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), CORAL_DARK, mat(0, body + 2.3, gz));
  k.add(new THREE.SphereGeometry(0.16, 6, 4), CORAL_DARK, mat(0, body + 3.15, gz));
  return k.done();
}

/**
 * Inside the walls: a square stone watchtower (crenellated, flat-topped; the flagstaff stands on it) at the origin and a
 * long two-storey barracks of plastered stone with a flat terrace roof beside it.
 */
export function fortKeep(seed: number): Built {
  const k = new BKit();
  // the watchtower
  k.add(new THREE.BoxGeometry(4.4, 10, 4.4, 6, 24, 6), masonry(CORAL), mat(0, 5, 0), 0.03, seed, true);
  k.add(new THREE.BoxGeometry(4.9, 0.35, 4.9), CORAL_DARK, mat(0, 10.1, 0));
  for (const [x, z] of [[-1.9, -1.9], [0, -1.9], [1.9, -1.9], [1.9, 0], [1.9, 1.9], [0, 1.9], [-1.9, 1.9], [-1.9, 0]] as [number, number][]) k.add(new THREE.BoxGeometry(0.9, 0.9, 0.9), masonry(CORAL), mat(x, 10.7, z), 0.03, seed + x * 3 + z, true);
  for (const y of [3.2, 6.8]) for (const [x, z, r] of [[0, 2.22, 0], [0, -2.22, 0], [2.22, 0, Math.PI / 2], [-2.22, 0, Math.PI / 2]] as [number, number, number][]) k.add(new THREE.BoxGeometry(0.45, 0.9, 0.08), "#2a241e", mat(x, y, z, 0, r, 0));
  k.add(new THREE.BoxGeometry(1.2, 2.1, 0.1), BEAM, mat(0, 1.05, 2.23));
  // the barracks
  const bw = 15;
  const bd = 6;
  const bh = 5.6;
  const bx = -bw / 2 - 3.5;
  k.add(new THREE.BoxGeometry(bw, bh, bd, 20, 8, 8), plaster("#e9dfca"), mat(bx, bh / 2, 0), 0.02, seed + 1);
  k.add(new THREE.BoxGeometry(bw + 0.4, 0.4, bd + 0.4), CORAL_DARK, mat(bx, bh + 0.2, 0));
  for (let i = 0; i < 9; i++) k.add(new THREE.BoxGeometry(bw / 9 - 0.5, 0.55, 0.3), "#d9cdb3", mat(bx - bw / 2 + (bw / 9) * (i + 0.5), bh + 0.65, bd / 2));
  k.add(new THREE.BoxGeometry(bw, 0.35, bd), CORAL_DARK, mat(bx, 0.17, 0));
  for (let i = 0; i < 6; i++) {
    const x = bx - bw / 2 + (bw / 6) * (i + 0.5);
    // arched doors below, shuttered windows above, on the courtyard side (+z)
    k.add(new THREE.BoxGeometry(1.1, 2.0, 0.1), i % 2 ? BEAM : "#5a3f28", mat(x, 1.0, bd / 2 + 0.03));
    k.add(new THREE.CylinderGeometry(0.55, 0.55, 0.1, 10, 1, false, 0, Math.PI), "#5a3f28", mat(x, 2.0, bd / 2 + 0.03, Math.PI / 2, 0, 0));
    k.add(new THREE.BoxGeometry(0.9, 1.0, 0.1), "#4a5a46", mat(x, 4.0, bd / 2 + 0.03));
  }
  return k.done();
}

function prism(len: number, depth: number, rise: number) {
  const shape = new THREE.Shape([new THREE.Vector2(-depth / 2, 0), new THREE.Vector2(depth / 2, 0), new THREE.Vector2(0, rise)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  g.translate(0, 0, -len / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Gable roof (ridge along x) covered in overlapping rows of tiles, on a plaster gable core. */
function tiledRoof(k: Kit, w: number, d: number, rise: number, ov: number, color: string, gable: string, y0: number, seed: number) {
  const r = rng(seed);
  const half = d / 2 + ov;
  const slope = Math.hypot(half, rise);
  const a = Math.atan2(rise, half);
  const rows = Math.max(4, Math.round(slope / 0.3));
  const rowLen = slope / rows;
  const len = w + ov * 2;
  const segs = Math.max(2, Math.round(len / 0.85));
  k.add(prism(w - 0.02, d - 0.02, rise * 0.97), plaster(gable), mat(0, y0, 0), 0.03, seed);
  for (const side of [-1, 1])
    for (let i = 0; i < rows; i++) {
      const u = (i + 0.5) * rowLen;
      const zc = side * (half - u * Math.cos(a));
      const yc = y0 + u * Math.sin(a) + 0.05 - i * 0.004;
      const tone = 0.8 + (i % 2) * 0.14;
      for (let s = 0; s < segs; s++) {
        const x = -len / 2 + (s + 0.5) * (len / segs);
        k.add(new THREE.BoxGeometry(len / segs - 0.03, 0.08, rowLen * 1.32), col(color).multiplyScalar(tone * (0.9 + r() * 0.18)), mat(x, yc, zc, side * a, 0, 0), 0);
      }
    }
  k.add(new THREE.CylinderGeometry(0.13, 0.13, len + 0.12, 6), shade(color, 0.68), mat(0, y0 + rise + 0.05, 0, 0, 0, Math.PI / 2));
  // bargeboards on the gable ends
  for (const sx of [-1, 1])
    for (const side of [-1, 1]) k.add(new THREE.BoxGeometry(0.1, 0.16, slope + 0.1), BEAM, mat((sx * len) / 2, y0 + rise / 2 + 0.02, (side * half) / 2, side * a, 0, 0));
}

/** Half-timbering on one face. `nx`: face normal along ±x (else ±z); spans `span` at distance `offset` from centre. */
function timberFace(k: Kit, span: number, h: number, y0: number, offset: number, nx: boolean, sign: 1 | -1, seed: number) {
  const t = 0.11;
  const place = (along: number, y: number, w: number, hh: number, rot = 0) =>
    k.add(new THREE.BoxGeometry(w, hh, t), BEAM, nx ? mat(sign * (offset + 0.04), y, along, 0, Math.PI / 2, rot) : mat(along, y, sign * (offset + 0.04), 0, 0, rot), 0.08, seed);
  const bays = Math.max(2, Math.round(span / 0.95));
  const bw = span / bays;
  for (let i = 0; i <= bays; i++) place(-span / 2 + i * bw, y0 + h / 2, t, h);
  place(0, y0 + 0.06, span + t, t);
  place(0, y0 + h - 0.06, span + t, t);
  for (let i = 0; i < bays; i++) {
    if ((i + seed) % 3 === 1) continue;
    const cx = -span / 2 + (i + 0.5) * bw;
    const len = Math.hypot(bw, h * 0.42);
    place(cx, y0 + h * 0.24, len, t * 0.8, Math.atan2(h * 0.42, bw) * ((i + seed) % 2 ? 1 : -1));
  }
}

interface WindowOpts {
  w?: number;
  h?: number;
  shutter?: string;
  lit?: boolean;
  flowers?: boolean;
}

function windowAt(k: Kit, x: number, y: number, z: number, ry: number, o: WindowOpts = {}) {
  const w = o.w ?? 0.55;
  const h = o.h ?? 0.72;
  const s = new Kit();
  s.add(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.08), "#e8dcc0", mat(0, 0, 0));
  s.add(new THREE.BoxGeometry(w, h, 0.1), o.lit ? "#ffcd6a" : "#25333f", mat(0, 0, 0.01));
  s.add(new THREE.BoxGeometry(0.05, h, 0.12), BEAM, mat(0, 0, 0.02));
  s.add(new THREE.BoxGeometry(w, 0.05, 0.12), BEAM, mat(0, 0, 0.02));
  s.add(new THREE.BoxGeometry(w + 0.3, 0.08, 0.2), STONE, mat(0, -h / 2 - 0.1, 0.07));
  if (o.shutter)
    for (const sx of [-1, 1]) s.add(new THREE.BoxGeometry(w * 0.5, h, 0.05), o.shutter, mat(sx * (w * 0.5 + 0.12), 0, 0.06, 0, sx * 0.35, 0), 0.06);
  if (o.flowers) {
    s.add(new THREE.BoxGeometry(w + 0.12, 0.16, 0.18), "#7a4f2c", mat(0, -h / 2 - 0.22, 0.14));
    s.add(new THREE.BoxGeometry(w + 0.04, 0.14, 0.14), "#4f8f2f", mat(0, -h / 2 - 0.1, 0.14), 0.15);
    const blooms = ["#f05a6e", "#f6d04d", "#f6f1e4", "#d46ad1"];
    for (let i = 0; i < 4; i++) s.add(new THREE.IcosahedronGeometry(0.06, 0), blooms[i]!, mat(-w / 2 + 0.08 + (i * w) / 3.5, -h / 2 - 0.02, 0.18));
  }
  k.place(s.build(), mat(x, y, z, 0, ry));
}

function doorAt(k: Kit, x: number, y: number, z: number, ry: number, color = "#5a3520", lantern = true) {
  const s = new Kit();
  s.add(new THREE.BoxGeometry(1.05, 1.62, 0.12), STONE_DARK, mat(0, 0.81, -0.02));
  for (let i = 0; i < 3; i++) s.add(new THREE.BoxGeometry(0.27, 1.42, 0.1), color, mat(-0.28 + i * 0.28, 0.73, 0.03), 0.12, i);
  for (const y of [0.35, 1.1]) s.add(new THREE.BoxGeometry(0.82, 0.06, 0.12), IRON, mat(0, y, 0.06));
  s.add(new THREE.SphereGeometry(0.05, 6, 4), GOLD, mat(0.28, 0.75, 0.1));
  s.add(new THREE.BoxGeometry(1.2, 0.14, 0.45), STONE, mat(0, 0.0, 0.25));
  if (lantern) {
    s.add(new THREE.BoxGeometry(0.06, 0.06, 0.32), IRON, mat(0.72, 1.45, 0.16));
    s.add(new THREE.BoxGeometry(0.2, 0.28, 0.2), "#ffd27a", mat(0.72, 1.3, 0.3));
    s.add(new THREE.ConeGeometry(0.17, 0.14, 4), IRON, mat(0.72, 1.5, 0.3, 0, Math.PI / 4, 0));
  }
  k.place(s.build(), mat(x, y, z, 0, ry));
}

/** Striped cloth awning sloping towards +z, `w` wide, mounted at height y on a face at z. */
function awning(k: Kit, w: number, x: number, y: number, z: number, a: string, b: string, depth = 1.3) {
  const stripes = Math.max(3, Math.round(w / 0.42));
  const tilt = 0.42;
  for (let i = 0; i < stripes; i++) {
    const sx = -w / 2 + (i + 0.5) * (w / stripes);
    k.add(new THREE.BoxGeometry(w / stripes + 0.01, 0.05, depth), i % 2 ? a : b, mat(x + sx, y - Math.sin(tilt) * depth * 0.5, z + Math.cos(tilt) * depth * 0.5, tilt, 0, 0), 0.04);
    k.add(new THREE.BoxGeometry(w / stripes + 0.01, 0.22, 0.04), i % 2 ? a : b, mat(x + sx, y - Math.sin(tilt) * depth - 0.1, z + Math.cos(tilt) * depth), 0.04);
  }
  for (const sx of [-1, 1]) k.add(new THREE.CylinderGeometry(0.05, 0.05, y - Math.sin(tilt) * depth, 5), BEAM, mat(x + (sx * w) / 2, (y - Math.sin(tilt) * depth) / 2, z + Math.cos(tilt) * depth));
}

export interface HouseSpec {
  w: number;
  d: number;
  floors: 1 | 2 | 3;
  stoneLower: boolean;
  plaster: string;
  roof: string;
  shutter: string;
  jetty?: boolean;
  chimney?: boolean;
  dormer?: boolean;
  awning?: [string, string];
  sign?: boolean;
  /** Wooden balcony on the first upper floor. */
  balcony?: boolean;
  /** Covered porch over the door. */
  porch?: boolean;
  /** Round corner turret with a conical roof. */
  turret?: boolean;
  /** Outside stair up the right-hand side to the first upper floor. */
  stair?: boolean;
}

export function house(seed: number, s: HouseSpec): Built {
  const r = rng(seed);
  const k = new BKit();
  const plinth = 0.35;
  const h1 = 2.15;
  const h2 = 1.95;
  stoneBox(k, s.w + 0.34, plinth + 0.35, s.d + 0.34, mat(0, (plinth - 0.35) / 2, 0), STONE_DARK, seed);
  if (s.stoneLower) stoneBox(k, s.w, h1, s.d, mat(0, plinth + h1 / 2, 0), STONE, seed + 1);
  else {
    k.add(segBox(s.w, h1, s.d), plaster(s.plaster), mat(0, plinth + h1 / 2, 0), 0.02, seed + 1);
    timberFace(k, s.w, h1, plinth, s.d / 2, false, 1, seed);
    timberFace(k, s.w, h1, plinth, s.d / 2, false, -1, seed + 1);
    timberFace(k, s.d, h1, plinth, s.w / 2, true, 1, seed + 2);
    timberFace(k, s.d, h1, plinth, s.w / 2, true, -1, seed + 3);
  }
  let top = plinth + h1;
  let W = s.w;
  let D = s.d;
  const uppers: { y: number; W: number; D: number }[] = [];
  for (let f = 1; f < s.floors; f++) {
    const j = s.jetty ? 0.32 : 0;
    W += j;
    D += j * 1.25;
    if (j)
      for (let x = -W / 2 + 0.25; x <= W / 2 - 0.2; x += 0.5)
        for (const sz of [-1, 1]) k.add(new THREE.BoxGeometry(0.15, 0.15, 0.45), BEAM, mat(x, top + 0.02, sz * (D / 2 - 0.12)));
    k.add(new THREE.BoxGeometry(W + 0.1, 0.2, D + 0.1), BEAM, mat(0, top + 0.1, 0));
    k.add(segBox(W, h2, D), plaster(s.plaster), mat(0, top + 0.2 + h2 / 2, 0), 0.02, seed + 4 + f);
    timberFace(k, W, h2, top + 0.2, D / 2, false, 1, seed + 5 + f);
    timberFace(k, W, h2, top + 0.2, D / 2, false, -1, seed + 6 + f);
    timberFace(k, D, h2, top + 0.2, W / 2, true, 1, seed + 7 + f);
    timberFace(k, D, h2, top + 0.2, W / 2, true, -1, seed + 8 + f);
    uppers.push({ y: top + 0.2 + h2 / 2, W, D });
    top += 0.2 + h2;
  }
  const rise = D * 0.62;
  tiledRoof(k, W, D, rise, 0.38, s.roof, s.plaster, top, seed);

  // front (+z): door, windows; back and sides get windows too
  const doorX = (r() < 0.5 ? -1 : 1) * s.w * 0.24;
  doorAt(k, doorX, plinth, s.d / 2 + 0.03, 0, r() < 0.5 ? "#5a3520" : "#2f4f5f");
  windowAt(k, -doorX, plinth + 1.15, s.d / 2 + 0.03, 0, { shutter: s.shutter, lit: r() < 0.3, flowers: r() < 0.6 });
  windowAt(k, s.w / 2 + 0.03, plinth + 1.15, 0, Math.PI / 2, { shutter: s.shutter });
  windowAt(k, -s.w / 2 - 0.03, plinth + 1.15, 0, -Math.PI / 2, { shutter: s.shutter });
  windowAt(k, 0, plinth + 1.15, -s.d / 2 - 0.03, Math.PI, { shutter: s.shutter });
  for (const u of uppers) {
    const cols = u.W > 4.2 ? [-0.32, 0, 0.32] : [-0.26, 0.26];
    for (const c of cols) {
      windowAt(k, c * u.W, u.y, u.D / 2 + 0.03, 0, { shutter: s.shutter, lit: r() < 0.35, flowers: r() < 0.5 });
      windowAt(k, c * u.W, u.y, -u.D / 2 - 0.03, Math.PI, { shutter: s.shutter });
    }
    windowAt(k, u.W / 2 + 0.03, u.y, 0, Math.PI / 2, { shutter: s.shutter });
    windowAt(k, -u.W / 2 - 0.03, u.y, 0, -Math.PI / 2, { shutter: s.shutter });
  }
  if (s.balcony && uppers[0]) {
    const u = uppers[0];
    const by = u.y - h2 / 2;
    const bw = u.W * 0.62;
    k.add(new THREE.BoxGeometry(bw, 0.14, 1.0), "#6b4628", mat(0, by, u.D / 2 + 0.5), 0.06);
    const n = Math.round(bw / 0.32);
    for (let i = 0; i <= n; i++) k.add(new THREE.CylinderGeometry(0.035, 0.035, 0.66, 5), "#6b4628", mat(-bw / 2 + (i * bw) / n, by + 0.38, u.D / 2 + 0.97));
    k.add(new THREE.BoxGeometry(bw + 0.08, 0.08, 0.08), "#6b4628", mat(0, by + 0.72, u.D / 2 + 0.97));
    for (const sx of [-1, 1]) {
      k.add(new THREE.BoxGeometry(0.08, 0.66, 0.08), "#6b4628", mat((sx * bw) / 2, by + 0.38, u.D / 2 + 0.5));
      k.add(new THREE.BoxGeometry(0.12, 0.12, 1.0), BEAM, mat((sx * bw) / 2 - sx * 0.1, by - 0.3, u.D / 2 + 0.4, 0.6, 0, 0));
    }
  }
  if (s.porch) {
    for (const sx of [-1, 1]) k.add(new THREE.CylinderGeometry(0.07, 0.08, 2.1, 6), BEAM, mat(doorX + sx * 0.75, plinth + 1.05, s.d / 2 + 1.25));
    k.add(new THREE.BoxGeometry(1.9, 0.1, 1.45), s.roof, mat(doorX, plinth + 2.25, s.d / 2 + 0.68, 0.3, 0, 0), 0.06);
    k.add(new THREE.BoxGeometry(1.8, 0.12, 0.12), BEAM, mat(doorX, plinth + 2.08, s.d / 2 + 1.25));
  }
  if (s.turret) k.placeBuilt(tower(seed + 11, 0.78, top - 0.3, { roof: s.roof }), mat(-W / 2 - 0.15, 0, D / 2 + 0.15));
  if (s.stair) {
    const steps = 9;
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps;
      k.add(new THREE.BoxGeometry(0.8, 0.14, 0.32), "#8a6038", mat(s.w / 2 + 0.5, plinth + f * h1, s.d / 2 - 0.25 - f * (s.d - 0.6)), 0.08, i);
    }
    k.add(new THREE.CylinderGeometry(0.03, 0.03, 1, 4), BEAM, between(V3(s.w / 2 + 0.88, plinth + 0.8, s.d / 2 - 0.2), V3(s.w / 2 + 0.88, plinth + h1 + 0.8, -s.d / 2 + 0.35)));
    k.add(new THREE.BoxGeometry(0.9, 0.12, 0.9), "#8a6038", mat(s.w / 2 + 0.5, plinth + h1, -s.d / 2 + 0.2));
    if (uppers[0]) doorAt(k, uppers[0].W / 2 + 0.03, plinth + h1 + 0.2, -s.d / 2 + 0.35, Math.PI / 2, "#2f4f5f", false);
  }
  if (s.chimney) {
    stoneBox(k, 0.6, 1.9, 0.6, mat(W * 0.28, top + rise * 0.5, -D * 0.16), STONE_DARK, seed + 9);
    k.add(new THREE.BoxGeometry(0.78, 0.14, 0.78), STONE_DARK, mat(W * 0.28, top + rise * 0.5 + 1.0, -D * 0.16));
    k.smokes.push(V3(W * 0.28, top + rise * 0.5 + 1.15, -D * 0.16));
  }
  if (s.dormer) {
    const dz = D * 0.2;
    const dy = top + rise * (1 - (dz + 0.25) / (D / 2 + 0.38)) - 0.1;
    k.add(new THREE.BoxGeometry(1.0, 0.9, 1.0), plaster(s.plaster), mat(-W * 0.2, dy + 0.45, dz + 0.2), 0.03);
    k.add(prism(1.0, 1.3, 0.55), s.roof, mat(-W * 0.2, dy + 0.9, dz + 0.2, 0, Math.PI / 2, 0), 0.06);
    windowAt(k, -W * 0.2, dy + 0.45, dz + 0.72, 0, { w: 0.4, h: 0.5, lit: true });
  }
  if (s.awning) awning(k, s.w * 0.8, 0, plinth + 2.0, s.d / 2 + 0.05, s.awning[0], s.awning[1]);
  if (s.sign) {
    k.add(new THREE.BoxGeometry(0.06, 0.06, 0.9), IRON, mat(-s.w / 2 + 0.1, plinth + 2.0, s.d / 2 + 0.45));
    k.add(new THREE.BoxGeometry(0.06, 0.62, 0.9), "#7a4a26", mat(-s.w / 2 + 0.1, plinth + 1.6, s.d / 2 + 0.55), 0.06);
    k.add(new THREE.CylinderGeometry(0.14, 0.12, 0.24, 8), GOLD, mat(-s.w / 2 + 0.06, plinth + 1.6, s.d / 2 + 0.55, 0, 0, Math.PI / 2));
  }
  k.place(barrel(seed), mat(s.w / 2 + 0.45, 0, s.d / 2 - 0.4));
  if (r() < 0.6) k.place(crate(seed), mat(s.w / 2 + 0.5, 0, s.d / 2 - 1.3, 0, r(), 0, 0.8));
  return k.done();
}

export function tower(seed: number, r: number, h: number, o: { roof?: string; flag?: boolean; banner?: string; lantern?: boolean } = {}): Built {
  const k = new BKit();
  const rows = Math.max(2, Math.round(h / 0.42));
  k.add(new THREE.CylinderGeometry(r * 1.2, r * 1.3, 0.8, 22, 2), ringMasonry(STONE_DARK, r * 1.25), mat(0, 0.3, 0), 0.03, seed, true);
  k.add(new THREE.CylinderGeometry(r, r * 1.1, h, 22, rows), ringMasonry(STONE, r), mat(0, h / 2, 0), 0.03, seed + 1, true);
  k.add(new THREE.CylinderGeometry(r * 1.06, r * 1.08, 0.16, 22), STONE_DARK, mat(0, h * 0.52, 0));
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    k.add(new THREE.BoxGeometry(0.22, 0.36, 0.32), STONE_DARK, mat(Math.cos(a) * r * 1.1, h - 0.08, Math.sin(a) * r * 1.1, 0, -a, 0));
  }
  k.add(new THREE.CylinderGeometry(r * 1.25, r * 1.14, 0.5, 22, 1), ringMasonry(STONE, r * 1.2), mat(0, h + 0.2, 0), 0.03, seed + 2, true);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    stoneBox(k, 0.5, 0.62, 0.36, mat(Math.cos(a) * r * 1.16, h + 0.76, Math.sin(a) * r * 1.16, 0, -a + Math.PI / 2, 0), STONE, i);
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 2 + (i - 1.5) * 0.9;
    k.add(new THREE.BoxGeometry(0.14, 0.72, 0.12), "#211d1a", mat(Math.cos(a) * r * 1.03, 1.9 + i * ((h - 2.8) / 4), Math.sin(a) * r * 1.03, 0, -a + Math.PI / 2, 0));
  }
  doorAt(k, 0, 0.7, r * 1.13, 0, "#4a2d1a", false);
  if (o.banner) {
    k.add(new THREE.BoxGeometry(0.9, 2.2, 0.05), o.banner, mat(r * 0.55, h - 1.6, r * 0.98, 0, 0.5, 0), 0.04);
    k.add(new THREE.BoxGeometry(0.98, 0.1, 0.07), GOLD, mat(r * 0.55, h - 0.5, r * 0.98, 0, 0.5, 0));
    k.add(new THREE.SphereGeometry(0.16, 6, 4), GOLD, mat(r * 0.55, h - 1.5, r * 1.02));
  }
  if (o.lantern) {
    // a lighthouse: gallery with an iron railing, a glazed lantern room (lamp-coloured, so it glows at dusk and night),
    // a red dome and a gilded finial
    const y0 = h + 0.45;
    const lr = r * 0.72;
    const lh = 1.5;
    k.add(new THREE.CylinderGeometry(r * 1.36, r * 1.3, 0.16, 22), STONE_DARK, mat(0, y0 + 0.08, 0));
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 4), IRON, mat(Math.cos(a) * r * 1.3, y0 + 0.52, Math.sin(a) * r * 1.3));
    }
    k.add(new THREE.TorusGeometry(r * 1.3, 0.04, 4, 28), IRON, mat(0, y0 + 0.88, 0, Math.PI / 2, 0, 0));
    k.add(new THREE.CylinderGeometry(lr * 1.05, lr * 1.05, 0.22, 12), IRON, mat(0, y0 + 0.27, 0));
    k.add(new THREE.CylinderGeometry(lr, lr, lh, 12), "#ffd27a", mat(0, y0 + 0.38 + lh / 2, 0));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      k.add(new THREE.BoxGeometry(0.07, lh, 0.07), IRON, mat(Math.cos(a) * lr * 1.01, y0 + 0.38 + lh / 2, Math.sin(a) * lr * 1.01, 0, -a, 0));
    }
    k.add(new THREE.CylinderGeometry(lr * 1.12, lr * 1.12, 0.16, 12), IRON, mat(0, y0 + 0.46 + lh, 0));
    k.add(new THREE.SphereGeometry(lr * 1.04, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), "#a3282a", mat(0, y0 + 0.52 + lh, 0), 0.04);
    k.add(new THREE.CylinderGeometry(0.05, 0.08, 0.5, 6), IRON, mat(0, y0 + 0.75 + lh + lr, 0));
    k.add(new THREE.SphereGeometry(0.14, 8, 6), GOLD, mat(0, y0 + 1.05 + lh + lr, 0));
  } else if (o.roof) {
    const coneH = h * 0.55;
    const cone = new THREE.CylinderGeometry(0.03, r * 1.38, coneH, 18, 7);
    k.add(cone, (p, _n, out) => out.copy(col(o.roof!)).multiplyScalar(0.84 + (Math.floor((p.y - h - 0.45) / (coneH / 7) + 0.5) % 2) * 0.1), mat(0, h + 0.45 + coneH / 2, 0), 0.05, seed + 3, true);
    if (o.flag) k.flagPole(0, h + 0.45 + coneH - 0.1, 0, 2.2);
  } else if (o.flag) k.flagPole(0, h + 0.45, 0);
  return k.done();
}

function cannon(seed: number) {
  const k = new Kit();
  k.add(new THREE.BoxGeometry(1.0, 0.32, 0.6), WOOD, mat(0, 0.3, 0), 0.08, seed);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 8), "#4a3020", mat(sx * 0.32, 0.16, sz * 0.32, Math.PI / 2, 0, 0));
  k.add(new THREE.CylinderGeometry(0.11, 0.17, 1.4, 10), IRON, mat(0.15, 0.58, 0, 0, 0, -Math.PI / 2 + 0.12));
  k.add(new THREE.SphereGeometry(0.17, 8, 6), IRON, mat(-0.55, 0.52, 0));
  return k.build();
}

/** Treasure chest with gold heaped inside. */
function chest(seed: number) {
  const k = new Kit();
  k.add(new THREE.BoxGeometry(0.9, 0.5, 0.6), "#7a4a24", mat(0, 0.25, 0), 0.08, seed);
  k.add(new THREE.BoxGeometry(0.94, 0.08, 0.64), GOLD, mat(0, 0.48, 0));
  k.add(new THREE.BoxGeometry(0.9, 0.3, 0.06), "#7a4a24", mat(0, 0.66, -0.3, -0.5, 0, 0));
  for (let i = 0; i < 9; i++) k.add(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 8), "#f2c94c", mat(-0.3 + (i % 3) * 0.3, 0.52 + Math.floor(i / 3) * 0.03, -0.15 + Math.floor(i / 3) * 0.15, 0.3, 0, 0.2));
  return k.build();
}

/** The Treasure Vault: a stone keep with crenellations, corner towers, a portcullis gate and banners. */
export function keep(seed: number): Built {
  const k = new BKit();
  const W = 7.2;
  const D = 5.8;
  const H = 4.9;
  stoneBox(k, W + 0.8, 0.8, D + 0.8, mat(0, 0.2, 0), STONE_DARK, seed);
  stoneBox(k, W, H, D, mat(0, H / 2 + 0.6, 0), STONE, seed + 1);
  k.add(new THREE.BoxGeometry(W + 0.5, 0.35, D + 0.5), STONE_DARK, mat(0, H + 0.7, 0));
  const merlons = (len: number, place: (t: number) => THREE.Matrix4) => {
    const n = Math.round(len / 0.9);
    for (let i = 0; i < n; i++) stoneBox(k, 0.5, 0.6, 0.42, place((i + 0.5) / n - 0.5), STONE, i);
  };
  merlons(W, (t) => mat(t * W, H + 1.17, D / 2 + 0.05));
  merlons(W, (t) => mat(t * W, H + 1.17, -D / 2 - 0.05));
  merlons(D, (t) => mat(W / 2 + 0.05, H + 1.17, t * D, 0, Math.PI / 2, 0));
  merlons(D, (t) => mat(-W / 2 - 0.05, H + 1.17, t * D, 0, Math.PI / 2, 0));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) k.placeBuilt(tower(seed + sx * 3 + sz, 1.15, H + 2.0, { roof: "#b0432a", flag: sx > 0 && sz < 0 }), mat((sx * W) / 2, 0, (sz * D) / 2));
  // gatehouse: arch, studded doors behind a half-raised portcullis, gilded shield
  stoneBox(k, 2.6, 3.3, 0.6, mat(0, 2.25, D / 2 + 0.2), STONE_DARK, seed + 5);
  k.add(new THREE.BoxGeometry(1.7, 2.3, 0.1), "#1c1611", mat(0, 1.75, D / 2 + 0.51));
  for (let i = 0; i < 2; i++) k.add(new THREE.BoxGeometry(0.8, 2.1, 0.1), "#5a3420", mat(-0.42 + i * 0.84, 1.65, D / 2 + 0.53), 0.1, i);
  for (let i = 0; i < 6; i++) k.add(new THREE.BoxGeometry(0.06, 1.0, 0.06), IRON, mat(-0.7 + i * 0.28, 2.45, D / 2 + 0.62));
  for (let i = 0; i < 3; i++) k.add(new THREE.BoxGeometry(1.72, 0.06, 0.06), IRON, mat(0, 2.1 + i * 0.32, D / 2 + 0.62));
  k.add(new THREE.BoxGeometry(0.95, 1.05, 0.12), GOLD, mat(0, 3.55, D / 2 + 0.52));
  k.add(new THREE.BoxGeometry(0.7, 0.8, 0.14), "#9b2a24", mat(0, 3.55, D / 2 + 0.54));
  k.add(new THREE.SphereGeometry(0.16, 6, 4), GOLD, mat(0, 3.55, D / 2 + 0.62));
  for (const sx of [-1, 1]) {
    k.add(new THREE.BoxGeometry(0.85, 2.4, 0.06), "#a3282a", mat(sx * 2.3, 3.9, D / 2 + 0.04), 0.04);
    k.add(new THREE.BoxGeometry(0.95, 0.1, 0.08), GOLD, mat(sx * 2.3, 5.1, D / 2 + 0.05));
    k.add(new THREE.ConeGeometry(0.42, 0.4, 3), "#a3282a", mat(sx * 2.3, 2.55, D / 2 + 0.04, Math.PI, 0, 0));
  }
  for (let i = 0; i < 4; i++) k.add(new THREE.BoxGeometry(0.14, 0.75, 0.1), "#211d1a", mat(-W / 2 - 0.02, 2.4 + (i % 2) * 1.4, -1.5 + i, 0, Math.PI / 2, 0));
  k.place(chest(seed), mat(1.8, 0.6, D / 2 + 1.0, 0, -0.3, 0));
  k.place(chest(seed + 1), mat(-1.9, 0.6, D / 2 + 0.9, 0, 0.4, 0, 0.9));
  k.sparkles.push(V3(1.8, 1.3, D / 2 + 1.0), V3(-1.9, 1.3, D / 2 + 0.9));
  return k.done();
}

/** Captain's manor: stone ground floor, jettied timber upper floor, balcony, tower and a cannon terrace. */
export function captainsHouse(seed: number): Built {
  const k = new BKit();
  k.placeBuilt(house(seed, { w: 7.6, d: 5, floors: 2, stoneLower: true, plaster: "#f2e4c6", roof: "#b9472a", shutter: "#2f5d7a", jetty: true, chimney: true, dormer: true }), mat(0, 0, 0));
  // balcony on the upper floor
  const by = 0.35 + 2.15 + 0.2;
  k.add(new THREE.BoxGeometry(4.6, 0.16, 1.1), "#6b4628", mat(0, by, 3.25), 0.06);
  for (let i = 0; i < 12; i++) k.add(new THREE.CylinderGeometry(0.04, 0.04, 0.7, 5), "#6b4628", mat(-2.2 + i * 0.4, by + 0.4, 3.75));
  k.add(new THREE.BoxGeometry(4.6, 0.1, 0.1), "#6b4628", mat(0, by + 0.78, 3.75));
  for (const sx of [-1, 1]) k.add(new THREE.BoxGeometry(0.14, 0.14, 1.2), BEAM, mat(sx * 2.1, by - 0.25, 3.2, 0.55, 0, 0));
  k.placeBuilt(tower(seed + 5, 1.45, 8, { roof: "#b9472a", flag: true, banner: "#a3282a" }), mat(-4.9, 0, -0.5));
  // terrace with balustrade, cannons and the steps down
  stoneBox(k, 9.4, 0.5, 3.4, mat(0, 0.0, 4.4), STONE_DARK, seed + 7);
  for (let i = 0; i < 19; i++) if (Math.abs(i - 9) > 1) k.add(new THREE.CylinderGeometry(0.07, 0.09, 0.55, 6), STONE, mat(-4.5 + i * 0.5, 0.52, 6.0));
  k.add(new THREE.BoxGeometry(9.4, 0.12, 0.26), STONE, mat(0, 0.84, 6.0));
  for (const sx of [-1, 1]) k.place(cannon(seed + sx), mat(sx * 3.2, 0.25, 5.2, 0, -Math.PI / 2, 0, 0.9));
  for (let i = 0; i < 4; i++) stoneBox(k, 1.6, 0.22, 0.5, mat(0, 0.12 - i * 0.2, 6.1 + i * 0.48), STONE, i);
  k.place(chest(seed + 3), mat(1.3, 0.25, 3.4, 0, 0.2, 0, 0.9));
  k.sparkles.push(V3(1.3, 0.95, 3.4));
  return k.done();
}

export function tavern(seed: number): Built {
  const k = new BKit();
  k.placeBuilt(house(seed, { w: 5.6, d: 4.2, floors: 2, stoneLower: false, plaster: "#e7cfa2", roof: "#8a5532", shutter: "#7a2e22", jetty: true, chimney: true, awning: ["#c8322b", "#f3e7cf"], sign: true }), mat(0, 0, 0));
  for (let i = 0; i < 3; i++) k.place(barrel(seed + i), mat(-3.3, i === 2 ? 0.95 : 0, 1.2 + (i % 2) * 0.75, 0, 0, i === 2 ? Math.PI / 2 : 0));
  // bench + table outside
  k.add(new THREE.BoxGeometry(1.6, 0.1, 0.7), WOOD, mat(1.6, 0.75, 3.6), 0.06);
  for (const sx of [-1, 1]) k.add(new THREE.BoxGeometry(0.1, 0.75, 0.6), BEAM, mat(1.6 + sx * 0.7, 0.37, 3.6));
  for (const sz of [-1, 1]) k.add(new THREE.BoxGeometry(1.6, 0.08, 0.3), WOOD, mat(1.6, 0.45, 3.6 + sz * 0.6), 0.06);
  k.add(new THREE.CylinderGeometry(0.07, 0.06, 0.18, 6), "#c9a46a", mat(1.3, 0.89, 3.6));
  k.add(new THREE.CylinderGeometry(0.07, 0.06, 0.18, 6), "#c9a46a", mat(1.9, 0.89, 3.5));
  return k.done();
}

export function well(seed: number): Built {
  const k = new BKit();
  k.add(new THREE.CylinderGeometry(0.75, 0.8, 0.8, 16, 2), ringMasonry(STONE, 0.78), mat(0, 0.4, 0), 0.03, seed, true);
  k.add(new THREE.CylinderGeometry(0.58, 0.58, 0.05, 16), "#1d4a5a", mat(0, 0.7, 0));
  for (const sx of [-1, 1]) k.add(new THREE.BoxGeometry(0.12, 1.8, 0.12), BEAM, mat(sx * 0.72, 1.3, 0));
  k.add(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 6), BEAM, mat(0, 1.75, 0, 0, 0, Math.PI / 2));
  k.add(prism(1.8, 1.7, 0.6), "#8a5532", mat(0, 2.2, 0), 0.08);
  k.add(new THREE.CylinderGeometry(0.14, 0.11, 0.22, 8), "#7a5530", mat(0.2, 1.2, 0));
  return k.done();
}

/** Plank pier along +z: braced posts, bollards, lantern posts, rope coils. */
export function pier(seed: number, length: number, width: number, deckY = 0.6): Built {
  const k = new BKit();
  const r = rng(seed);
  for (let z = 0; z < length; z += 0.42) k.add(new THREE.BoxGeometry(width - 0.04, 0.12, 0.38), r() < 0.5 ? "#b2834f" : "#9a7045", mat((r() - 0.5) * 0.05, deckY, z + 0.21), 0.07, z * 10);
  for (const sx of [-1, 1]) k.add(new THREE.BoxGeometry(0.18, 0.22, length), "#6b4628", mat((sx * width) / 2, deckY - 0.16, length / 2));
  for (let z = 0.3; z <= length; z += 2.4) {
    for (const sx of [-1, 1]) {
      k.add(new THREE.CylinderGeometry(0.17, 0.2, 3.6, 7), "#5d3d24", mat((sx * width) / 2, deckY - 1.4, z));
      k.add(new THREE.CylinderGeometry(0.21, 0.21, 0.22, 7), "#3e2a1a", mat((sx * width) / 2, deckY + 0.3, z));
    }
    k.add(new THREE.BoxGeometry(0.1, 0.1, Math.hypot(width, 1.4)), "#5d3d24", mat(0, deckY - 0.85, z, 0, Math.PI / 2, Math.atan2(1.4, width)));
  }
  for (let z = 3; z < length; z += 6) {
    k.add(new THREE.CylinderGeometry(0.06, 0.07, 2.2, 6), IRON, mat(width / 2 - 0.15, deckY + 1.1, z));
    k.add(new THREE.BoxGeometry(0.26, 0.34, 0.26), "#ffd27a", mat(width / 2 - 0.15, deckY + 2.25, z));
    k.add(new THREE.ConeGeometry(0.22, 0.18, 4), IRON, mat(width / 2 - 0.15, deckY + 2.5, z, 0, Math.PI / 4, 0));
    k.place(ropeCoil(seed + z), mat(-width / 2 + 0.5, deckY + 0.06, z + 1));
  }
  k.place(crate(seed), mat(-0.6, deckY + 0.06, length - 1.2, 0, 0.4, 0));
  k.place(barrel(seed), mat(0.5, deckY + 0.06, length - 0.8));
  return k.done();
}

/**
 * The ruined harbour of a new island: grey, rotten planks with gaps, snapped and leaning piles, the
 * seaward half collapsed into the water, flotsam adrift, a fallen lantern post and a weathered sign.
 */
export function ruinedPier(seed: number, length: number, width: number, deckY = 0.6): Built {
  const k = new BKit();
  const r = rng(seed);
  const intact = length * 0.55;
  for (let z = 0; z < length; z += 0.42) {
    const broken = z > intact;
    if (r() < (broken ? 0.72 : 0.28)) continue;
    const sag = broken ? -(z - intact) * 0.2 - r() * 0.3 : (r() - 0.5) * 0.06;
    const short = r() < 0.25 ? r() * 1.1 : 0;
    const w = width - 0.04 - short;
    k.add(new THREE.BoxGeometry(w, 0.1, 0.36), r() < 0.5 ? "#7d6a52" : "#6a5844", mat((r() < 0.5 ? -0.5 : 0.5) * short + (r() - 0.5) * 0.1, deckY + sag, z + 0.21, broken ? -0.15 - r() * 0.25 : (r() - 0.5) * 0.1, (r() - 0.5) * 0.16, (r() - 0.5) * 0.12), 0.08, z * 10);
  }
  // the stringers: one has rotted through
  k.add(new THREE.BoxGeometry(0.18, 0.2, intact), "#4e3a26", mat(-width / 2, deckY - 0.16, intact / 2));
  k.add(new THREE.BoxGeometry(0.18, 0.2, intact * 0.7), "#4e3a26", mat(width / 2, deckY - 0.16, intact * 0.35));
  // piles: snapped, leaning, some gone
  for (let z = 0.3; z <= length; z += 2.4)
    for (const sx of [-1, 1]) {
      const roll = r();
      const broken = z > intact;
      if (broken && roll < 0.35) continue;
      const top = broken ? -0.3 - r() * 0.9 : roll < 0.3 ? deckY - 0.3 - r() * 0.5 : deckY + 0.2;
      const h = top + 3.2;
      k.add(new THREE.CylinderGeometry(0.15, 0.2, h, 7), "#4a3826", mat((sx * width) / 2, top - h / 2, z, broken ? (r() - 0.5) * 0.5 : (r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.3));
    }
  // flotsam adrift, a half-sunk barrel, a fallen lantern post
  for (let i = 0; i < 6; i++) k.add(new THREE.BoxGeometry(width * (0.35 + r() * 0.4), 0.08, 0.34), "#6a5844", mat((r() - 0.5) * 7, 0.05, intact + 1 + r() * (length - intact + 4), 0, r() * 6.28, 0), 0.08, i);
  k.place(barrel(seed), mat(width / 2 + 1.3, -0.28, length * 0.82, 0.5, 0, 0.4));
  k.add(new THREE.CylinderGeometry(0.06, 0.07, 2.2, 6), IRON, mat(width / 2 - 0.5, deckY + 0.12, intact * 0.6, 0, 0, Math.PI / 2 - 0.12));
  k.add(new THREE.BoxGeometry(0.26, 0.34, 0.26), "#6b6250", mat(width / 2 + 0.55, deckY + 0.05, intact * 0.6 + 0.2, 0.3, 0.4, 1.2));
  k.add(new THREE.CylinderGeometry(0.07, 0.08, 1.6, 6), "#5d4630", mat(-width / 2 - 0.6, deckY + 0.3, 0.6, 0, 0, 0.12));
  k.add(new THREE.BoxGeometry(1.0, 0.5, 0.07), "#7a6248", mat(-width / 2 - 0.5, deckY + 0.85, 0.66, 0, 0, 0.2), 0.08);
  return k.done();
}

/**
 * A surveyed plot where a building is still to be built: cleared earth, corner stakes and
 * rope, timber and stone ready, and a signpost with a hammer. Its front (+z) faces the sea.
 */
export function buildPlot(seed: number, w: number, d: number): Built {
  const k = new BKit();
  const r = rng(seed);
  const hx = w / 2;
  const hz = d / 2;
  k.add(new THREE.BoxGeometry(w * 0.94, 0.05, d * 0.94, Math.max(1, Math.round(w)), 1, Math.max(1, Math.round(d))), "#9a7a52", mat(0, 0.03, 0), 0.12, seed, true);
  const stakes: [number, number][] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
  stakes.forEach(([x, z], i) => {
    k.add(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 5), "#8a6038", mat(x, 0.5, z));
    k.add(new THREE.BoxGeometry(0.02, 0.18, 0.3), i % 2 ? "#f1ede2" : "#c8322b", mat(x, 0.9, z + 0.15));
    const [nx, nz] = stakes[(i + 1) % 4]!;
    k.add(new THREE.CylinderGeometry(0.02, 0.02, 1, 3), "#c9a46a", between(V3(x, 0.7, z), V3(nx, 0.7, nz)));
  });
  const plank = Math.min(2.6, w * 0.38);
  for (let i = 0; i < 6; i++) k.add(new THREE.BoxGeometry(plank, 0.14, 0.3), r() < 0.5 ? "#b2834f" : "#9a7045", mat(hx * 0.5, 0.12 + Math.floor(i / 3) * 0.14, hz * 0.3 + (i % 3) * 0.32, 0, (r() - 0.5) * 0.1, 0), 0.06);
  for (let i = 0; i < 5; i++) stoneBox(k, 0.4 + r() * 0.3, 0.3 + r() * 0.2, 0.4, mat(-hx * 0.5 + (i % 3) * 0.48, 0.2 + Math.floor(i / 3) * 0.32, -hz * 0.25, 0, r(), 0), STONE, seed + i);
  k.add(new THREE.CylinderGeometry(0.07, 0.08, 1.7, 6), "#6b4628", mat(-hx - 0.5, 0.85, hz));
  k.add(new THREE.BoxGeometry(1.1, 0.75, 0.08), "#8a5a32", mat(-hx - 0.5, 1.35, hz + 0.06), 0.06);
  k.add(new THREE.BoxGeometry(0.07, 0.5, 0.05), "#4a2d17", mat(-hx - 0.5, 1.3, hz + 0.12, 0, 0, 0.7));
  k.add(new THREE.BoxGeometry(0.36, 0.14, 0.06), GOLD, mat(-hx - 0.5 - 0.14, 1.47, hz + 0.13, 0, 0, 0.7));
  return k.done();
}

/** The terrace a placed building stands on: cut-stone retaining walls down to the ground and a packed-earth top at y = 0. */
export function foundation(w: number, d: number, depth: number): Built {
  const k = new BKit();
  const h = Math.max(0.3, depth);
  stoneBox(k, w, h, d, mat(0, -h / 2 - 0.02, 0), STONE_DARK, 7);
  k.add(new THREE.BoxGeometry(w + 0.1, 0.07, d + 0.1, Math.max(1, Math.round(w)), 1, Math.max(1, Math.round(d))), "#a8875a", mat(0, 0, 0), 0.1, 9, true);
  return k.done();
}

/** Shipyard: slipway towards +z with a half-planked hull, scaffolding, a crane, timber, a shed and a tar pot. */
export function shipyard(seed: number): Built {
  const k = new BKit();
  const slope = 0.11;
  const slip = new Kit();
  for (let z = 0; z < 13; z += 0.5) slip.add(new THREE.BoxGeometry(4.6, 0.16, 0.46), z % 1 < 0.5 ? "#a87b49" : "#916840", mat(0, 0, z), 0.06, z * 10);
  k.place(slip.build(), mat(0, 0.55, -1.5, slope, 0, 0));
  const hull = new Kit();
  hull.add(new THREE.BoxGeometry(0.3, 0.35, 9.5), "#7b5532", mat(0, 0.45, 4.5));
  hull.add(new THREE.BoxGeometry(0.26, 2.8, 0.3), "#7b5532", mat(0, 1.8, 9.3, -0.25, 0, 0));
  for (let i = 0; i < 9; i++) {
    const rr = 1.5 - Math.abs(i - 4) * 0.1;
    hull.add(new THREE.TorusGeometry(rr, 0.08, 4, 12, Math.PI), "#c2945e", mat(0, 2.0, 0.6 + i, Math.PI, 0, 0), 0.05, i);
    if (i > 1 && i < 8) for (const side of [-1, 1]) for (let p = 0; p < 3; p++) hull.add(new THREE.BoxGeometry(0.08, 0.26, 1.04), "#b07d4a", mat(side * rr * Math.cos(0.35 + p * 0.3), 2.0 - rr * Math.sin(0.35 + p * 0.3) * 1.0, 0.6 + i, 0, 0, side * (0.35 + p * 0.3)), 0.08, i * 7 + p);
  }
  k.place(hull.build(), mat(0, 0.6, -1.2, slope, 0, 0));
  for (const side of [-1, 1])
    for (let z = 1; z < 10; z += 3) {
      k.add(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 5), BEAM, mat(side * 2.3, 1.7 - z * slope, z));
      k.add(new THREE.BoxGeometry(0.7, 0.08, 3.0), "#a87b49", mat(side * 2.1, 2.3 - z * slope, z + 1.5), 0.06);
    }
  for (const sx of [-1, 1]) k.add(new THREE.CylinderGeometry(0.13, 0.15, 6.5, 6), BEAM, mat(3.4 * sx, 3.0, 2.2, 0, 0, sx * 0.24));
  k.add(new THREE.CylinderGeometry(0.11, 0.11, 6.4, 6), BEAM, mat(0, 6.1, 2.2, 0, 0, Math.PI / 2));
  k.add(new THREE.CylinderGeometry(0.025, 0.025, 2.2, 4), "#2a2018", mat(0.8, 4.95, 2.2));
  k.add(new THREE.BoxGeometry(2.4, 0.3, 0.5), "#b0864f", mat(0.8, 3.75, 2.2, 0, 0.4, 0), 0.08);
  for (let i = 0; i < 6; i++) k.add(new THREE.BoxGeometry(3.2, 0.28, 0.28), "#b0864f", mat(-5, 0.17 + Math.floor(i / 3) * 0.28, -1.5 + (i % 3) * 0.32), 0.1, i);
  // open shed on posts with a tiled roof
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(new THREE.CylinderGeometry(0.1, 0.1, 2.6, 6), BEAM, mat(5.2 + sx * 1.6, 1.3, -2 + sz * 1.2));
  const shed = new Kit();
  tiledRoof(shed, 3.6, 2.8, 1.2, 0.3, "#8b5a36", "#d9c29a", 2.6, seed);
  k.place(shed.build(), mat(5.2, 0, -2));
  k.add(new THREE.BoxGeometry(2.4, 0.12, 0.8), WOOD, mat(5.2, 0.85, -2.3), 0.06);
  k.add(new THREE.CylinderGeometry(0.45, 0.35, 0.6, 10), "#1e1b19", mat(-3.2, 0.3, 3.2));
  k.add(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 10), "#ff8a2a", mat(-3.2, 0.62, 3.2));
  k.fires.push(V3(-3.2, 0.66, 3.2));
  k.place(barrel(seed), mat(6.6, 0, 0.2));
  return k.done();
}

function dummy(seed: number) {
  const k = new Kit();
  for (const rot of [0, Math.PI / 2]) k.add(new THREE.BoxGeometry(0.9, 0.1, 0.12), WOOD, mat(0, 0.05, 0, 0, rot, 0));
  k.add(new THREE.CylinderGeometry(0.07, 0.08, 1.75, 6), "#7a5530", mat(0, 0.87, 0));
  k.add(new THREE.CylinderGeometry(0.3, 0.25, 0.8, 8), "#d6b15a", mat(0, 1.08, 0), 0.1, seed);
  for (const y of [0.8, 1.08, 1.36]) k.add(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 8), "#6b4628", mat(0, y, 0));
  k.add(new THREE.BoxGeometry(1.1, 0.1, 0.1), "#7a5530", mat(0, 1.3, 0));
  k.add(new THREE.IcosahedronGeometry(0.21, 1), "#c9a46a", mat(0, 1.68, 0), 0.08, seed + 1);
  k.add(new THREE.BoxGeometry(0.16, 0.04, 0.02), "#7a1f1a", mat(0, 1.68, 0.2));
  return k.build();
}

function target(seed: number) {
  const k = new Kit();
  for (const sx of [-1, 1]) k.add(new THREE.BoxGeometry(0.08, 1.5, 0.08), WOOD, mat(sx * 0.5, 0.72, -0.15, -0.2, 0, sx * -0.12));
  const rings: [number, string][] = [[0.6, "#f1ede2"], [0.46, "#c8322b"], [0.32, "#f1ede2"], [0.18, "#c8322b"]];
  rings.forEach(([rad, c], i) => k.add(new THREE.CylinderGeometry(rad, rad, 0.06 + i * 0.02, 16), c, mat(0, 1.15, 0, Math.PI / 2 - 0.2, 0, 0), 0.02, seed + i));
  return k.build();
}

function weaponRack(seed: number) {
  const k = new Kit();
  for (const sx of [-1, 1]) k.add(new THREE.BoxGeometry(0.1, 1.3, 0.1), WOOD, mat(sx * 0.75, 0.65, 0));
  for (const y of [0.35, 1.05]) k.add(new THREE.BoxGeometry(1.6, 0.08, 0.12), WOOD, mat(0, y, 0));
  for (let i = 0; i < 4; i++) {
    const x = -0.5 + i * 0.33;
    k.add(new THREE.BoxGeometry(0.05, 1.1, 0.02), "#c9ccd1", mat(x, 0.7, 0.1, 0.15, 0, 0));
    k.add(new THREE.BoxGeometry(0.16, 0.04, 0.06), GOLD, mat(x, 0.2, 0.03));
  }
  for (const [x, c] of [[-0.45, "#a3282a"], [0.45, "#2f5d7a"]] as const) {
    k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 12), c, mat(x, 0.75, -0.12, Math.PI / 2, 0, 0), 0.04, seed);
    k.add(new THREE.SphereGeometry(0.08, 6, 4), GOLD, mat(x, 0.75, -0.16));
  }
  return k.build();
}

/** Training yard layout (model space), shared with the scene to place training pirates. */
export const TRAINING = {
  hw: 5.2,
  hd: 4.2,
  /** [x, z, facing] — facing is a y-rotation (0 faces +z). */
  sparring: [[-1.75, 2.0, Math.PI / 2], [-0.65, 2.0, -Math.PI / 2]] as [number, number, number][],
  dummies: [[2.9, 0.6, Math.PI / 2], [2.9, 1.9, Math.PI / 2], [2.9, 3.2, Math.PI / 2]] as [number, number, number][],
  drill: [[0.9, 0.9, -Math.PI / 2]] as [number, number, number][],
  /** Drill cannons outside the south fence: muzzle positions; they fire towards +z (the sea). */
  muzzles: [[-1.6, 0.66, 4.2 + 1.1 + 0.85], [1.8, 0.66, 4.2 + 1.1 + 0.85]] as [number, number, number][],
} as const;

/** Pirate Training Grounds: palisade yard with a barracks, weapon racks, dummies, a sparring ring and targets. */
export function trainingGrounds(seed: number): Built {
  const k = new BKit();
  const { hw, hd } = TRAINING;
  const gateZ = 1.2;
  const post = (x: number, z: number) => {
    k.add(new THREE.CylinderGeometry(0.11, 0.12, 1.5, 6), "#7a5530", mat(x, 0.75, z), 0.1, Math.floor(x * 31 + z * 7));
    k.add(new THREE.ConeGeometry(0.12, 0.26, 6), "#6b4628", mat(x, 1.63, z));
  };
  const side = (x0: number, z0: number, x1: number, z1: number, gap?: [number, number]) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.round(len / 0.42);
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const x = x0 + (x1 - x0) * f;
      const z = z0 + (z1 - z0) * f;
      if (gap && z > gap[0] && z < gap[1]) continue;
      post(x, z);
    }
    for (const y of [0.45, 1.1]) {
      if (gap) {
        for (const [a0, a1] of [[z0, gap[0]], [gap[1], z1]] as const) k.add(new THREE.BoxGeometry(0.08, 0.1, Math.abs(a1 - a0)), "#5d3d24", mat(x0, y, (a0 + a1) / 2));
      } else k.add(new THREE.BoxGeometry(Math.abs(x1 - x0) + 0.08, 0.1, Math.abs(z1 - z0) + 0.08), "#5d3d24", mat((x0 + x1) / 2, y, (z0 + z1) / 2));
    }
  };
  side(-hw, -hd, hw, -hd);
  side(-hw, hd, hw, hd);
  side(hw, -hd, hw, hd);
  side(-hw, -hd, -hw, hd, [gateZ - 1.1, gateZ + 1.1]);
  // gate with a skull sign and the training banner
  for (const dz of [-1.15, 1.15]) k.add(new THREE.CylinderGeometry(0.15, 0.17, 2.7, 6), "#6b4628", mat(-hw, 1.35, gateZ + dz));
  k.add(new THREE.BoxGeometry(0.2, 0.2, 2.7), "#5d3d24", mat(-hw, 2.6, gateZ));
  k.add(new THREE.BoxGeometry(0.08, 0.6, 1.2), "#7a4a26", mat(-hw - 0.08, 2.1, gateZ), 0.06);
  k.add(new THREE.SphereGeometry(0.16, 8, 6), "#f1ede2", mat(-hw - 0.15, 2.14, gateZ));
  for (const rot of [0.6, -0.6]) k.add(new THREE.BoxGeometry(0.05, 0.06, 0.56), "#f1ede2", mat(-hw - 0.14, 2.0, gateZ, rot, 0, 0));
  k.flagPole(-hw, 2.7, gateZ - 1.15, 1.8);
  // barracks along the north fence, facing the yard
  k.placeBuilt(house(seed, { w: 6.6, d: 3.2, floors: 2, stoneLower: true, plaster: "#e6d6b8", roof: "#9a3b26", shutter: "#5a1f1a", chimney: true, porch: true }), mat(0, 0, -hd + 1.95));
  for (const x of [-2.6, 2.4]) k.place(weaponRack(seed + x), mat(x, 0, -0.35));
  for (const [x, z] of TRAINING.dummies) k.place(dummy(seed + z * 10), mat(x + 1.0, 0, z, 0, -Math.PI / 2, 0));
  // sparring ring: posts and two ropes
  const rc = { x: -1.2, z: 2.0, r: 1.55 };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.add(new THREE.CylinderGeometry(0.07, 0.08, 0.95, 6), "#6b4628", mat(rc.x + Math.cos(a) * rc.r, 0.47, rc.z + Math.sin(a) * rc.r));
  }
  for (const y of [0.45, 0.8]) k.add(new THREE.TorusGeometry(rc.r, 0.025, 3, 6), "#c9a46a", mat(rc.x, y, rc.z, Math.PI / 2, 0, 0));
  k.place(target(seed), mat(-4.2, 0, 3.4, 0, 0.5, 0));
  k.place(target(seed + 1), mat(-4.4, 0, -1.2, 0, 1.2, 0));
  // drill cannons facing the sea, ammunition and supplies
  for (const x of [-1.6, 1.8]) k.place(cannon(seed + x), mat(x, 0, hd + 1.1, 0, -Math.PI / 2, 0));
  for (let i = 0; i < 5; i++) k.add(new THREE.SphereGeometry(0.13, 6, 4), IRON, mat(0.1 + (i % 3) * 0.28, 0.13 + Math.floor(i / 3) * 0.22, hd + 1.0 + (i % 2) * 0.1));
  k.place(barrel(seed), mat(hw - 0.6, 0, -hd + 0.6));
  k.place(barrel(seed + 1), mat(hw - 1.3, 0, -hd + 0.6));
  k.place(crate(seed), mat(hw - 0.7, 0, -hd + 1.5, 0, 0.3, 0));
  return k.done();
}

/** A port slot that is not built yet: surveyed with stakes and rope, first piles in the water, timber and a locked sign. */
export function portPlot(seed: number): Built {
  const k = new BKit();
  const r = rng(seed);
  const stakes: [number, number][] = [[-1.6, -0.5], [1.6, -0.5], [1.6, 2.6], [-1.6, 2.6]];
  stakes.forEach(([x, z], i) => {
    k.add(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 5), "#8a6038", mat(x, 0.5, z));
    k.add(new THREE.BoxGeometry(0.02, 0.18, 0.3), i % 2 ? "#f1ede2" : "#c8322b", mat(x, 0.9, z + 0.15));
    const [nx, nz] = stakes[(i + 1) % 4]!;
    k.add(new THREE.CylinderGeometry(0.02, 0.02, 1, 3), "#c9a46a", between(V3(x, 0.7, z), V3(nx, 0.7, nz)));
  });
  for (let i = 0; i < 4; i++)
    for (const sx of [-1, 1]) {
      const top = 0.75 - i * 0.18 + (r() - 0.5) * 0.2;
      k.add(new THREE.CylinderGeometry(0.17, 0.2, top + 2.6, 7), "#5d3d24", mat(sx * 1.4, (top - 2.6) / 2, 3.6 + i * 2.4));
    }
  for (let i = 0; i < 6; i++) k.add(new THREE.BoxGeometry(3.0, 0.14, 0.3), r() < 0.5 ? "#b2834f" : "#9a7045", mat(3.0, 0.07 + Math.floor(i / 3) * 0.14, 0.2 + (i % 3) * 0.32, 0, (r() - 0.5) * 0.1, 0), 0.06);
  for (let i = 0; i < 3; i++) k.add(new THREE.CylinderGeometry(0.2, 0.2, 2.6, 8), "#8a6038", mat(3.1, 0.2 + (i === 2 ? 0.34 : 0), -0.8 + (i === 2 ? 0.2 : i * 0.4), Math.PI / 2, 0, Math.PI / 2), 0.06);
  // signpost with a gilded padlock: this port opens at a higher island level
  k.add(new THREE.CylinderGeometry(0.07, 0.08, 1.7, 6), "#6b4628", mat(-2.5, 0.85, 0.3));
  k.add(new THREE.BoxGeometry(1.1, 0.75, 0.08), "#8a5a32", mat(-2.5, 1.35, 0.36), 0.06);
  k.add(new THREE.BoxGeometry(0.34, 0.28, 0.07), GOLD, mat(-2.5, 1.3, 0.43));
  k.add(new THREE.TorusGeometry(0.1, 0.03, 4, 10, Math.PI), GOLD, mat(-2.5, 1.44, 0.43));
  return k.done();
}

function fishShape(k: Kit, x: number, y: number, z: number, ry: number, color = "#c4cfd6") {
  k.add(new THREE.IcosahedronGeometry(0.12, 0), color, mat(x, y, z, 0, ry, Math.PI / 2, 2.6, 0.9, 0.6), 0.1);
  k.add(new THREE.ConeGeometry(0.1, 0.16, 3), color, mat(x, y - 0.38, z, Math.PI, ry, 0, 1, 1, 0.4));
}

function rowboat(seed: number) {
  const k = new Kit();
  k.add(new THREE.CylinderGeometry(0.55, 0.4, 2.6, 8, 1, true, Math.PI, Math.PI), "#7a5232", mat(0, 0.5, 0, 0, 0, Math.PI / 2, 1, 1, 1), 0.06, seed);
  k.add(new THREE.BoxGeometry(2.5, 0.06, 0.9), "#b88d5a", mat(0, 0.18, 0), 0.08, seed + 1);
  for (const x of [-0.6, 0.4]) k.add(new THREE.BoxGeometry(0.12, 0.08, 1.0), "#5d3d24", mat(x, 0.34, 0));
  for (const sz of [-1, 1]) k.add(new THREE.CylinderGeometry(0.03, 0.03, 2.0, 4), "#8a6038", mat(0.1, 0.42, sz * 0.32, 0, sz * 0.3, Math.PI / 2 + 0.05));
  return k.build();
}

/** Fishing quarter layout (model space; the sea is towards +z). Shared with the scene for the boat and workers. */
export const FISHERY = {
  jetty: { x: 3.6, z: 5.6, length: 11, width: 2.2 },
  /** Where a fishing boat moors alongside the jetty (local x, z, heading). */
  boat: [6.1, 13.2, -Math.PI / 2] as [number, number, number],
  /** [x, z, facing, mode] */
  workers: [[-1.0, 2.2, Math.PI, "work"], [1.8, 2.7, Math.PI, "work"], [-2.6, 5.4, 0.6, "idle"], [3.6, 9.5, 0, "idle"]] as [number, number, number, "work" | "idle"][],
} as const;

/** Fishing quarter on the beach: huts, a smokehouse, drying racks hung with fish, a net rack, rowboats and a jetty. */
export function fishery(seed: number): Built {
  const r = rng(seed);
  const k = new BKit();
  const hut: HouseSpec = { w: 3.0, d: 2.6, floors: 1, stoneLower: false, plaster: "#c9aa7c", roof: "#7a5232", shutter: "#2f5d7a", porch: true };
  k.placeBuilt(house(seed, { ...hut, chimney: true }), mat(-3.4, 0, -2.4, 0, 0.18, 0));
  k.placeBuilt(house(seed + 1, { ...hut, plaster: "#d2b88c", roof: "#8b5a36", shutter: "#7a2e22" }), mat(2.4, 0, -3.0, 0, -0.22, 0));
  // smokehouse: squat stone hut with a tall chimney
  stoneBox(k, 2.4, 2.0, 2.2, mat(6.0, 1.0, -0.6), STONE_DARK, seed + 2);
  k.add(prism(2.6, 2.6, 0.9), "#5a4a3a", mat(6.0, 2.0, -0.6), 0.06);
  stoneBox(k, 0.55, 1.4, 0.55, mat(6.6, 2.6, -1.0), STONE_DARK, seed + 3);
  k.add(new THREE.BoxGeometry(0.7, 1.0, 0.08), "#3a2a1e", mat(6.0, 0.6, 0.52));
  k.smokes.push(V3(6.6, 3.45, -1.0));
  // drying racks hung with fish
  for (const [rx, rz] of [[-1.0, 1.0], [1.8, 1.5]] as const) {
    for (const sx of [-1, 1]) k.add(new THREE.CylinderGeometry(0.05, 0.06, 1.8, 5), BEAM, mat(rx + sx * 1.0, 0.9, rz));
    k.add(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 5), BEAM, mat(rx, 1.75, rz, 0, 0, Math.PI / 2));
    for (let i = 0; i < 7; i++) fishShape(k, rx - 0.8 + i * 0.27, 1.45 - (i % 2) * 0.05, rz, r() * 0.6, i % 3 === 2 ? "#d99a5a" : "#c4cfd6");
  }
  // net rack: three poles and a draped net (thin strips)
  for (const nz of [-0.8, 0.8, 2.4]) k.add(new THREE.CylinderGeometry(0.05, 0.06, 2.0, 5), BEAM, mat(-5.2, 1.0, nz + 0.6));
  for (let i = 0; i < 7; i++) k.add(new THREE.BoxGeometry(0.03, 0.03, 3.2), "#3a4a3c", mat(-5.15, 0.4 + i * 0.22, 1.4));
  for (let i = 0; i < 9; i++) k.add(new THREE.BoxGeometry(0.03, 1.4, 0.03), "#3a4a3c", mat(-5.15, 1.05, -0.2 + i * 0.4));
  for (let i = 0; i < 6; i++) k.add(new THREE.SphereGeometry(0.1, 6, 4), i % 2 ? "#e8592b" : "#f2c94c", mat(-5.1, 1.75, -0.1 + i * 0.6));
  // rowboats pulled up on the sand, fish barrels, a basket and the sign
  k.place(rowboat(seed + 4), mat(-2.4, 0.05, 4.4, 0.05, 0.4, 0.08));
  k.place(rowboat(seed + 5), mat(0.4, 0.05, 5.1, -0.06, -0.3, -0.1));
  for (let i = 0; i < 4; i++) {
    const bx = 4.4 + (i % 2) * 0.8;
    const bz = 1.6 + Math.floor(i / 2) * 0.8;
    k.place(barrel(seed + 6 + i), mat(bx, 0, bz));
    for (let f = 0; f < 3; f++) fishShape(k, bx - 0.12 + f * 0.12, 1.12, bz, f, "#b9c4cb");
  }
  k.add(new THREE.CylinderGeometry(0.35, 0.28, 0.4, 10), "#c9a46a", mat(3.2, 0.2, 2.4), 0.08);
  k.place(crate(seed + 10), mat(-4.0, 0, 3.2, 0, 0.5, 0, 0.8));
  k.add(new THREE.CylinderGeometry(0.06, 0.07, 1.7, 6), BEAM, mat(-0.2, 0.85, -0.8));
  k.add(new THREE.BoxGeometry(1.1, 0.6, 0.08), "#8a5a32", mat(-0.2, 1.45, -0.74), 0.06);
  fishShape(k, -0.2, 1.62, -0.68, Math.PI / 2, GOLD);
  // (the jetty is placed by the scene at sea level, see FISHERY.jetty)
  return k.done();
}

function log(k: Kit, len: number, rad: number, m: THREE.Matrix4, seed: number) {
  const g = new Kit();
  g.add(new THREE.CylinderGeometry(rad, rad * 1.05, len, 8), "#6e4b2c", mat(0, 0, 0, 0, 0, Math.PI / 2), 0.08, seed);
  for (const sx of [-1, 1]) g.add(new THREE.CylinderGeometry(rad * 0.92, rad * 0.92, 0.02, 8), "#e2c48e", mat((sx * len) / 2, 0, 0, 0, 0, Math.PI / 2), 0.04, seed + 1);
  k.place(g.build(), m);
}

/** Lumber Camp layout (model space, faces +z). Shared with the scene for the woodcutters. */
export const LUMBER = {
  /** [x, z, facing, mode]: "chop" swings an axe (at the chopping block or a log), "work" works the saw. */
  workers: [[-0.75, 2.75, Math.PI / 2, "chop"], [3.3, -0.4, Math.PI, "work"], [-4.9, 3.7, -1.97, "chop"]] as [number, number, number, "chop" | "work"][],
  /** Where the felled wood leaves for the village (the camp's gate onto the path). */
  gate: [1.2, 4.6] as [number, number],
} as const;

/** Lumber Camp at the forest's edge: a log lodge, an open saw shed, stacked logs, firewood, a cart and fresh stumps. */
export function lumberCamp(seed: number): Built {
  const r = rng(seed);
  const k = new BKit();
  // woodcutters' lodge: stone footing, dark timber walls, a smoking chimney
  k.placeBuilt(house(seed, { w: 4.2, d: 3.0, floors: 1, stoneLower: true, plaster: "#a87a4c", roof: "#5d4a32", shutter: "#3c6e47", chimney: true, porch: true }), mat(-2.4, 0, -2.4, 0, 0.08, 0));
  // open saw shed: posts, a plank roof, a trestle with a log being sawn
  const sx = 3.1;
  const sz = -1.3;
  for (const [dx, dz] of [[-1.7, -1.3], [1.7, -1.3], [1.7, 1.3], [-1.7, 1.3]] as const) k.add(new THREE.CylinderGeometry(0.1, 0.12, 2.4, 6), BEAM, mat(sx + dx, 1.2, sz + dz), 0.06, seed + dx * 7);
  for (const dz of [-1.3, 1.3]) k.add(new THREE.BoxGeometry(3.7, 0.16, 0.16), BEAM, mat(sx, 2.36, sz + dz));
  for (const side of [-1, 1]) k.add(new THREE.BoxGeometry(4.1, 0.1, 1.9), "#7a5232", mat(sx, 2.75, sz + side * 0.82, side * 0.42, 0, 0), 0.1, seed + side);
  k.add(new THREE.CylinderGeometry(0.1, 0.1, 4.2, 6), "#5d3d24", mat(sx, 3.12, sz, 0, 0, Math.PI / 2));
  for (const dx of [-1.1, 1.1]) {
    k.add(new THREE.BoxGeometry(0.1, 0.9, 0.1), WOOD, mat(sx + dx, 0.45, sz + 0.2, 0.35, 0, 0));
    k.add(new THREE.BoxGeometry(0.1, 0.9, 0.1), WOOD, mat(sx + dx, 0.45, sz - 0.2, -0.35, 0, 0));
  }
  log(k, 3.0, 0.24, mat(sx, 0.98, sz), seed + 3);
  k.add(new THREE.BoxGeometry(0.03, 0.9, 0.5), "#c9ccd1", mat(sx + 0.3, 1.1, sz + 0.05, 0, 0, 0.1));
  for (let i = 0; i < 9; i++) k.add(new THREE.BoxGeometry(0.12, 0.02, 0.12), "#e2c48e", mat(sx - 0.6 + r() * 1.6, 0.02, sz + (r() - 0.5) * 1.4, 0, r() * 3, 0));
  // stacked logs: two pyramids of trunks
  for (const [px, pz, len] of [[-4.4, 0.4, 2.8], [5.6, 2.0, 2.6]] as const) {
    let n = 0;
    for (let row = 0; row < 3; row++)
      for (let i = 0; i < 3 - row; i++) log(k, len, 0.22, mat(px, 0.22 + row * 0.38, pz - 0.44 + i * 0.44 + row * 0.22, 0, Math.PI / 2, 0), seed + 10 + n++);
    for (const dz of [-0.75, 0.75]) k.add(new THREE.CylinderGeometry(0.06, 0.07, 1.4, 5), BEAM, mat(px, 0.7, pz + dz * 1.15));
  }
  // firewood stacked against the lodge, the chopping block with an axe, split pieces
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 7; i++) k.add(new THREE.BoxGeometry(0.18, 0.18, 0.5), i % 3 ? "#9b6b3e" : "#b88d5a", mat(-3.9 + i * 0.2, 0.09 + row * 0.18, -0.55, 0, 0, (r() - 0.5) * 0.2), 0.08, seed + row * 7 + i);
  k.place(stump(seed + 30), mat(0.15, 0, 2.75, 0, 0, 0, 1.4, 1.1, 1.4));
  k.add(new THREE.CylinderGeometry(0.03, 0.035, 0.75, 5), "#8a6038", mat(0.25, 0.85, 2.7, 0, 0, -0.9));
  k.add(new THREE.BoxGeometry(0.05, 0.2, 0.16), "#9aa0a6", mat(0.0, 0.6, 2.7, 0, 0, -0.9));
  for (let i = 0; i < 6; i++) k.add(new THREE.BoxGeometry(0.16, 0.14, 0.42), "#b88d5a", mat(0.6 + r() * 1.2, 0.07, 2.2 + r() * 1.4, 0, r() * 3, Math.PI / 2), 0.08, seed + 40 + i);
  // a log cart for the haul to the village
  const cx = 2.6;
  const cz = 3.2;
  k.add(new THREE.BoxGeometry(2.2, 0.12, 1.2), "#8a6038", mat(cx, 0.62, cz), 0.06, seed + 5);
  for (const dz of [-0.62, 0.62]) {
    k.add(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 10), "#5d3d24", mat(cx - 0.3, 0.42, cz + dz, Math.PI / 2, 0, 0), 0.05);
    k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 6), IRON, mat(cx - 0.3, 0.42, cz + dz, Math.PI / 2, 0, 0));
  }
  for (const dz of [-0.3, 0.3]) k.add(new THREE.BoxGeometry(1.6, 0.06, 0.06), "#8a6038", mat(cx + 1.7, 0.45, cz + dz, 0, 0, 0.25));
  for (let i = 0; i < 3; i++) log(k, 2.0, 0.18, mat(cx, 0.86 + (i === 2 ? 0.3 : 0), cz - 0.2 + (i % 2) * 0.4 - (i === 2 ? 0.2 : 0)), seed + 50 + i);
  // fresh stumps where trees were felled, a tool rack and the camp sign
  for (const [x, z] of [[-6.0, -1.6], [-5.6, 3.4], [6.3, -1.0], [0.6, -4.2], [-1.6, 4.6]] as const) k.place(stump(seed + 60 + x), mat(x, 0, z, 0, r() * 3, 0));
  for (const dx of [-0.6, 0.6]) k.add(new THREE.BoxGeometry(0.1, 1.2, 0.1), WOOD, mat(-0.1 + dx, 0.6, -1.0));
  k.add(new THREE.BoxGeometry(1.4, 0.08, 0.1), WOOD, mat(-0.1, 1.05, -1.0));
  for (let i = 0; i < 3; i++) {
    k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 5), "#8a6038", mat(-0.5 + i * 0.4, 0.62, -0.92, 0.12, 0, 0));
    k.add(new THREE.BoxGeometry(0.04, 0.16, 0.22), "#9aa0a6", mat(-0.5 + i * 0.4, 1.0, -0.86, 0.12, 0, 0));
  }
  k.add(new THREE.CylinderGeometry(0.06, 0.07, 1.7, 6), BEAM, mat(LUMBER.gate[0] + 0.9, 0.85, LUMBER.gate[1] - 0.2));
  k.add(new THREE.BoxGeometry(1.1, 0.6, 0.08), "#8a5a32", mat(LUMBER.gate[0] + 0.9, 1.45, LUMBER.gate[1] - 0.14), 0.06);
  k.add(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 5), "#d9b27a", mat(LUMBER.gate[0] + 0.9, 1.45, LUMBER.gate[1] - 0.08, 0, 0, 0.7));
  k.add(new THREE.BoxGeometry(0.04, 0.16, 0.2), "#c9ccd1", mat(LUMBER.gate[0] + 1.12, 1.62, LUMBER.gate[1] - 0.08, 0, 0, 0.7));
  return k.done();
}

/** Marketplace: an open market hall on a stone platform — timber columns, a tiled roof, counters stacked with fish, logs and sacks. */
export function marketplace(seed: number): Built {
  const r = rng(seed);
  const k = new BKit();
  const w = 5.4;
  const d = 3.8;
  stoneBox(k, w + 0.6, 0.3, d + 0.6, mat(0, 0.15, 0), STONE, seed);
  for (const sx of [-1, 0, 1])
    for (const sz of [-1, 1]) k.add(new THREE.CylinderGeometry(0.14, 0.16, 2.6, 8), BEAM, mat((sx * w) / 2, 1.6, (sz * d) / 2), 0.06, seed + sx * 3 + sz);
  for (const sz of [-1, 1]) k.add(new THREE.BoxGeometry(w + 0.3, 0.18, 0.2), BEAM, mat(0, 2.9, (sz * d) / 2));
  tiledRoof(k, w + 0.2, d + 0.2, 1.4, 0.35, "#b5482a", "#e9d9b4", 2.95, seed + 1);
  // counters: fish on ice, logs, sacks of flour, a weighing scale
  for (const [x, z, ry] of [[-1.5, 0.9, 0], [1.4, 0.9, 0], [0, -1.0, Math.PI]] as const) {
    k.add(new THREE.BoxGeometry(2.0, 0.85, 0.75), WOOD, mat(x, 0.72, z, 0, ry, 0), 0.06, seed + x * 10);
    k.add(new THREE.BoxGeometry(2.04, 0.06, 0.8), "#6b4628", mat(x, 1.17, z, 0, ry, 0));
  }
  for (let i = 0; i < 6; i++) fishShape(k, -2.2 + i * 0.28, 1.27, 0.9, Math.PI / 2 + r() * 0.4, i % 3 === 2 ? "#d99a5a" : "#c4cfd6");
  for (let i = 0; i < 3; i++) log(k, 1.4, 0.13, mat(1.4, 1.33 + (i === 2 ? 0.22 : 0), 0.78 + (i % 2) * 0.26 - (i === 2 ? 0.13 : 0)), seed + 20 + i);
  for (let i = 0; i < 3; i++) k.add(new THREE.SphereGeometry(0.22, 7, 5), "#e3d1a8", mat(-0.6 + i * 0.5, 1.38, -1.0, 0, 0, 0, 1, 0.8, 1), 0.08, seed + 30 + i);
  k.add(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 5), IRON, mat(0.7, 1.5, -1.0));
  k.add(new THREE.BoxGeometry(0.6, 0.03, 0.03), IRON, mat(0.7, 1.8, -1.0));
  for (const sx of [-1, 1]) k.add(new THREE.CylinderGeometry(0.12, 0.1, 0.04, 8), GOLD, mat(0.7 + sx * 0.28, 1.62, -1.0));
  // goods outside: barrels, crates, a fish basket
  for (let i = 0; i < 3; i++) k.place(barrel(seed + 40 + i), mat(-w / 2 - 0.6, 0, -1.0 + i * 0.8));
  k.place(crate(seed + 50), mat(w / 2 + 0.7, 0, 0.8, 0, 0.4, 0));
  k.place(crate(seed + 51), mat(w / 2 + 0.6, 0, -0.4, 0, -0.2, 0, 0.8));
  k.add(new THREE.CylinderGeometry(0.35, 0.28, 0.4, 10), "#c9a46a", mat(w / 2 + 0.4, 0.2, 1.8), 0.08);
  // hanging sign with a gold coin over the front
  k.add(new THREE.BoxGeometry(1.3, 0.55, 0.08), "#8a5a32", mat(0, 2.45, d / 2 + 0.12), 0.06);
  k.add(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 14), GOLD, mat(0, 2.45, d / 2 + 0.18, Math.PI / 2, 0, 0));
  k.flagPole(w / 2, 2.9, -d / 2, 1.6);
  return k.done();
}

/** Marketplace layout (model space): where the traders stand. [x, z, facing] */
export const MARKET = { traders: [[-1.5, 0.3, 0], [1.4, 0.3, 0], [0, -0.4, Math.PI]] as [number, number, number][] } as const;

export { cannon, chest };
