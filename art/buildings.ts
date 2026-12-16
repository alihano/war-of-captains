/**
 * Buildings as small 3D models rasterized in the three-quarter view. Model origin = the ground point at the
 * centre of the building's front (south) edge — the anchor used by `src/game/island/layout.ts`.
 * Each building renders twice: the day sprite and a "lights" mask (lit windows, lanterns) shown at night.
 */
import type { Raster } from "./lib/raster";
import { onLine, shadeRamp, WATERLINE } from "./lib/raster";
import { Model, renderModel, type Frag, type Material } from "./lib/model";
import { C, hexNum, RAMP, rampNum } from "./palette";

const R = {
  plaster: rampNum(RAMP.cloth),
  wood: rampNum(RAMP.wood),
  plank: rampNum(RAMP.plank),
  roof: rampNum(RAMP.roof),
  stone: rampNum(RAMP.stone),
  brass: rampNum(RAMP.brass),
  iron: rampNum(RAMP.iron),
  teal: rampNum(RAMP.teal),
  leaf: rampNum(RAMP.leaf),
};
const INK = hexNum(C.ink);
const GLASS = hexNum(C.glass);
const GLASS_HI = hexNum(C.glassHi);
const LIT = hexNum(C.lantern);
const LIT_HI = hexNum(C.lanternHi);
const DARK = hexNum("#1f140c");
const FOAM = hexNum(C.foam);

/** When true, materials emit only light sources (windows, lanterns); everything else is a black matte. */
let LIGHTS = false;
const MATTE = 0x000000;
const lit = (c: number) => (LIGHTS ? MATTE : c);

const I = (f: Frag) => f.a[2]!;

// ---------------------------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------------------------

/** Horizontal planks along u, seams every `w` px of v. */
const planks =
  (ramp: number[], w = 3, offset = 0): Material =>
  (f) => {
    const seam = onLine(f.a[1]! / w, f.g[1]! / w);
    const butt = onLine((f.a[0]! + Math.floor(f.a[1]! / w) * 7) / 16, f.g[0]! / 16);
    return lit(shadeRamp(ramp, I(f), f.x, f.y, 0.4, offset + (seam ? -1.2 : butt ? -0.6 : 0)));
  };

/** Stone blocks (u, v), staggered rows. */
const stoneBlocks =
  (bw = 7, bh = 4): Material =>
  (f) => {
    const row = Math.floor(f.a[1]! / bh);
    const u = f.a[0]! + (row % 2 ? bw / 2 : 0);
    const mortar = onLine(f.a[1]! / bh, f.g[1]! / bh) || onLine(u / bw, f.g[0]! / bw);
    const tone = ((Math.floor(u / bw) * 31 + row * 17) % 5) / 5;
    return lit(shadeRamp(R.stone, I(f), f.x, f.y, 0.3, mortar ? -1.5 : tone > 0.6 ? 0.4 : tone < 0.2 ? -0.4 : 0));
  };

/** Shingle rows down the slope (v), staggered seams along u, a few weathered shingles, lit eave edge. */
const shingles =
  (ramp: number[], slopeLen = 99): Material =>
  (f) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    const row = Math.floor(v / 3);
    const rowLine = onLine(v / 3, f.g[1]! / 3);
    const cell = Math.floor((u + (row % 2) * 2) / 4);
    const seam = onLine((u + (row % 2) * 2) / 4, f.g[0]! / 4);
    const weathered = ((cell * 73 + row * 151) % 17) / 17;
    if (v > slopeLen - 1.2) return lit(ramp[ramp.length - 1]!);
    const offset = rowLine ? -1 : seam ? -0.5 : weathered > 0.86 ? -0.7 : weathered < 0.08 ? 0.4 : 0;
    return lit(shadeRamp(ramp, I(f), f.x, f.y, 0.35, offset));
  };

/** Darkens the top of a wall where the roof overhang shades it. */
const eaveShadow =
  (mat: Material, top: number, depth = 3): Material =>
  (f) => {
    const c = mat(f);
    if (LIGHTS || c < 0 || f.a[1]! < top - depth) return c;
    for (const r of [R.plaster, R.wood, R.stone, R.plank]) {
      const k = r.indexOf(c);
      if (k > 0) return r[k - 1]!;
    }
    return c;
  };

const flat =
  (ramp: number[], offset = 0, dither = 0): Material =>
  (f) =>
    lit(shadeRamp(ramp, I(f), f.x, f.y, dither, offset));

interface Opening {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  kind: "window" | "door" | "arch" | "slit" | "round";
}

/** Plaster wall with timber framing and openings (windows glow in the lights pass). */
function timberWall(openings: Opening[], beams: number[], beamV: number[]): Material {
  return (f) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    for (const o of openings) {
      if (u < o.u0 || u > o.u1 || v < o.v0 || v > o.v1) continue;
      return opening(f, o, u, v);
    }
    const nearBeam = beams.some((b) => Math.abs(u - b) < 1.2) || beamV.some((b) => Math.abs(v - b) < 1.1);
    if (nearBeam) return lit(shadeRamp(R.wood, I(f), f.x, f.y, 0, 0.6));
    return lit(shadeRamp(R.plaster, I(f), f.x, f.y, 0.4, 0.4));
  };
}

function opening(f: Frag, o: Opening, u: number, v: number) {
  const fu = Math.min(u - o.u0, o.u1 - u);
  const fv = Math.min(v - o.v0, o.v1 - v);
  const frame = fu < 1.1 || fv < 1.1;
  if (o.kind === "door" || o.kind === "arch") {
    if (o.kind === "arch") {
      const cu = (o.u0 + o.u1) / 2;
      const r = (o.u1 - o.u0) / 2;
      const top = o.v1 - r;
      if (v > top && Math.hypot(u - cu, v - top) > r) return -1;
      if (v > top && Math.hypot(u - cu, v - top) > r - 1.2) return lit(R.stone[1]!);
    }
    if (frame) return lit(R.wood[1]!);
    if (Math.abs(v - (o.v0 + (o.v1 - o.v0) * 0.3)) < 0.8 || Math.abs(v - (o.v0 + (o.v1 - o.v0) * 0.72)) < 0.8) return lit(R.iron[1]!);
    if (o.kind === "door" && Math.abs(u - (o.u1 - 2.5)) < 0.8 && Math.abs(v - (o.v0 + (o.v1 - o.v0) * 0.5)) < 0.8) return lit(R.brass[3]!);
    return lit(shadeRamp(R.plank, I(f), f.x, f.y, 0.2, onLine(u / 2.5, f.g[0]! / 2.5) ? -1.5 : -0.6));
  }
  if (frame) return lit(R.wood[1]!);
  if (o.kind === "slit") return LIGHTS ? LIT : DARK;
  // glass with mullions; lit at night
  const mid = Math.abs(u - (o.u0 + o.u1) / 2) < 0.6 || Math.abs(v - (o.v0 + o.v1) / 2) < 0.6;
  if (mid) return lit(R.wood[1]!);
  if (LIGHTS) return v > (o.v0 + o.v1) / 2 ? LIT_HI : LIT;
  return fu < 2.2 && fv > (o.v1 - o.v0) / 2 ? GLASS_HI : GLASS;
}

/** Wall material for the masonry vault: stone blocks with openings. */
function stoneWall(openings: Opening[]): Material {
  const blocks = stoneBlocks(7, 4);
  return (f) => {
    const u = f.a[0]!;
    const v = f.a[1]!;
    for (const o of openings) if (u >= o.u0 && u <= o.u1 && v >= o.v0 && v <= o.v1) return opening(f, o, u, v);
    return blocks(f);
  };
}

const pal = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, hexNum(v)]));

const LANTERN = ["kk.", "kyk", "kYk", ".k."].map((r) => r.padEnd(3, "."));
const lanternPal = () => (LIGHTS ? pal({ k: "#000000", y: C.lantern, Y: C.lanternHi }) : pal({ k: C.ink, y: "#b98a2a", Y: "#e5bd4f" }));
const BARREL = [".bb.", "BbbB", "bbbb", "BbbB", ".bb."];
const barrelPal = () => (LIGHTS ? pal({ b: "#000000", B: "#000000" }) : pal({ b: "#9a6738", B: "#3b2a22" }));
const CRATE = ["kkkkkk", "kcCcCk", "kCcCck", "kcCcCk", "kkkkkk"];
const cratePal = () => (LIGHTS ? pal({ k: "#000000", c: "#000000", C: "#000000" }) : pal({ k: "#5e3d22", c: "#a8743f", C: "#82582f" }));
const PLANT = [".lL.", "lLlL", ".Ll.", ".pp.", ".pp."];
const plantPal = () => (LIGHTS ? pal({ l: "#000000", L: "#000000", p: "#000000" }) : pal({ l: RAMP.leaf[2], L: RAMP.leaf[4], p: RAMP.roof[2] }));
const TORCH = [".Y.", "yYy", ".y.", ".w.", ".w.", ".w."];
const torchPal = () => (LIGHTS ? pal({ y: C.lantern, Y: C.lanternHi, w: "#000000" }) : pal({ y: "#ff982e", Y: "#ffde5c", w: RAMP.wood[2] }));

// ---------------------------------------------------------------------------------------------
// models
// ---------------------------------------------------------------------------------------------

function captainsHouse(level: number): Model {
  const m = new Model();
  const W2 = 30;
  const D = 32;
  // ground floor: stone, arched door, two windows
  const ground = stoneWall([
    { u0: 25, u1: 35, v0: 0, v1: 14, kind: "arch" },
    { u0: 8, u1: 17, v0: 4, v1: 11, kind: "window" },
    { u0: 43, u1: 52, v0: 4, v1: 11, kind: "window" },
  ]);
  const groundSide = stoneWall([{ u0: 12, u1: 20, v0: 4, v1: 11, kind: "window" }]);
  m.box(-W2, -D, 0, W2, 0, 14, { top: flat(R.stone), south: ground, north: ground, east: groundSide, west: groundSide }, m.part());
  // upper floor: timber framing, jettied 2 px over the street, three windows
  const upper = eaveShadow(
    timberWall(
      [
        { u0: 7, u1: 16, v0: 3, v1: 12, kind: "window" },
        { u0: 27, u1: 37, v0: 3, v1: 12, kind: "window" },
        { u0: 48, u1: 57, v0: 3, v1: 12, kind: "window" },
      ],
      [1, 21.5, 42.5, 63],
      [0.6, 15.4],
    ),
    16,
  );
  const upperSide = eaveShadow(timberWall([{ u0: 13, u1: 22, v0: 3, v1: 12, kind: "window" }], [1, 35], [0.6, 15.4]), 16);
  m.box(-W2 - 2, -D - 2, 14, W2 + 2, 2, 30, { top: flat(R.wood), south: upper, north: upper, east: upperSide, west: upperSide }, m.part());
  // beam ends under the jetty
  for (let x = -W2; x <= W2; x += 10) m.box(x - 1, 0, 13, x + 1, 2.5, 14.5, flat(R.wood, 0.4), m.part());
  // roof: gentler pitch, deep overhang, ridge cap
  m.gableX(-W2 - 5, -D - 6, W2 + 5, 6, 29, 42, shingles(R.roof, Math.hypot(D / 2 + 6, 13)), timberWall([{ u0: 18, u1: 26, v0: 3, v1: 9, kind: "round" }], [], [0.6]), m.part());
  m.line([-W2 - 5, -D / 2, 42.4], [W2 + 5, -D / 2, 42.4], (_t, k) => lit(k ? R.roof[0]! : R.roof[1]!), m.part(), 2);
  // dormer on the front slope
  const dorm = timberWall([{ u0: 2, u1: 10, v0: 1, v1: 8, kind: "window" }], [0.6, 11.4], []);
  m.box(-6, -10, 32, 6, -4, 42, { top: flat(R.roof), south: dorm, east: flat(R.plaster, 0.3), west: flat(R.plaster, 0.3), north: dorm }, m.part());
  m.gableY(-8, -12, 8, -2, 41, 47, shingles(R.roof), timberWall([], [], [0.6]), m.part());
  // chimney with a dark cap
  m.box(16, -24, 34, 23, -17, 52, stoneBlocks(4, 3), m.part());
  m.box(15, -25, 52, 24, -16, 54, () => lit(R.stone[1]!), m.part());
  // front steps and lantern posts
  m.box(-8, 0, 0, 8, 4, 2, stoneBlocks(4, 1), m.part());
  m.box(-6, 4, 0, 6, 7, 1, stoneBlocks(4, 1), m.part());
  for (const x of [-11, 11]) m.column(x, 5, 0, 11, [R.wood[2]!, R.wood[3]!, R.wood[1]!], m.part());
  // flagpole on the west gable (the flag itself is an animated sprite)
  m.line([-W2 - 3, -D / 2, 40], [-W2 - 3, -D / 2, 64], (_t, k) => lit(k === 0 ? R.wood[3]! : R.wood[1]!), m.part(), 1);
  // lanterns, barrels, plants, crate
  for (const x of [-11, 11]) m.sprite([x, 5, 11], LANTERN, lanternPal(), m.part(), 0);
  m.sprite([-24, 5, 0], BARREL, barrelPal(), m.part());
  m.sprite([-20, 7, 0], BARREL, barrelPal(), m.part());
  m.sprite([20, 6, 0], PLANT, plantPal(), m.part());
  m.sprite([25, 5, 0], CRATE, cratePal(), m.part());

  if (level >= 2) {
    // watchtower wing on the east side
    const tw = eaveShadow(timberWall([{ u0: 6, u1: 12, v0: 18, v1: 25, kind: "window" }, { u0: 6, u1: 12, v0: 31, v1: 38, kind: "window" }], [1, 17], [14.6, 28.6, 42.4]), 43);
    const towerBase = stoneWall([{ u0: 6, u1: 12, v0: 4, v1: 10, kind: "window" }]);
    m.box(32, -28, 0, 50, -8, 14, { top: flat(R.stone), south: towerBase, north: towerBase, east: towerBase, west: towerBase }, m.part());
    m.box(32, -28, 14, 50, -8, 44, { top: flat(R.wood), south: tw, north: tw, east: tw, west: tw }, m.part());
    m.box(30, -30, 44, 52, -6, 46, planks(R.plank, 2), m.part());
    for (const [x, y] of [
      [30.5, -6.5],
      [51.5, -6.5],
    ] as const)
      m.column(x, y, 46, 51, [R.wood[2]!, R.wood[1]!], m.part());
    m.line([30.5, -6.5, 50], [51.5, -6.5, 50], () => lit(R.wood[3]!), m.part(), 1);
    m.hip(29, -31, 53, -5, 51, 66, shingles(R.roof), m.part());
    m.line([41, -18, 66], [41, -18, 74], () => lit(R.wood[2]!), m.part(), 1);
  }
  return m;
}

function shipyard(level: number): Model {
  const m = new Model();
  // slipway and hull frame, turned towards the south-west water
  const yaw = 0.6;
  const rz = (p: readonly [number, number, number]): [number, number, number] => [p[0] * Math.cos(yaw) - p[1] * Math.sin(yaw), p[0] * Math.sin(yaw) + p[1] * Math.cos(yaw), p[2]];
  const sw = (x: number, y: number, z: number) => rz([x, y, z]);
  m.quad(
    sw(-14, -20, 3),
    sw(14, -20, 3),
    sw(14, 34, -6),
    sw(-14, 34, -6),
    [
      [0, 0],
      [28, 0],
      [28, 54],
      [0, 54],
    ],
    (f) => {
      const rail = Math.abs(f.a[0]! - 4) < 1.2 || Math.abs(f.a[0]! - 24) < 1.2;
      if (rail) return lit(R.wood[1]!);
      if (f.a[1]! > 42) f.flags |= WATERLINE;
      return lit(shadeRamp(R.plank, I(f), f.x, f.y, 0.3, onLine(f.a[1]! / 3, f.g[1]! / 3) ? -1.2 : 0));
    },
    m.part(),
    [0, 0, 1],
  );
  const hull = m.part();
  const wood = (_t: number, k: number) => lit(k ? R.wood[1]! : R.wood[3]!);
  m.line(sw(0, -18, 5), sw(0, 18, 2), wood, hull, 2);
  m.line(sw(0, 18, 2), sw(0, 23, 15), wood, hull, 2);
  const tops: [number, number, number][][] = [[], []];
  for (let i = 0; i < 7; i++) {
    const y = -16 + i * 5.6;
    const z = 4.5 - i * 0.45;
    const half = 6 + Math.sin(((i + 1) / 8) * Math.PI) * 4;
    const steps = 8;
    for (let st = 0; st < steps; st++) {
      const a0 = (st / steps) * Math.PI;
      const a1 = ((st + 1) / steps) * Math.PI;
      m.line(sw(Math.cos(a0) * half, y, z + Math.sin(a0) * 10), sw(Math.cos(a1) * half, y, z + Math.sin(a1) * 10), () => lit(R.wood[2]!), hull, 1);
    }
    tops[0]!.push(sw(half, y, z + 0.5));
    tops[1]!.push(sw(-half, y, z + 0.5));
  }
  // gunwale battens along the rib ends
  for (const side of tops) for (let i = 0; i < side.length - 1; i++) m.line(side[i]!, side[i + 1]!, () => lit(R.wood[3]!), hull, 1);
  // open shed behind the slipway (ridge east-west)
  const shed = m.part();
  for (const [x, y] of [
    [-24, -46],
    [24, -46],
    [-24, -24],
    [24, -24],
  ] as const)
    m.column(x, y, 0, 22, [R.wood[2]!, R.wood[3]!, R.wood[1]!], shed);
  m.gableX(-28, -50, 28, -20, 21, 33, shingles(R.roof, Math.hypot(15, 12)), timberWall([], [1, 29], [0.6]), m.part());
  // planks leaning on the shed back wall
  for (const x of [-16, -12, 14]) m.line([x, -44, 0], [x + 2, -45, 14], (_t, k) => lit(k ? R.plank[1]! : R.plank[3]!), m.part(), 2);
  // workshop hut (west)
  const hutWall = eaveShadow(timberWall([{ u0: 8, u1: 15, v0: 0, v1: 12, kind: "door" }, { u0: 17, u1: 21, v0: 6, v1: 11, kind: "window" }], [1, 23], [0.6]), 16);
  m.box(-60, -34, 0, -36, -12, 17, { top: flat(R.wood), south: hutWall, east: hutWall, west: hutWall, north: hutWall }, m.part());
  m.gableX(-63, -37, -33, -8, 16, 27, shingles(R.roof, Math.hypot(14.5, 11)), flat(R.plank), m.part());
  m.box(-45, -24, 27, -41, -20, 34, stoneBlocks(3, 3), m.part());
  // crane (east): A-frame, jib, rope and hook over the hull
  const crane = m.part();
  m.line([34, -14, 0], [40, -20, 36], (_t, k) => lit(k ? R.wood[1]! : R.wood[3]!), crane, 2);
  m.line([46, -14, 0], [40, -20, 36], (_t, k) => lit(k ? R.wood[1]! : R.wood[3]!), crane, 2);
  m.line([40, -20, 36], [6, -6, 38], () => lit(R.wood[3]!), crane, 2);
  m.line([8, -7, 37], [8, -7, 20], () => lit(R.wood[0]!), m.part(), 1, 0);
  m.sprite([8, -7, 17], ["ii", ".i"], LIGHTS ? pal({ i: "#000000" }) : pal({ i: RAMP.iron[2] }), m.part());
  // lumber stacks
  for (let k = 0; k < 3; k++)
    m.box(
      26 + k * 2,
      0 + k * 3,
      k * 3,
      48 - k * 2,
      8 + k * 3,
      3 + k * 3,
      { top: flat(R.wood, 1), south: (f) => lit(onLine(f.a[0]! / 3, f.g[0]! / 3) ? R.wood[1]! : R.wood[3]!), east: flat(R.wood, 0), west: flat(R.wood, 0), north: flat(R.wood) },
      m.part(),
    );
  m.sprite([-30, 6, 0], BARREL, barrelPal(), m.part());
  m.sprite([-24, 8, 0], CRATE, cratePal(), m.part());
  m.sprite([-24, -24, 18], LANTERN, lanternPal(), m.part(), 0);
  if (level >= 2) {
    // second bay
    m.gableX(28, -50, 64, -26, 18, 28, shingles(R.roof, 15.6), timberWall([], [1, 23], [0.6]), m.part());
    for (const [x, y] of [
      [32, -46],
      [60, -46],
      [32, -30],
      [60, -30],
    ] as const)
      m.column(x, y, 0, 19, [R.wood[2]!, R.wood[1]!], m.part());
  }
  return m;
}

function vault(level: number): Model {
  const m = new Model();
  const W2 = level >= 2 ? 30 : 24;
  const D = 30;
  const front = stoneWall([
    { u0: W2 - 7, u1: W2 + 7, v0: 0, v1: 20, kind: "arch" },
    { u0: 6, u1: 9, v0: 10, v1: 18, kind: "slit" },
    { u0: 2 * W2 - 9, u1: 2 * W2 - 6, v0: 10, v1: 18, kind: "slit" },
  ]);
  const side = stoneWall([{ u0: 13, u1: 16, v0: 10, v1: 18, kind: "slit" }]);
  m.box(-W2 - 2, -D - 2, 0, W2 + 2, 2, 3, stoneBlocks(6, 2), m.part());
  m.box(-W2, -D, 3, W2, 0, 30, { top: stoneBlocks(5, 5), south: front, north: front, east: side, west: side }, m.part());
  // crenellations
  const cren = m.part();
  for (let x = -W2; x < W2; x += 8) {
    m.box(x, -1.5, 30, x + 4, 0, 35, flat(R.stone, 0.6), cren);
    m.box(x, -D, 30, x + 4, -D + 1.5, 35, flat(R.stone, 0.4), cren);
  }
  for (let y = -D; y < 0; y += 8) {
    m.box(-W2, y, 30, -W2 + 1.5, y + 4, 35, flat(R.stone, 0.6), cren);
    m.box(W2 - 1.5, y, 30, W2, y + 4, 35, flat(R.stone, 0.4), cren);
  }
  // gold dome on the roof
  const dome = m.part();
  const domeR = level >= 2 ? 11 : 8;
  m.hip(-domeR, -D / 2 - domeR, domeR, -D / 2 + domeR, 30, 30 + domeR * 1.4, flat(R.brass, 0.3, 0.6), dome);
  m.line([0, -D / 2, 30 + domeR * 1.4], [0, -D / 2, 36 + domeR * 1.4], () => lit(R.brass[3]!), m.part(), 1);
  // emblem over the door, torches
  m.sprite([0, 0.5, 26], [".ggg.", "gGkGg", "ggGgg", ".gkg.", "..g.."], LIGHTS ? pal({ g: "#000000", G: "#000000", k: "#000000" }) : pal({ g: RAMP.brass[2], G: RAMP.brass[3], k: C.ink }), m.part(), 0);
  for (const x of [-10, 10]) m.sprite([x, 1, 8], TORCH, torchPal(), m.part(), 0);
  m.sprite([W2 - 4, 6, 0], ["kkkkkkk", "kgggggk", "kGkkkGk", "kgggggk", "kkkkkkk"], LIGHTS ? pal({ k: "#000000", g: "#000000", G: "#000000" }) : pal({ k: C.ink, g: RAMP.wood[3], G: RAMP.brass[3] }), m.part());
  return m;
}

function quay(fromX: number, toX: number, withHut: boolean): Model {
  const m = new Model();
  const deck = m.part();
  m.box(fromX, -8, 0, toX, 14, 4, { top: planks(R.plank, 3), south: planks(R.plank, 2, -0.6), east: flat(R.plank, -0.5), west: flat(R.plank, -0.5) }, deck);
  // pilings into the water (foam where they meet it)
  const posts = m.part();
  for (let x = fromX + 6; x <= toX - 4; x += 20) {
    m.box(x - 1.5, 12.5, -10, x + 1.5, 15.5, 6, (f) => {
      if (f.a[1]! < 4) f.flags |= WATERLINE;
      return lit(shadeRamp(R.wood, I(f), f.x, f.y, 0, -0.3));
    }, posts);
  }
  // bollards along the edge
  for (let x = fromX + 18; x <= toX - 10; x += 40) m.box(x - 1.5, 9, 4, x + 1.5, 12, 8, flat(R.iron, 0.6), m.part());
  // lantern posts
  for (let x = fromX + 30; x <= toX - 20; x += 80) {
    m.column(x, -6, 4, 18, [R.wood[1]!, R.wood[2]!], m.part());
    m.sprite([x, -6, 18], LANTERN, lanternPal(), m.part(), 0);
  }
  // cargo
  m.sprite([fromX + 40, -2, 4], CRATE, cratePal(), m.part());
  m.sprite([fromX + 46, -4, 4], CRATE, cratePal(), m.part());
  m.sprite([fromX + 43, -3, 9], CRATE, cratePal(), m.part());
  m.sprite([toX - 30, -3, 4], BARREL, barrelPal(), m.part());
  m.sprite([toX - 26, -1, 4], BARREL, barrelPal(), m.part());
  if (withHut) {
    const hx = fromX + 14;
    const wall = timberWall([{ u0: 9, u1: 15, v0: 0, v1: 11, kind: "door" }, { u0: 18, u1: 23, v0: 5, v1: 10, kind: "window" }], [1, 27], [0.6]);
    m.box(hx - 2, -30, 0, hx + 26, -8, 3, stoneBlocks(6, 2), m.part());
    m.box(hx, -28, 3, hx + 24, -10, 18, { top: flat(R.wood), south: wall, east: wall, west: wall, north: wall }, m.part());
    m.gableX(hx - 3, -31, hx + 27, -7, 17, 29, shingles(R.roof), flat(R.plank), m.part());
    m.sprite([hx + 12, -9, 20], ["kkkkkkkkk", "kwwwwwwwk", "kwkwkwkwk", "kkkkkkkkk"], LIGHTS ? pal({ k: "#000000", w: "#000000" }) : pal({ k: C.ink, w: RAMP.parchment[2] }), m.part(), 0);
  }
  return m;
}

function lockedPlot(): Model {
  const m = new Model();
  const stakes = m.part();
  const corners = [
    [-22, -18],
    [22, -18],
    [22, 0],
    [-22, 0],
  ] as const;
  for (const [x, y] of corners) m.column(x, y, 0, 6, [R.wood[3]!, R.wood[1]!], stakes);
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = corners[i]!;
    const [x1, y1] = corners[(i + 1) % 4]!;
    m.line([x0, y0, 5], [x1, y1, 5], () => lit(hexNum(RAMP.cloth[3])), m.part(), 1, 0);
  }
  // signpost with a hanging board
  m.column(-14, -2, 0, 16, [R.wood[2]!, R.wood[1]!], m.part());
  m.sprite([-9, -1.5, 9], ["kkkkkkkkk", "kpppppppk", "kpkkkkkpk", "kpppppppk", "kkkkkkkkk"], LIGHTS ? pal({ k: "#000000", p: "#000000" }) : pal({ k: C.ink, p: RAMP.parchment[1] }), m.part(), 0);
  return m;
}

function scaffold(w: number, d: number, h: number): Model {
  const m = new Model();
  const pole = m.part();
  const xs = [-w / 2, 0, w / 2];
  for (const x of xs) {
    m.column(x, 2, 0, h, [R.wood[3]!, R.wood[1]!], pole);
    m.column(x, -d - 2, 0, h, [R.wood[3]!, R.wood[1]!], pole);
  }
  for (let z = 8; z < h; z += 10) {
    m.line([-w / 2, 2, z], [w / 2, 2, z], (_t, k) => lit(k ? R.wood[1]! : R.wood[3]!), m.part(), 2);
    m.line([-w / 2, 2, z - 6], [0, 2, z], () => lit(R.wood[2]!), m.part(), 1);
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// render
// ---------------------------------------------------------------------------------------------

export interface BuildingSprite {
  name: string;
  day: Raster;
  lights: Raster;
  /** Anchor inside the raster. */
  ax: number;
  ay: number;
}

function render(name: string, make: () => Model, w: number, h: number, ax: number, ay: number, foam = false): BuildingSprite {
  LIGHTS = false;
  const day = renderModel(make(), { w, h, px: ax, py: ay, ink: INK, foam: foam ? FOAM : null });
  LIGHTS = true;
  const lm = make();
  for (const col of lm.columns) col.cols = col.cols.map(() => MATTE);
  const lights = renderModel(lm, { w, h, px: ax, py: ay, ink: MATTE, outline: false, contourGap: 999 });
  LIGHTS = false;
  // the lights pass keeps only light pixels
  for (let i = 0; i < lights.color.length; i++) if (lights.color[i] === MATTE) lights.color[i] = -1;
  return { name, day, lights, ax, ay };
}

export function renderBuildings(): BuildingSprite[] {
  return [
    render("captains_house_1", () => captainsHouse(1), 112, 100, 52, 84),
    render("captains_house_2", () => captainsHouse(2), 128, 112, 52, 96),
    render("shipyard_1", () => shipyard(1), 150, 104, 76, 70, true),
    render("shipyard_2", () => shipyard(2), 160, 104, 76, 70, true),
    render("vault_1", () => vault(1), 84, 88, 42, 68),
    render("vault_2", () => vault(2), 96, 96, 48, 74),
    render("quay_1", () => quay(-112, 112, true), 240, 64, 120, 44, true),
    render("quay_east", () => quay(112, 236, false), 140, 48, -104, 28, true),
    render("quay_west", () => quay(-196, -112, false), 100, 48, 204, 28, true),
    render("plot", () => lockedPlot(), 60, 40, 28, 32),
    render("scaffold", () => scaffold(64, 34, 40), 84, 80, 42, 64),
  ];
}
