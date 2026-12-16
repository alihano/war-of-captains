/**
 * Procedural low-poly model kit for the 3D island. Every model is built from primitives, painted with per-face vertex
 * colours (slight random jitter gives a hand-painted look) and merged into one BufferGeometry per model.
 * Local frames: y up, models stand on y = 0; ships point their bow along +x; piers run along +z.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { noise3, rng, smoothstep } from "./noise";

export type PaintFn = (p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color) => void;
/** A colour, a function of position/normal, or "keep" to use the geometry's own colour attribute. */
export type Paint = THREE.ColorRepresentation | PaintFn | "keep";

export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
}

/** Matrix that places a unit-height, y-aligned primitive between two points. */
export function between(a: THREE.Vector3, b: THREE.Vector3) {
  const dir = b.clone().sub(a);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, dir.length(), 1));
}

export class Kit {
  private parts: THREE.BufferGeometry[] = [];
  /** How many parts are in it (an empty kit can't be built). */
  get size() {
    return this.parts.length;
  }

  /** `perFace`: evaluate a paint function once per triangle (at its centroid) for blocky stone, tiles, planks. */
  add(g: THREE.BufferGeometry, paint: Paint, m?: THREE.Matrix4, jitter = 0.06, seed = 1, perFace = false) {
    const geo = g.index ? g.toNonIndexed() : g.clone();
    if (m) geo.applyMatrix4(m);
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && !(paint === "keep" && k === "color")) geo.deleteAttribute(k);
    geo.computeVertexNormals();
    const pos = geo.getAttribute("position");
    const nor = geo.getAttribute("normal");
    const own = paint === "keep" ? geo.getAttribute("color") : null;
    const base = typeof paint === "function" || paint === "keep" ? null : new THREE.Color(paint);
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const r = rng(seed * 7919 + pos.count);
    for (let f = 0; f < pos.count; f += 3) {
      const j = 1 + (r() - 0.5) * jitter * 2;
      if (perFace && typeof paint === "function") {
        p.fromBufferAttribute(pos, f).add(n.fromBufferAttribute(pos, f + 1)).add(n.fromBufferAttribute(pos, f + 2)).multiplyScalar(1 / 3);
        n.fromBufferAttribute(nor, f);
        paint(p, n, c);
        for (let v = f; v < f + 3; v++) cols.set([c.r * j, c.g * j, c.b * j], v * 3);
        continue;
      }
      for (let v = f; v < f + 3 && v < pos.count; v++) {
        if (base) c.copy(base);
        else if (own) c.fromBufferAttribute(own, v);
        else {
          p.fromBufferAttribute(pos, v);
          n.fromBufferAttribute(nor, v);
          (paint as PaintFn)(p, n, c);
        }
        cols[v * 3] = c.r * j;
        cols[v * 3 + 1] = c.g * j;
        cols[v * 3 + 2] = c.b * j;
      }
    }
    geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    this.parts.push(geo);
    return this;
  }

  /** Adds an already painted geometry (e.g. another model) with a transform. */
  place(g: THREE.BufferGeometry, m: THREE.Matrix4) {
    this.parts.push(g.clone().applyMatrix4(m));
    return this;
  }

  get empty() {
    return this.parts.length === 0;
  }

  build() {
    const g = mergeGeometries(this.parts, false);
    if (!g) throw new Error("Kit.build: incompatible parts");
    for (const p of this.parts) p.dispose();
    this.parts = [];
    return g;
  }
}

export const col = (hex: string) => new THREE.Color(hex);
export const shade = (hex: string, k: number) => col(hex).multiplyScalar(k);

/** Geometry with explicit per-vertex colours from a list of coloured triangles. */
export function triangles(tris: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color][]) {
  const pos = new Float32Array(tris.length * 9);
  const cols = new Float32Array(tris.length * 9);
  tris.forEach(([a, b, c, k], i) => {
    pos.set([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z], i * 9);
    cols.set([k.r, k.g, k.b, k.r, k.g, k.b, k.r, k.g, k.b], i * 9);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  return g;
}

// ---- nature ----------------------------------------------------------------------------------

const ROCK = col("#7a7068");
const ROCK_DARK = col("#4e4743");
const MOSS = col("#6a9638");
export const rockPaint: PaintFn = (p, n, out) => {
  const v = noise3(p.x * 0.9, p.y * 0.9, p.z * 0.9, 5);
  out.copy(ROCK_DARK).lerp(ROCK, 0.45 + v * 0.55);
  out.lerp(MOSS, smoothstep(0.78, 0.97, n.y) * smoothstep(0.45, 0.75, v) * 0.85);
};

/** A lumpy boulder of radius ≈ 1 resting on y ≈ −0.35. */
export function rockGeometry(seed: number, detail = 1) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const pos = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 0.7 + noise3(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3, seed) * 0.5 + noise3(v.x * 3.1, v.y * 3.1 + seed, v.z * 3.1, seed + 1) * 0.14;
    v.multiplyScalar(k);
    if (v.y < -0.35) v.y = -0.35 + (v.y + 0.35) * 0.25;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

function frond(L: number, lift: number, droop: number, W: number, seed: number) {
  const r = rng(seed);
  const S = 9;
  const tris: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color][] = [];
  const rows: THREE.Vector3[][] = [];
  for (let s = 0; s <= S; s++) {
    const u = s / S;
    const x = L * u;
    const y = lift * u - droop * u * u;
    const w = W * Math.sin(Math.PI * Math.min(1, u * 1.06 + 0.04)) * (1 - 0.3 * u);
    rows.push([new THREE.Vector3(x, y - 0.22 * w, -w), new THREE.Vector3(x, y + 0.08 * w, 0), new THREE.Vector3(x, y - 0.22 * w, w)]);
  }
  const dark = col("#2f6a24");
  const mid = col("#5aa337");
  const tip = col("#a3d35a");
  for (let s = 0; s < S; s++) {
    const u = (s + 0.5) / S;
    const k = (u < 0.5 ? dark.clone().lerp(mid, u * 2) : mid.clone().lerp(tip, (u - 0.5) * 2)).multiplyScalar(0.9 + r() * 0.2);
    const [a0, a1, a2] = rows[s]!;
    const [b0, b1, b2] = rows[s + 1]!;
    const left = k.clone().multiplyScalar(0.92);
    tris.push([a0!, b0!, b1!, left], [a0!, b1!, a1!, left], [a1!, b1!, b2!, k], [a1!, b2!, a2!, k]);
  }
  return triangles(tris);
}

/** A leaning coconut palm. Returns the geometry; the crown sits at `height`. */
export function palm(seed: number) {
  const r = rng(seed);
  const k = new Kit();
  const H = 5 + r() * 2.4;
  const lean = 0.8 + r() * 2;
  const la = r() * Math.PI * 2;
  const P = (t: number) => new THREE.Vector3(Math.cos(la) * lean * t * t, H * t, Math.sin(la) * lean * t * t);
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const rad = 0.3 * (1 - (0.42 * i) / segs);
    k.add(new THREE.CylinderGeometry(rad * 0.8, rad * 1.06, 1, 7, 1), i % 2 ? "#a07a4a" : "#87643d", between(P(i / segs), P((i + 1) / segs)), 0.05, seed + i);
  }
  const top = P(1);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1 + r();
    k.add(new THREE.IcosahedronGeometry(0.21, 0), "#5a3a1e", mat(top.x + Math.cos(a) * 0.27, top.y - 0.28, top.z + Math.sin(a) * 0.27));
  }
  const fronds = 9 + Math.floor(r() * 3);
  for (let f = 0; f < fronds; f++) {
    const az = (f / fronds) * Math.PI * 2 + (r() - 0.5) * 0.45;
    k.add(frond(3.2 + r() * 1.2, 0.5 + r() * 0.7, 1.8 + r() * 1.0, 0.6 + r() * 0.2, seed * 31 + f), "keep", mat(top.x, top.y, top.z, 0, az, (r() - 0.5) * 0.25), 0.03, f);
  }
  return { geometry: k.build(), height: H };
}

/** A unit icosphere pushed in and out by noise, so leaf clumps read as foliage rather than balls. */
function lumpy(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + (noise3(v.x * 1.7 + seed, v.y * 1.7, v.z * 1.7) - 0.5) * 0.5;
    pos.setXYZ(i, v.x * k, v.y * k * (v.y < -0.3 ? 0.8 : 1), v.z * k);
  }
  return g;
}

/** A leafy broadleaf tree for the western forest: a bent trunk, a few boughs and a lumpy canopy, lit on top. */
export function broadleaf(seed: number) {
  const r = rng(seed);
  const k = new Kit();
  const H = 3.4 + r() * 1.8;
  const lean = 0.2 + r() * 0.5;
  const la = r() * Math.PI * 2;
  const P = (t: number) => new THREE.Vector3(Math.cos(la) * lean * t, H * t, Math.sin(la) * lean * t);
  const bark = ["#6b4a2e", "#7a5636"] as const;
  for (let i = 0; i < 4; i++) {
    const rad = 0.34 - i * 0.05;
    k.add(new THREE.CylinderGeometry(rad * 0.85, rad, 1, 7), bark[i % 2]!, between(P(i / 4), P((i + 1) / 4)), 0.05, seed + i);
  }
  k.add(new THREE.ConeGeometry(0.62, 0.7, 7), "#5f4128", mat(0, 0.25, 0), 0.06, seed);
  const top = P(1);
  const blobs: THREE.Vector3[] = [top.clone().add(new THREE.Vector3(0, 0.9, 0))];
  const boughs = 3 + Math.floor(r() * 2);
  for (let i = 0; i < boughs; i++) {
    const a = (i / boughs) * Math.PI * 2 + r() * 0.8;
    const from = P(0.62 + r() * 0.25);
    const end = top.clone().add(new THREE.Vector3(Math.cos(a) * (1.1 + r() * 0.5), 0.2 + r() * 0.6, Math.sin(a) * (1.1 + r() * 0.5)));
    k.add(new THREE.CylinderGeometry(0.07, 0.12, 1, 5), bark[1], between(from, end), 0.05, seed + 10 + i);
    blobs.push(end);
  }
  const tones = [["#2f6a24", "#7cb84a"], ["#2a5f22", "#6aa83e"], ["#3a7a28", "#93c455"]] as const;
  const [dark, light] = tones[Math.floor(r() * tones.length)]!.map(col) as [THREE.Color, THREE.Color];
  blobs.forEach((c, i) => {
    const s = (i === 0 ? 1.55 : 1.15) + r() * 0.45;
    const tint = 0.9 + r() * 0.2;
    k.add(lumpy(seed * 13 + i * 7), (_p, n, out) => out.copy(dark).lerp(light, smoothstep(-0.7, 0.95, n.y)).multiplyScalar(tint), mat(c.x, c.y, c.z, 0, r() * 6.28, 0, s, s * 0.82, s), 0.12, seed + 20 + i);
  });
  return { geometry: k.build(), height: top.y + 1.6 };
}

/** A felled tree's stump with its cut face showing. */
export function stump(seed: number) {
  const r = rng(seed);
  const k = new Kit();
  const rad = 0.28 + r() * 0.12;
  const h = 0.35 + r() * 0.25;
  k.add(new THREE.CylinderGeometry(rad, rad * 1.35, h, 8), "#6b4a2e", mat(0, h / 2, 0), 0.08, seed);
  k.add(new THREE.CylinderGeometry(rad * 0.94, rad * 0.94, 0.03, 8), "#e2c48e", mat(0, h + 0.01, 0), 0.04, seed + 1);
  k.add(new THREE.CylinderGeometry(rad * 0.45, rad * 0.45, 0.035, 8), "#c9a46a", mat(0, h + 0.012, 0));
  return k.build();
}

/** A clump of 3–4 leafy blobs. */
export function bush(seed: number) {
  const r = rng(seed);
  const k = new Kit();
  const greens = ["#4f8f2f", "#67a63a", "#3f7a28", "#7bb646"];
  const n = 3 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const s = 0.55 + r() * 0.45;
    k.add(new THREE.IcosahedronGeometry(1, 0), greens[Math.floor(r() * greens.length)]!, mat((r() - 0.5) * 1.3, s * 0.6, (r() - 0.5) * 1.3, r(), r(), r(), s, s * 0.8, s), 0.1, seed + i);
  }
  return k.build();
}

/** A tuft of grass blades (≈ 0.6 tall). */
export function grassTuft(seed: number) {
  const r = rng(seed);
  const tris: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color][] = [];
  const greens = [col("#5f9a32"), col("#7fb43f"), col("#4d8a2c"), col("#9ac652")];
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    const lean = 0.12 + r() * 0.25;
    const h = 0.4 + r() * 0.35;
    const w = 0.07 + r() * 0.04;
    const ox = (r() - 0.5) * 0.25;
    const oz = (r() - 0.5) * 0.25;
    const px = -Math.sin(a) * w;
    const pz = Math.cos(a) * w;
    tris.push([new THREE.Vector3(ox - px, 0, oz - pz), new THREE.Vector3(ox + px, 0, oz + pz), new THREE.Vector3(ox + Math.cos(a) * lean, h, oz + Math.sin(a) * lean), greens[Math.floor(r() * greens.length)]!]);
  }
  return triangles(tris);
}

/** Three small white blossoms on a leafy base; tinted per instance. */
export function flowers(seed: number) {
  const r = rng(seed);
  const k = new Kit();
  k.add(new THREE.IcosahedronGeometry(0.22, 0), "#5c9636", mat(0, 0.1, 0, 0, 0, 0, 1, 0.5, 1), 0.08, seed);
  for (let i = 0; i < 3; i++) k.add(new THREE.IcosahedronGeometry(0.09, 0), "#ffffff", mat((r() - 0.5) * 0.35, 0.22 + r() * 0.1, (r() - 0.5) * 0.35), 0.02, seed + i);
  return k.build();
}

// ---- small props -----------------------------------------------------------------------------

export function crate(seed: number) {
  const k = new Kit();
  k.add(new THREE.BoxGeometry(0.8, 0.8, 0.8), "#b68650", mat(0, 0.4, 0), 0.12, seed);
  for (const y of [0.08, 0.72]) k.add(new THREE.BoxGeometry(0.84, 0.1, 0.84), "#7a5530", mat(0, y, 0));
  k.add(new THREE.BoxGeometry(0.84, 0.84, 0.1), "#8a6038", mat(0, 0.4, 0, 0, 0, Math.PI / 4, 1, 1.25, 1));
  return k.build();
}

export function barrel(seed: number) {
  const k = new Kit();
  k.add(new THREE.CylinderGeometry(0.33, 0.33, 0.95, 10), "#9c6b3c", mat(0, 0.48, 0), 0.1, seed);
  k.add(new THREE.CylinderGeometry(0.38, 0.38, 0.4, 10), "#a8774a", mat(0, 0.48, 0), 0.08, seed + 1);
  for (const y of [0.18, 0.78]) k.add(new THREE.CylinderGeometry(0.37, 0.37, 0.07, 10), "#4b4f55", mat(0, y, 0));
  k.add(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 10), "#6b4628", mat(0, 0.96, 0));
  return k.build();
}

/** A coil of rope. */
export function ropeCoil(seed: number) {
  const k = new Kit();
  for (let i = 0; i < 3; i++) k.add(new THREE.TorusGeometry(0.28 - i * 0.04, 0.05, 4, 12), "#c9a46a", mat(0, 0.05 + i * 0.08, 0, Math.PI / 2, 0, 0), 0.06, seed + i);
  return k.build();
}

