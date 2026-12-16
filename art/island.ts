/**
 * The island terrain, painted pixel by pixel in screen space (three-quarter view): beach, a grass plateau whose
 * south-facing edge shows a rock cliff, a stone-walled terrace for the Captain's House, paths, stairs and small
 * details; plus the sea depth map, the animated shore foam and the wave-crest tile.
 */
import { BUILDING_SLOTS, PATH_EDGES, PATH_NODES, WORLD } from "../src/game/island/layout";
import { bayer, PixelCanvas, ramp, type Color } from "./lib/canvas";
import { distanceTo, fbm, pixelNoise, valueNoise } from "./lib/noise";
import { C, RAMP } from "./palette";

const W = WORLD.w;
const H = WORLD.h;
const FACE = 10;

export interface Terrain {
  beach: Uint8Array;
  plateau: Uint8Array;
  /** Jungle hills on the plateau (natural rock faces). */
  hill: Uint8Array;
  /** Masonry terrace under the Captain's House. */
  terrace: Uint8Array;
  /** 1..FACE = row inside a south-facing cliff/wall (0 = none). */
  plateauFace: Uint8Array;
  hillFace: Uint8Array;
  terraceFace: Uint8Array;
  path: Uint8Array;
  stairs: Uint8Array;
  /** Distance (px) from every pixel to land. */
  toLand: Float32Array;
  /** Distance (px) from every land pixel to water. */
  toWater: Float32Array;
}

const idx = (x: number, y: number) => y * W + x;

type Pt = readonly [number, number];

/** Catmull-Rom smoothing of a closed outline, then organic wobble along the normal. */
function smoothOutline(points: Pt[], amp: number, seed: number, subdiv = 10): Pt[] {
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    for (let k = 0; k < subdiv; k++) {
      const t = k / subdiv;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  return out.map(([x, y], i) => {
    const [px, py] = out[(i - 1 + out.length) % out.length]!;
    const [nx2, ny2] = out[(i + 1) % out.length]!;
    const tx = nx2 - px;
    const ty = ny2 - py;
    const len = Math.hypot(tx, ty) || 1;
    const wob = (fbm(x, y, 22, seed) - 0.5) * 2 * amp;
    return [x + (ty / len) * wob, y - (tx / len) * wob] as const;
  });
}

function fillOutline(mask: Uint8Array, poly: Pt[]) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of poly) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(H - 1, Math.ceil(maxY)); y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const [x0, y0] = poly[i]!;
      const [x1, y1] = poly[(i + 1) % poly.length]!;
      if ((y0 <= cy && y1 > cy) || (y1 <= cy && y0 > cy)) xs.push(x0 + ((cy - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k]! - 0.5)); x <= Math.min(W - 1, Math.floor(xs[k + 1]! - 0.5)); x++) mask[y * W + x] = 1;
    }
  }
}

/** Coastline (beach edge), clockwise from the north-west. The harbour bay is the gentle curve on the south coast. */
const BEACH_OUTLINE: Pt[] = [
  [250, 205], [300, 158], [380, 128], [470, 116], [560, 122], [650, 138], [722, 168], [770, 214], [792, 270], [788, 330],
  [772, 372], [802, 398], [842, 418], [856, 450], [838, 476], [800, 482], [762, 464], [732, 444], [698, 446], [662, 456],
  [636, 450], [606, 438], [556, 432], [480, 430], [404, 432], [352, 438], [322, 452], [292, 458], [262, 444], [222, 424],
  [174, 414], [138, 392], [122, 356], [132, 318], [160, 292], [196, 272], [220, 242],
];
const WEST_ISLET: Pt[] = [[136, 250], [156, 242], [172, 252], [168, 270], [148, 276], [134, 266]];

const PLATEAU_OUTLINE: Pt[] = [
  [256, 226], [300, 188], [380, 162], [470, 148], [560, 154], [650, 166], [716, 194], [750, 240], [758, 290], [742, 336],
  [712, 364], [660, 380], [600, 388], [530, 392], [480, 394], [420, 392], [362, 386], [332, 372], [318, 346], [300, 322],
  [276, 300], [252, 276], [242, 250],
];
const CAPE_SHELF: Pt[] = [[796, 432], [812, 422], [832, 428], [838, 446], [818, 454], [798, 450]];

const HILL_OUTLINES: Pt[][] = [
  [[262, 226], [290, 192], [340, 175], [384, 180], [396, 204], [386, 228], [340, 238], [292, 238]],
  [[568, 188], [610, 170], [670, 176], [722, 200], [738, 232], [700, 244], [640, 242], [590, 236], [572, 214]],
];

/** The built terrace under the Captain's House: a clean superellipse (it is masonry, not nature). */
function terraceAt(x: number, y: number) {
  const dx = Math.abs(x - 480) / 80;
  const dy = Math.abs(y - 202) / 32;
  return dx ** 3 + dy ** 3 < 1;
}

export function buildTerrain(): Terrain {
  const n = W * H;
  const beach = new Uint8Array(n);
  const plateau = new Uint8Array(n);
  const hill = new Uint8Array(n);
  const terrace = new Uint8Array(n);
  fillOutline(plateau, smoothOutline(PLATEAU_OUTLINE, 4, 11));
  fillOutline(plateau, smoothOutline(CAPE_SHELF, 1.5, 13, 6));
  for (const h of HILL_OUTLINES) fillOutline(hill, smoothOutline(h, 5, 17));
  fillOutline(beach, smoothOutline(BEACH_OUTLINE, 6, 23));
  fillOutline(beach, smoothOutline(WEST_ISLET, 2, 29, 6));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      hill[i] = hill[i] && plateau[i] ? 1 : 0;
      terrace[i] = plateau[i] && !hill[i] && terraceAt(x, y) ? 1 : 0;
    }
  }
  // the beach always extends at least FACE + 5 px below a plateau edge
  for (let x = 0; x < W; x++) {
    let since = 99;
    for (let y = 0; y < H; y++) {
      const i = idx(x, y);
      since = plateau[i] ? 0 : since + 1;
      if (plateau[i] || since <= FACE + 5) beach[i] = 1;
    }
  }
  // close single-pixel gaps in the coastline
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = idx(x, y);
      if (beach[i]) continue;
      const around = beach[i - 1]! + beach[i + 1]! + beach[i - W]! + beach[i + W]!;
      if (around >= 3) beach[i] = 1;
    }
  }
  const faceOf = (top: Uint8Array) => {
    const face = new Uint8Array(n);
    for (let x = 0; x < W; x++) {
      let since = 99;
      for (let y = 0; y < H; y++) {
        const i = idx(x, y);
        if (top[i]) since = 0;
        else {
          since++;
          if (since <= FACE) face[i] = since;
        }
      }
    }
    return face;
  };
  const plateauFace = faceOf(plateau);
  const hillFace = faceOf(hill);
  const terraceFace = faceOf(terrace);
  for (let i = 0; i < n; i++) {
    if (!beach[i]) plateauFace[i] = 0;
    if (!plateau[i] || hill[i]) hillFace[i] = 0;
    if (!plateau[i] || hill[i]) terraceFace[i] = 0;
  }

  // paths and stairs
  const path = new Uint8Array(n);
  const stairs = new Uint8Array(n);
  for (const [a, b] of PATH_EDGES) {
    const [x0, y0] = PATH_NODES[a];
    const [x1, y1] = PATH_NODES[b];
    const len = Math.hypot(x1 - x0, y1 - y0);
    for (let s = 0; s <= len; s += 0.5) {
      const t = s / len;
      // gentle wobble so paths look trodden, not ruled
      const wob = (valueNoise(s, 0, 24, a.length * 31 + b.length) - 0.5) * 6 * Math.sin(Math.PI * t);
      const px = x0 + (x1 - x0) * t + ((y1 - y0) / len) * wob;
      const py = y0 + (y1 - y0) * t - ((x1 - x0) / len) * wob;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const r = Math.hypot(dx, dy);
          const x = Math.round(px + dx);
          const y = Math.round(py + dy);
          if (x < 0 || y < 0 || x >= W || y >= H || r > 3.6) continue;
          const i = idx(x, y);
          path[i] = Math.max(path[i]!, r < 2.2 ? 2 : 1);
        }
      }
    }
  }
  const stairRect = (cx: number, top: number, bottom: number, hw: number) => {
    for (let y = top; y <= bottom; y++) for (let x = cx - hw; x <= cx + hw; x++) stairs[idx(x, y)] = 1;
  };
  // harbour stairs through the plateau cliff, terrace steps through the wall
  const faceSpan = (face: Uint8Array, x: number, from: number) => {
    let top = -1;
    let bottom = -1;
    for (let y = from; y < H; y++) {
      if (face[idx(x, y)]) {
        if (top < 0) top = y;
        bottom = y;
      } else if (top >= 0) break;
    }
    return [top, bottom] as const;
  };
  const [s0, s1] = faceSpan(plateauFace, 480, 300);
  if (s0 > 0) stairRect(480, s0 - 2, s1 + 2, 7);
  const [t0, t1] = faceSpan(terraceFace, 480, 150);
  if (t0 > 0) stairRect(480, t0, t1 + 1, 9);
  // shipyard ramp: where the west path crosses the cliff
  for (let y = 300; y < H; y++) {
    for (let x = 290; x < 340; x++) {
      if (plateauFace[idx(x, y)] && path[idx(x, y)]) stairs[idx(x, y)] = 1;
    }
  }

  const land = beach;
  const toLand = distanceTo(land, W, H);
  const water = new Uint8Array(n);
  for (let i = 0; i < n; i++) water[i] = land[i] ? 0 : 1;
  const toWater = distanceTo(water, W, H);
  return { beach, plateau, hill, terrace, plateauFace, hillFace, terraceFace, path, stairs, toLand, toWater };
}

// ---------------------------------------------------------------------------------------------
// painting
// ---------------------------------------------------------------------------------------------

const pick = (r: readonly Color[], t: number, x: number, y: number, band = 0.55) => ramp(r, t, x, y, band);

function grassAt(x: number, y: number, seed: number) {
  const t = 0.5 + (fbm(x, y, 40, seed) - 0.5) * 0.95 + (fbm(x, y, 10, seed + 7) - 0.5) * 0.35;
  if (fbm(x, y, 6, seed + 3) > 0.78 && pixelNoise(x, y, seed) > 0.45) return RAMP.grass[5];
  return pick(RAMP.grass.slice(2, 5), t, x, y, 0.32);
}

/** Dense jungle canopy with clumps lit from the upper left. */
function canopyAt(x: number, y: number) {
  const s = 151;
  const lit = (fbm(x - 1, y - 1, 7, s) - fbm(x + 1, y + 1, 7, s)) * 7;
  const t = 0.42 + (fbm(x, y, 7, s) - 0.5) * 0.9 + lit + (fbm(x, y, 30, s + 5) - 0.5) * 0.3;
  return pick(RAMP.leaf, t, x, y, 0.35);
}

function cobblesAt(x: number, y: number) {
  const row = Math.floor(y / 3);
  const off = row % 2 ? 2 : 0;
  if (y % 3 === 2 || (x + off) % 4 === 3) return RAMP.stone[2];
  return pixelNoise(Math.floor((x + off) / 4), row, 157) > 0.5 ? RAMP.stone[4] : RAMP.stone[3];
}

export function paintIsland(t: Terrain): PixelCanvas {
  const c = new PixelCanvas(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      if (!t.beach[i]) continue;
      let col: Color;
      if (t.hill[i]) col = canopyAt(x, y);
      else if (t.hillFace[i]) col = hillFaceAt(x, y, t.hillFace[i]!);
      else if (t.terrace[i]) col = Math.abs(x - 480) < 12 && y > 212 ? cobblesAt(x, y) : grassAt(x, y, 61);
      else if (t.terraceFace[i]) col = wallAt(x, y, t.terraceFace[i]!);
      else if (t.plateau[i]) col = x > 790 && y > 420 ? rockTopAt(x, y) : grassAt(x, y, 41);
      else if (t.plateauFace[i]) col = cliffAt(x, y, t.plateauFace[i]!);
      else col = sandAt(x, y, t.toWater[i]!);
      c.set(x, y, col);
    }
  }
  // lit lips on top edges and soft shadows at the foot of cliffs and walls
  for (let y = 2; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = idx(x, y);
      const grass = t.plateau[i] && !t.hill[i] && !t.terrace[i] && !t.hillFace[i] && !t.terraceFace[i];
      if (grass && t.plateauFace[i + W] === 1) c.set(x, y, RAMP.grass[4]);
      if (t.terrace[i] && t.terraceFace[i + W] === 1) c.set(x, y, RAMP.stone[5]);
      if (t.beach[i] && !t.plateau[i] && !t.plateauFace[i] && t.plateauFace[i - W] === FACE) c.set(x, y, RAMP.sand[1]);
      if (t.beach[i] && !t.plateau[i] && !t.plateauFace[i] && t.plateauFace[i - 2 * W] === FACE && bayer(x, y) < 0.5) c.set(x, y, RAMP.sand[2]);
      if (grass && (t.terraceFace[i - W] === FACE || t.hillFace[i - W] === FACE)) c.set(x, y, RAMP.grass[1]);
      if (grass && (t.terraceFace[i - 2 * W] === FACE || t.hillFace[i - 2 * W] === FACE) && bayer(x, y) < 0.5) c.set(x, y, RAMP.grass[2]);
      // darker rim on the far (north) edge of the plateau
      if (grass && !t.plateau[i - W] && !t.plateauFace[i]) c.set(x, y, RAMP.grass[2]);
    }
  }
  paintPaths(c, t);
  paintStairs(c, t);
  paintDetails(c, t);
  return c;
}

function rockTopAt(x: number, y: number) {
  const t = 0.55 + (fbm(x, y, 5, 171) - 0.5) * 0.9 + (fbm(x - 1, y - 1, 5, 171) - fbm(x + 1, y + 1, 5, 171)) * 4;
  return pick(RAMP.rock.slice(1), t, x, y, 0.4);
}

function hillFaceAt(x: number, y: number, k: number) {
  // vines hang from the jungle over the rock
  const vine = valueNoise(x, 0, 2, 161) > 0.7 && k <= 2 + Math.floor(valueNoise(x, 0, 4, 163) * 6);
  if (k === 1 || vine) return k === 1 ? RAMP.leaf[0] : bayer(x, y) < 0.6 ? RAMP.leaf[1] : RAMP.leaf[2];
  return cliffAt(x, y, k);
}

function sandAt(x: number, y: number, toWater: number) {
  if (toWater <= 1.5) return RAMP.sand[1];
  if (toWater <= 3) return bayer(x, y) < 0.5 ? RAMP.sand[1] : RAMP.sand[2];
  if (toWater <= 5) return bayer(x, y) < 0.35 ? RAMP.sand[2] : RAMP.sand[3];
  const v = fbm(x, y, 22, 31) * 0.8 + pixelNoise(x, y, 33) * 0.12;
  if (pixelNoise(x, y, 35) > 0.996) return C.white;
  if (pixelNoise(x, y, 36) > 0.993) return RAMP.rock[3];
  return pick(RAMP.sand.slice(2, 5), v, x, y, 0.4);
}

function cliffAt(x: number, y: number, k: number) {
  if (k === 1) return RAMP.grass[1];
  if (k === FACE) return RAMP.cliff[0];
  if (valueNoise(x, 0, 2.5, 77) > 0.8 && k > 2) return RAMP.cliff[1];
  const band = Math.floor((y + Math.floor(valueNoise(x, 0, 18, 79) * 3)) / 3) % 2;
  const light = 1 - (k - 2) / (FACE - 2);
  const t = 0.3 + light * 0.5 + (band ? 0.07 : -0.07) + (pixelNoise(x, y, 81) - 0.5) * 0.1;
  if (pixelNoise(x, y, 85) > 0.985) return RAMP.rock[3];
  return pick(RAMP.cliff.slice(1), t, x, y, 0.5);
}

function wallAt(x: number, y: number, k: number) {
  if (k === 1) return RAMP.stone[5];
  if (k === 2) return RAMP.stone[4];
  if (k === FACE) return RAMP.stone[1];
  const row = Math.floor((k - 3) / 3);
  const off = row % 2 ? 4 : 0;
  const inRow = (k - 3) % 3;
  if (inRow === 2) return RAMP.stone[1];
  if ((x + off) % 8 === 0) return RAMP.stone[1];
  const brick = pixelNoise(Math.floor((x + off) / 8), row, 91);
  return brick > 0.66 ? RAMP.stone[4] : brick > 0.33 ? RAMP.stone[3] : RAMP.stone[2];
}

function paintPaths(c: PixelCanvas, t: Terrain) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      const p = t.path[i]!;
      if (!p || t.plateauFace[i] || t.terraceFace[i] || t.hill[i] || t.hillFace[i] || !t.beach[i]) continue;
      const onBeach = !t.plateau[i];
      if (onBeach) {
        if (p === 2 && bayer(x, y) < 0.55) c.set(x, y, RAMP.sand[2]);
        continue;
      }
      const v = fbm(x, y, 6, 97);
      let col: Color = p === 2 ? (v > 0.62 ? RAMP.sand[4] : RAMP.sand[3]) : bayer(x, y) < 0.5 ? RAMP.sand[2] : RAMP.sand[3];
      if (pixelNoise(x, y, 99) > 0.985) col = RAMP.stone[3];
      c.set(x, y, col);
    }
  }
  // dark grass edge around plateau paths
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = idx(x, y);
      if (t.path[i] || !t.plateau[i] || t.plateauFace[i] || t.terraceFace[i] || t.hill[i] || t.hillFace[i] || t.terrace[i]) continue;
      if (t.path[i - 1] || t.path[i + 1] || t.path[i - W] || t.path[i + W]) c.set(x, y, RAMP.grass[2]);
    }
  }
}

function paintStairs(c: PixelCanvas, t: Terrain) {
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      if (!t.stairs[i]) continue;
      const edge = !t.stairs[i - 1] || !t.stairs[i + 1];
      if (edge) c.set(x, y, RAMP.stone[1]);
      else c.set(x, y, y % 2 === 0 ? RAMP.stone[4] : RAMP.stone[2]);
    }
  }
}

function paintDetails(c: PixelCanvas, t: Terrain) {
  const blocked = (x: number, y: number) => {
    const i = idx(x, y);
    return t.path[i] || t.stairs[i] || t.plateauFace[i] || t.terraceFace[i] || t.hill[i] || t.hillFace[i] || t.terrace[i] || BUILDING_SLOTS.some((s) => Math.abs(x - s.x) <= s.hw && y <= s.y + 2 && y >= s.y - s.hh * 2);
  };
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const i = idx(x, y);
      if (!t.plateau[i] || blocked(x, y)) continue;
      const r = pixelNoise(x, y, 113);
      if (r > 0.9965) {
        // flower: petals + dark stem below
        const col = [C.flower1, C.flower2, C.flower3][Math.floor(pixelNoise(x, y, 117) * 3)]!;
        c.set(x, y, col);
        c.set(x, y + 1, RAMP.grass[1]);
      } else if (r > 0.991) {
        // grass tuft
        c.set(x, y, RAMP.grass[1]);
        c.set(x - 1, y - 1, RAMP.grass[2]);
        c.set(x + 1, y - 1, RAMP.grass[2]);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// sea, shallows, reefs
// ---------------------------------------------------------------------------------------------

const REEFS = [
  { x: 128, y: 540, r: 46 },
  { x: 872, y: 120, r: 38 },
  { x: 84, y: 96, r: 30 },
  { x: 744, y: 600, r: 40 },
  { x: 900, y: 560, r: 26 },
];

export function paintSea(t: Terrain): PixelCanvas {
  const c = new PixelCanvas(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      const d = t.toLand[i]! + (fbm(x, y, 80, 5) - 0.5) * 36;
      const border = Math.min(x, y, W - 1 - x, H - 1 - y);
      let col: Color;
      if (t.toLand[i]! <= 6) col = RAMP.sea[5];
      else if (t.toLand[i]! <= 12) col = bayer(x, y) < (12 - t.toLand[i]!) / 6 ? RAMP.sea[5] : RAMP.sea[4];
      else if (d < 34) col = RAMP.sea[4];
      else if (d < 60) col = bayer(x, y) < (60 - d) / 26 ? RAMP.sea[4] : RAMP.sea[3];
      else if (d < 150) col = RAMP.sea[3];
      else if (d < 190) col = bayer(x, y) < (190 - d) / 40 ? RAMP.sea[3] : RAMP.sea[2];
      else col = RAMP.sea[2];
      if (border < 36) col = bayer(x, y) < border / 36 ? col : RAMP.sea[1];
      // sandy bottom glints in the shallows
      if (t.toLand[i]! <= 7 && pixelNoise(x, y, 7) > 0.97) col = RAMP.sand[4];
      c.set(x, y, col);
    }
  }
  for (const r of REEFS) {
    for (let y = r.y - r.r; y <= r.y + r.r; y++) {
      for (let x = r.x - r.r; x <= r.x + r.r; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const n = fbm(x, y, 18, r.x) - 0.5;
        const k = Math.hypot((x - r.x) / r.r, (y - r.y) / (r.r * 0.7)) + n * 0.5;
        if (k > 1) continue;
        let col: Color = k > 0.82 ? (bayer(x, y) < 0.5 ? RAMP.sea[4] : RAMP.sea[3]) : RAMP.sea[4];
        const p = pixelNoise(x, y, r.y);
        if (k < 0.8 && p > 0.93) col = [RAMP.crimson[3], RAMP.sand[3], RAMP.leaf[2], RAMP.teal[2]][Math.floor(p * 1000) % 4]!;
        if (k < 0.6 && fbm(x, y, 7, r.x + 9) > 0.66) col = RAMP.teal[2];
        c.set(x, y, col);
      }
    }
  }
  return c;
}

/** Shore foam lapping in and out (3 frames). Transparent elsewhere. */
export function paintFoam(t: Terrain, frame: number): PixelCanvas {
  const c = new PixelCanvas(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = idx(x, y);
      const d = t.toLand[i]!;
      if (d <= 0 || d > 5) continue;
      const phase = valueNoise(x, y, 26, 131) * Math.PI * 2;
      const reach = 1.4 + 1.5 * (0.5 + 0.5 * Math.sin(phase + (frame * Math.PI * 2) / 3));
      if (d <= 1.2) c.set(x, y, C.foam);
      else if (d <= reach) c.set(x, y, d > reach - 1 ? C.spray : C.foam);
      else if (d <= reach + 1.5 && pixelNoise(x, y, 133 + frame) > 0.7) c.set(x, y, C.spray);
    }
  }
  return c;
}

/** Wave crests drifting across open water (64 × 32 tile, 4 frames, semi-transparent). */
export function paintWaveTile(frame: number): PixelCanvas {
  const TW = 64;
  const TH = 32;
  const c = new PixelCanvas(TW, TH);
  const hi = `${C.foam}60`;
  const lo = `${RAMP.sea[0]}40`;
  for (let row = 0; row < 4; row++) {
    const cy = row * 8 + 6;
    for (let k = 0; k < 4; k++) {
      const cx = ((k * 16 + (row % 2) * 8 + frame * 2) % TW + TW) % TW;
      for (let dx = -6; dx <= 6; dx++) {
        const yy = cy - Math.round(Math.sqrt(Math.max(0, 36 - dx * dx)) * 0.5);
        const x = (((cx + dx) % TW) + TW) % TW;
        if (Math.abs(dx) <= 4) c.set(x, ((yy % TH) + TH) % TH, hi);
        c.set(x, (((yy + 1) % TH) + TH) % TH, lo);
      }
    }
  }
  return c;
}
