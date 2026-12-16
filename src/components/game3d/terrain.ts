/**
 * The 3D island: a signed-distance coastline (blended ellipses + domain warp), a height function with beaches, a hill,
 * a shallow reef shelf and deep water, flat pads under buildings, dirt paths, and painted vertex colours.
 * Units: 1 = roughly one metre. Water level is y = 0; +x east, +z south (towards the camera).
 */
import * as THREE from "three";
import { fbm2, noise2, rng, smoothstep } from "./noise";

/**
 * The island's layout scale (the building grid in src/game/placement.ts must cover `TERRAIN`). Coastline, hills, building
 * sites, paths and sea lanes scale with it; buildings, beaches and the underwater slope keep their real size, so the
 * extra area is open land.
 */
export const ISLAND_SCALE = 1.5;
const K = ISLAND_SCALE;
/** Scales a layout coordinate. */
export const lay = (v: number) => v * K;

export const TERRAIN = { cx: 8 * K, cz: 4 * K, sizeX: 220 * K, sizeZ: 170 * K, segX: Math.round(330 * K), segZ: Math.round(255 * K) } as const;
export const HEIGHT_TEX = { min: -10, max: 2 } as const;

/** Building sites: the ground is levelled within `r`. */
export const SITES = {
  captain: { x: lay(10), z: lay(-15), r: 7.5, blend: 9 },
  keep: { x: lay(31), z: lay(-3), r: 6 },
  // next to the Captain's House
  tavern: { x: lay(-3), z: lay(-16), r: 4 },
  well: { x: lay(-16), z: lay(-4.4), r: 1.6, blend: 1.2 },
  towerEast: { x: lay(22), z: lay(19), r: 2.6 },
  /** Shipyard on the western beach of the bay; the slipway runs south into the water. */
  shipyard: { x: lay(-20), z: lay(19.5), r: 4.6, blend: 2.5 },
  pierRoot: { x: lay(5), z: lay(19), r: 3.5 },
  islet: { x: lay(72), z: lay(-8), r: 3 },
  training: { x: lay(28), z: lay(10), r: 5.6 },
  /** Fishing quarter on the east cape's beach (the sea is to the south). */
  fishery: { x: lay(49.6), z: lay(11.3), r: 6.5 },
  /** Lumber Camp at the edge of the western forest. */
  lumber_camp: { x: lay(-39), z: lay(-1), r: 5.6 },
  /** Port 1 is the harbour pier; ports 2 and 3 are plots that open at island levels 2 and 4. */
  portPlots: [
    // (a little further out than the scale alone puts it: on the 1.6 island the beach in front stayed land for 7 m)
    { x: lay(-11), z: lay(24.9), r: 3 },
    { x: lay(34), z: lay(18.8), r: 3 },
  ],
  /** The Marketplace: it took the place of the house next to the Training Grounds. */
  marketplace: { x: lay(14), z: lay(6), r: 4.2 },
  // fewer, finer houses — each one a different detailed type, see scene.ts
  houses: [
    { x: lay(-22), z: lay(-3), r: 3.2 },
    { x: lay(-15), z: lay(2), r: 3 },
    { x: lay(-9), z: lay(-5), r: 3 },
    { x: lay(-24), z: lay(-11), r: 3 },
    { x: lay(-28), z: lay(4), r: 3 },
    { x: lay(-6), z: lay(4), r: 2.8 },
    { x: lay(-10), z: lay(11), r: 3 },
  ],
} as const;

/** Island roads: from the pier up the hill, one road west and one road east. */
export const PATHS: [number, number][][] = ([] as [number, number][][]).concat([
  [[5, 20], [5, 12], [9, 2], [10, -9]],
  [[5, 12], [-2, 5], [-12, -2], [-24, 1]],
  [[9, 2], [18, 3], [24, 10], [34, 14]],
]).map((line) => line.map(([x, z]) => [lay(x), lay(z)] as [number, number]));

const sdEllipse = (px: number, pz: number, cx: number, cz: number, rx: number, rz: number) => (Math.hypot((px - cx) / rx, (pz - cz) / rz) - 1) * Math.min(rx, rz);
function smin(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Signed distance to the coast (negative on land), in world units. */
export function coastSdf(x: number, z: number) {
  return baseCoastSdf(x / K, z / K) * K;
}

/** The coastline at layout scale 1. */
function baseCoastSdf(x: number, z: number) {
  const wx = x + (fbm2(x * 0.035, z * 0.035, 3) - 0.5) * 12;
  const wz = z + (fbm2(x * 0.035 + 50, z * 0.035, 7) - 0.5) * 12;
  let d = sdEllipse(wx, wz, 0, 0, 47, 28);
  d = smin(d, sdEllipse(wx, wz, -38, 11, 18, 14), 9);
  d = smin(d, sdEllipse(wx, wz, 44, 12, 15, 7), 7);
  d = smin(d, sdEllipse(wx, wz, 22, -22, 16, 9), 8);
  d = Math.max(d, -sdEllipse(x, z, 6, 32, 14, 8.5)); // the harbour bay (unwarped so the pier stays in water)
  d = Math.min(d, sdEllipse(wx, wz, 72, -8, 9, 7)); // fort islet
  return d + (fbm2(x * 0.15, z * 0.15, 11) - 0.5) * 2.4;
}

function rawHeight(x: number, z: number) {
  const d = -coastSdf(x, z);
  if (d < 0) {
    const s = -d;
    let h = -(0.8 * smoothstep(0, 2.2, s) + 1.0 * smoothstep(1, 8, s) + 8 * smoothstep(6, 34, s));
    const reef = smoothstep(0.56, 0.74, fbm2(x * 0.09, z * 0.09, 21)) * (1 - smoothstep(4, 16, s)) * smoothstep(0.6, 2.5, s);
    h += reef * 1.0 + (fbm2(x * 0.22, z * 0.22, 5) - 0.5) * 0.45 * smoothstep(0, 4, s);
    return Math.min(h, -0.12 * smoothstep(0, 1.5, s));
  }
  let h = 0.85 * smoothstep(0, 4.5, d) + 1.4 * smoothstep(4, 12, d);
  h += (fbm2(x * 0.06, z * 0.06, 9) - 0.4) * 2.0 * smoothstep(6, 16, d);
  const lx = x / K;
  const lz = z / K;
  h += 6 * Math.exp(-((lx - 10) ** 2 + (lz + 16) ** 2) / (2 * 11 * 11)) * smoothstep(2, 9, d);
  h += 3.2 * Math.exp(-((lx + 30) ** 2 + (lz + 9) ** 2) / (2 * 8 * 8)) * smoothstep(2, 9, d);
  return h;
}

export const ALL_SITES: readonly { x: number; z: number; r: number; blend?: number }[] = [
  SITES.captain, SITES.keep, SITES.tavern, SITES.well, SITES.towerEast, SITES.shipyard, SITES.pierRoot, SITES.islet, SITES.training, SITES.fishery, SITES.lumber_camp, SITES.marketplace,
  ...SITES.portPlots, ...SITES.houses,
];

const pads: { x: number; z: number; r: number; blend: number; h: number }[] = [];
/** Ground with pads: exactly level inside a pad; in blend zones the pads mix by weight, then ease into the raw ground. */
function padded(x: number, z: number) {
  let wsum = 0;
  let hsum = 0;
  let wmax = 0;
  for (const p of pads) {
    const dist = Math.hypot(x - p.x, z - p.z);
    if (dist >= p.r + p.blend) continue;
    const w = 1 - smoothstep(p.r, p.r + p.blend, dist);
    if (w >= 0.999) return p.h;
    const ww = w * w * w;
    wsum += ww;
    hsum += ww * p.h;
    wmax = Math.max(wmax, w);
  }
  const raw = rawHeight(x, z);
  return wsum > 0 ? THREE.MathUtils.lerp(raw, hsum / wsum, wmax) : raw;
}
// each pad takes the ground height left by the pads before it, so neighbouring pads meet without cliffs
// (port plots straddle the waterline, so they are not levelled)
const unlevelled = new Set<object>(SITES.portPlots);
for (const s of ALL_SITES) if (!unlevelled.has(s)) pads.push({ x: s.x, z: s.z, r: s.r, blend: s.blend ?? 3.5, h: Math.max(0.7, padded(s.x, s.z)) });

/** Ground height at (x, z), with building pads levelled. */
export function height(x: number, z: number) {
  return padded(x, z);
}

/** The old harbour's pier (port 1, fixed) and the water its ships use: nothing is built and no rock lies there. */
export const PIER_X = lay(5);
export const inHarbourZone = (x: number, z: number) => Math.abs(x - PIER_X) < 6 && z > lay(15.5) && z < lay(21.5) + 30;
/** The islet with the old lighthouse. */
export const onIslet = (x: number, z: number) => Math.hypot(x - SITES.islet.x, z - SITES.islet.z) < lay(9.5);

export interface RockSpot {
  x: number;
  y: number;
  z: number;
  /** Size (about its radius in metres). */
  s: number;
  sy: number;
  rx: number;
  ry: number;
  rz: number;
  seed: number;
  big: boolean;
}

/**
 * Rocks along the shore, big boulders on the north hill and sea stacks — deterministic, so building placement can steer
 * clear of them (see `src/game/placement.ts`). They keep off the roads, the old harbour and the lighthouse.
 */
export const ROCKS: readonly RockSpot[] = (() => {
  const out: RockSpot[] = [];
  const rr = rng(77);
  for (let x = lay(-100); x < lay(118); x += 1.6)
    for (let z = lay(-80); z < lay(88); z += 1.6) {
      const px = x + (rr() - 0.5) * 1.4;
      const pz = z + (rr() - 0.5) * 1.4;
      const d = coastSdf(px, pz);
      if (d < -1.4 || d > 1.8 || inHarbourZone(px, pz) || pathDistance(px, pz) < 1.6 || Math.hypot(px - SITES.islet.x, pz - SITES.islet.z) < 4) continue;
      const cluster = noise2(px * 0.07, pz * 0.07, 78);
      const north = pz < -8 ? 1.5 : 1;
      if (cluster < 0.5 || rr() > 0.5 * north) continue;
      const s = (0.6 + rr() * 1.4) * (cluster > 0.7 ? 1.6 : 1) * (pz < -12 ? 1.4 : 1);
      const seed = Math.floor(rr() * 1e6);
      const rx = (rr() - 0.5) * 0.3;
      const ry = rr() * 6.28;
      const rz = (rr() - 0.5) * 0.3;
      out.push({ x: px, y: height(px, pz) - 0.15 * s, z: pz, s, sy: s * (0.7 + rr() * 0.5), rx, ry, rz, seed, big: s > 1.8 });
    }
  for (const [lx, lz, s] of [[2, -24, 3.6], [16, -27, 3.2], [-6, -21, 2.6], [24, -18, 2.4], [74, -1, 2], [66, -12, 2.2], [78, -14, 1.8]] as const) {
    const x = lay(lx);
    const z = lay(lz);
    out.push({ x, y: height(x, z) - 0.4, z, s, sy: s * 0.85, rx: 0, ry: x * z, rz: 0, seed: Math.floor(x * 13 + z * 7), big: true });
  }
  return out;
})();

/** Sea stacks off the coast (layout x, z and size). */
export const SEA_STACKS: readonly (readonly [number, number, number])[] = [
  [-64, -18, 4.2], [-60, 31, 3], [-52, 38, 1.8], [50, 40, 3.4], [56, 35, 1.9], [92, -22, 3.2], [88, 4, 2.4], [62, -30, 2.8], [-22, -44, 3.4], [-14, -47, 2],
];

export function pathDistance(x: number, z: number) {
  let best = Infinity;
  for (const line of PATHS)
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, az] = line[i]!;
      const [bx, bz] = line[i + 1]!;
      const vx = bx - ax;
      const vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
      best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
    }
  return best;
}

const C = (hex: string) => new THREE.Color(hex);
const PAL = {
  sandWet: C("#c9a86c"),
  sand: C("#efd59c"),
  sandLight: C("#f6e3b4"),
  grassA: C("#8fc24c"),
  grassB: C("#5c9a36"),
  grassC: C("#a9cf5a"),
  dirt: C("#b08a57"),
  rock: C("#857a6f"),
  seabedShallow: C("#dcc488"),
  seabedDeep: C("#2c7d93"),
  corals: [C("#ff7a66"), C("#f4a24f"), C("#c977d6"), C("#ff9bb8"), C("#6fd3a5"), C("#ffd166")],
};

export interface Terrain {
  mesh: THREE.Mesh;
  heightTexture: THREE.DataTexture;
}

export function buildTerrain(): Terrain {
  const { cx, cz, sizeX, sizeZ, segX, segZ } = TERRAIN;
  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, 0, cz);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();

  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nor.getY(i);
    const n1 = fbm2(x * 0.08, z * 0.08, 41);
    const n2 = noise2(x * 0.6, z * 0.6, 43);
    if (y < -0.04) {
      // seabed: pale sand fading to deep blue, coral gardens on the reef shelf
      c.copy(PAL.seabedShallow).lerp(PAL.seabedDeep, smoothstep(0.4, 7, -y));
      const coral = smoothstep(0.58, 0.7, fbm2(x * 0.14, z * 0.14, 61)) * smoothstep(0.35, 1, -y) * (1 - smoothstep(3, 5.5, -y));
      if (coral > 0) {
        const pick = PAL.corals[Math.floor(noise2(x * 0.35, z * 0.35, 63) * PAL.corals.length * 0.999)]!;
        tmp.copy(pick).multiplyScalar(0.75 + n2 * 0.5);
        c.lerp(tmp, coral * (0.55 + 0.45 * n2));
      }
    } else {
      const sandTop = 1.05 + (n1 - 0.5) * 0.6;
      c.copy(PAL.sandWet).lerp(PAL.sand, smoothstep(0.0, 0.35, y)).lerp(PAL.sandLight, smoothstep(0.4, 0.9, y) * n2 * 0.5);
      const grass = smoothstep(sandTop, sandTop + 0.35, y);
      if (grass > 0) {
        tmp.copy(PAL.grassB).lerp(PAL.grassA, n1).lerp(PAL.grassC, smoothstep(0.55, 0.8, noise2(x * 0.15, z * 0.15, 47)) * 0.6);
        tmp.multiplyScalar(0.9 + n2 * 0.2);
        c.lerp(tmp, grass);
      }
      const dirt = (1 - smoothstep(0.7, 1.5, pathDistance(x, z) + (n2 - 0.5) * 0.8)) * smoothstep(0.3, 0.8, y);
      if (dirt > 0) c.lerp(PAL.dirt, dirt * 0.9);
      const steep = smoothstep(0.7, 0.52, ny) * smoothstep(0.8, 1.6, y);
      if (steep > 0) c.lerp(tmp.copy(PAL.rock).multiplyScalar(0.85 + n2 * 0.3), steep);
    }
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
  mesh.receiveShadow = true;

  // heights for the water shader (depth colour, foam, see-through shallows), one texel per vertex, in metres as half
  // floats: 8 bits (5 cm steps) put the waterline the shader drew off the mesh's, and the shore foam flickered along it
  // (PlaneGeometry rotated −90° about x lists its vertices row by row from minZ, x ascending — the texture's layout)
  const w = segX + 1;
  const h = segZ + 1;
  const data = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) data[i] = THREE.DataUtils.toHalfFloat(THREE.MathUtils.clamp(pos.getY(i), HEIGHT_TEX.min, HEIGHT_TEX.max));
  const heightTexture = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.HalfFloatType);
  heightTexture.magFilter = THREE.LinearFilter;
  heightTexture.minFilter = THREE.LinearFilter;
  heightTexture.needsUpdate = true;
  return { mesh, heightTexture };
}
