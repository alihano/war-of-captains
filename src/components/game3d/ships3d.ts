/**
 * Detailed procedural sailing ships (Royal Man-o'-War, galleon, brigantine, sloop). The hull is lofted from cross-sections with painted
 * bulwarks, planked strakes, wales and a tarred bottom; castles, a windowed stern with lanterns, two rows of gun ports
 * with run-out cannon, deck fittings, masts with fighting tops, panelled billowing sails (or furled on the yards), gaff
 * and jib sails, standing rigging with ratlines, a figurehead and anchors.
 * Local frame: bow towards +x, waterline at y = 0. Sails carry an `aFlutter` attribute for the scene's sail shader.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { barrel, between, col, crate, Kit, mat, ropeCoil, triangles } from "./models";
import { rng, smoothstep } from "./noise";

export type ShipKind = "firstrate" | "steamer" | "manowar" | "wargalleon" | "phantom" | "tern" | "galleon" | "junk" | "brigantine" | "galley" | "schooner" | "xebec" | "sloop" | "dinghy";

export interface ShipSpec {
  kind: ShipKind;
  /** Bulwark / castle paint. */
  paint: string;
  sail: string;
  trim: string;
  furled?: boolean;
  seed: number;
  /** Ghost Vessel: tattered sails with holes and pale green lantern light. */
  ghostly?: boolean;
  /**
   * The sides painted like an 18th-century ship's instead of bare wood: `top` the strake under the
   * rail, `upper` the band along the gun deck (a frigate's ochre stripe), `wale` the thick wale below it, `lower` the
   * band of a lower gun deck (a two-decker's second stripe).
   */
  strakes?: { top?: string; upper?: string; wale?: string; lower?: string };
  /** Fearsome (the Black Leviathan): ragged sails, red fire glowing in the ports and windows, a skull for a figurehead. */
  dread?: boolean;
  /** A nation's colours in place of the Jolly Roger at the main truck (and, bigger, on an ensign staff astern if she has one). */
  ensign?: "spain" | "none";
}

/** A crewman's job aboard: on deck, at a gun, aloft on the lookout, or an officer aft. */
export type CrewRole = "deck" | "gunner" | "lookout" | "officer";
/**
 * A crewman as he stands aboard, in the ship's own units: the scene draws a person 1.9 tall at 0.82 × 0.7 aboard
 * (scene.ts PIRATE_SCALE, SHIP_CREW_SCALE), about 1.1; with a little room for raised arms. Stations are kept this clear.
 */
const CREW_HEIGHT = 1.25;
const CREW_RADIUS = 0.22;

export interface ShipMaterials {
  hull: THREE.Material;
  sail: THREE.Material;
  rigging: THREE.LineBasicMaterial;
}

export interface BuiltShip {
  group: THREE.Group;
  length: number;
  /** Mast trucks for flags (main mast flies the Jolly Roger). */
  flags: { pos: THREE.Vector3; jolly: boolean; stern?: boolean }[];
  /** Deck spots where crew can stand (the first few are the classic ones; more follow for a full crew). */
  crew: THREE.Vector3[];
  /** For each spot: which way the man there faces (radians about y; null = any), and his job. */
  crewFacing: (number | null)[];
  crewRole: CrewRole[];
  /** Muzzles of the run-out cannon in the gun ports (`side` 1 = starboard, +z; -1 = port), bow to stern on each side. */
  guns: { at: THREE.Vector3; side: 1 | -1 }[];
  /** Tops of a steamship's funnels (the scene sets them smoking). */
  stacks: THREE.Vector3[];
  /**
   * The canvas as set (the sails mesh) and as furled on the yards (a hidden mesh of bundles), for a ship that takes in
   * her sails at sea. Null on a ship built furled, or with no sails.
   */
  canvas: { set: THREE.Mesh; furled: THREE.Mesh } | null;
  dispose(): void;
}

interface MastDef {
  t: number;
  /** Heights above deck: fighting top, topmast head, topgallant head (0 = none). */
  h: [number, number, number];
  square: 0 | 1 | 2 | 3;
  gaff?: boolean;
  /** A lateen rig: one long yard slung slantwise across a short mast, a big triangular sail under it (the dinghy). */
  lateen?: boolean;
  /** A junk's mast: no tops or yards, a big ribbed lug sail stiffened by battens. */
  junk?: boolean;
  /** Rake of the mast, forward positive (radians). */
  rake?: number;
}

interface Dims {
  L: number;
  B: number;
  F: number;
  D: number;
  masts: MastDef[];
  quarter: [number, number];
  poop?: [number, number];
  fore?: [number, number];
  ports: number;
  lowerPorts: number;
  /** A third (middle) gun deck — the Man-o'-War's. */
  midPorts?: number;
  bowsprit: number;
  boat: boolean;
  /**
   * The hull's lines: the sheer's rise at [stern, bow] (1 = usual), the
   * breadth kept at the ends (0 = fine; a junk's bluff bow), a beak or ram reaching past the stem.
   */
  sheer?: [number, number];
  ends?: number;
  beak?: number;
  /** Oars a side (a galley's). */
  oars?: number;
  /**
   * The length its fittings and rig are sized for (default L): a longer hull with the same masts, ports and castles
   *.
   */
  kRef?: number;
  /** A junk: no European stern galleries, figurehead or head rails, no stays; eyes painted on the bow. */
  eastern?: boolean;
  /** A square spritsail under the bowsprit (an old galleon's). */
  spritsail?: boolean;
  /** A steamship's funnels (where along the hull) and her paddle wheels (where, both sides). */
  funnels?: number[];
  paddles?: number;
}

const DIMS: Record<ShipKind, Dims> = {
  // the Black Leviathan as a first-rate ship of the line:
  // the longest and tallest hull afloat, four gun decks of 11 ports a side in columns, three towering square-rigged
  // masts (a spanker on the mizzen), staysails between them, a long bowsprit with three jibs and a spritsail
  firstrate: {
    // 25 long, rigged as for 21
    L: 25, B: 5.3, F: 3.1, D: 2.2, kRef: 21,
    masts: [
      { t: 0.17, h: [6.2, 10.6, 13.8], square: 3, gaff: true },
      { t: 0.47, h: [7.8, 13.4, 17.4], square: 3 },
      { t: 0.75, h: [7.2, 12.4, 16.0], square: 3 },
    ],
    quarter: [0.3, 1.55], poop: [0.16, 1.45], fore: [0.86, 1.05], ports: 13, lowerPorts: 13, midPorts: 13, bowsprit: 7.4, boat: true, sheer: [1.55, 1.95],
  },
  // the king's flagship: longer and taller than a galleon, three gun decks, topgallants on every mast
  manowar: {
    L: 16.5, B: 4.7, F: 2.3, D: 2.0,
    masts: [
      { t: 0.2, h: [5.2, 8.8, 11.4], square: 3, gaff: true },
      { t: 0.48, h: [6.6, 11.2, 14.6], square: 3 },
      { t: 0.74, h: [6.0, 10.2, 13.2], square: 3 },
    ],
    quarter: [0.34, 1.2], poop: [0.18, 1.1], fore: [0.83, 1.0], ports: 8, lowerPorts: 8, midPorts: 8, bowsprit: 6.2, boat: true,
  },
  // a corsair schooner: long, low
  // and flush, a great gaff sail on each of three masts, square topsails on the foremast, a long bowsprit
  tern: {
    L: 15.0, B: 3.7, F: 1.4, D: 1.6,
    masts: [
      { t: 0.22, h: [6.6, 9.8, 0], square: 0, gaff: true },
      { t: 0.48, h: [7.2, 10.6, 0], square: 0, gaff: true },
      { t: 0.74, h: [6.8, 10.0, 0], square: 1, gaff: true },
    ],
    // 9 guns a side
    quarter: [0.2, 0.6], ports: 9, lowerPorts: 0, bowsprit: 5.4, boat: true, sheer: [1.1, 1.15],
  },
  // the Black Leviathan: the longest hull afloat, an iron
  // ram, paddle wheels in great boxes amidships, two tall funnels between the main and fore masts, three masts of
  // canvas still, two gun decks
  steamer: {
    L: 18.5, B: 5.0, F: 2.2, D: 2.1,
    masts: [
      { t: 0.15, h: [5.2, 8.6, 0], square: 1, gaff: true },
      { t: 0.4, h: [6.8, 11.4, 14.4], square: 3 },
      { t: 0.77, h: [6.4, 10.6, 13.4], square: 3 },
    ],
    // 20 guns a side, 10 above 10, none behind the paddle boxes
    quarter: [0.3, 1.2], poop: [0.15, 1.0], fore: [0.85, 1.0], ports: 12, lowerPorts: 12, bowsprit: 6, boat: true, sheer: [1.3, 1.2], beak: 3.2, funnels: [0.52, 0.64], paddles: 0.58,
  },
  // a Spanish war galleon: four masts — two lateen
  // mizzens aft, square-rigged main and fore — a spritsail under the bowsprit, towering castles, two gun decks
  wargalleon: {
    L: 15.0, B: 4.4, F: 1.8, D: 1.9,
    masts: [
      { t: 0.07, h: [4.0, 0, 0], square: 0, lateen: true },
      { t: 0.25, h: [5.2, 0, 0], square: 0, lateen: true },
      { t: 0.5, h: [6.4, 10.8, 13.6], square: 3 },
      { t: 0.76, h: [5.8, 9.8, 0], square: 2 },
    ],
    // 16 guns a side, 8 above 8
    quarter: [0.36, 1.3], poop: [0.2, 1.2], fore: [0.84, 1.1], ports: 8, lowerPorts: 8, bowsprit: 5.6, boat: true, sheer: [1.5, 1.3], spritsail: true,
  },
  // the Ghost Vessel: no castles — a long, low, flush phantom
  // frigate with a deep sweep up to the bow, three tall masts raked hard aft and a long bowsprit; 15 guns a side
  phantom: {
    L: 15.4, B: 3.9, F: 1.35, D: 1.7,
    masts: [
      { t: 0.19, h: [5.8, 9.4, 0], square: 2, gaff: true, rake: -0.11 },
      { t: 0.46, h: [7.2, 11.8, 15.0], square: 3, rake: -0.09 },
      { t: 0.72, h: [6.6, 10.8, 13.6], square: 3, rake: -0.07 },
    ],
    quarter: [0.2, 0.5], ports: 8, lowerPorts: 7, bowsprit: 6.4, boat: false, sheer: [0.9, 2.1],
  },
  // a South Seas war junk: a bluff bow, a towering stern,
  // three masts with big ribbed sails, eyes painted on the bow
  junk: {
    L: 12.6, B: 4.0, F: 1.5, D: 1.5,
    masts: [
      { t: 0.24, h: [6.0, 0, 0], square: 0, junk: true, rake: -0.04 },
      { t: 0.53, h: [8.6, 0, 0], square: 0, junk: true },
      { t: 0.82, h: [7.0, 0, 0], square: 0, junk: true, rake: 0.13 },
    ],
    // 7 guns a side
    quarter: [0.3, 1.0], ports: 7, lowerPorts: 0, bowsprit: 0, boat: true, sheer: [2.6, 1.5], ends: 0.5, eastern: true,
  },
  galleon: {
    L: 13.5, B: 4.0, F: 1.6, D: 1.75,
    masts: [
      { t: 0.22, h: [4.4, 7.6, 0], square: 1, gaff: true },
      { t: 0.5, h: [5.6, 9.4, 12.2], square: 3 },
      { t: 0.74, h: [5.0, 8.6, 11.0], square: 3 },
    ],
    // towering castles fore and aft, as the old galleons had
    quarter: [0.34, 1.2], poop: [0.16, 1.1], fore: [0.84, 0.98], ports: 7, lowerPorts: 6, bowsprit: 5, boat: true,
  },
  brigantine: {
    L: 10.8, B: 3.3, F: 1.3, D: 1.45,
    masts: [
      { t: 0.4, h: [4.8, 8.2, 0], square: 1, gaff: true },
      { t: 0.68, h: [4.4, 7.6, 9.8], square: 3 },
    ],
    // 8 guns a side
    quarter: [0.28, 0.9], fore: [0.86, 0.6], ports: 8, lowerPorts: 0, bowsprit: 4, boat: true,
  },
  // a war galley: long, low and narrow, a ram at the bow, two
  // square-rigged masts and a bank of oars along each side
  galley: {
    L: 12.4, B: 2.7, F: 0.95, D: 0.95,
    masts: [
      { t: 0.4, h: [5.4, 8.0, 0], square: 1 },
      { t: 0.7, h: [4.8, 7.2, 0], square: 1 },
    ],
    // 5 guns a side, 11 oars
    quarter: [0.18, 0.55], fore: [0.88, 0.5], ports: 5, lowerPorts: 0, bowsprit: 0, boat: false, sheer: [1.4, 1.1], beak: 2.6, oars: 11,
  },
  schooner: {
    L: 9.4, B: 2.9, F: 1.15, D: 1.25,
    masts: [
      { t: 0.36, h: [5.8, 8.8, 0], square: 0, gaff: true },
      { t: 0.66, h: [5.2, 8.2, 0], square: 1, gaff: true },
    ],
    // 6 guns a side
    quarter: [0.24, 0.66], ports: 6, lowerPorts: 0, bowsprit: 4.2, boat: true,
  },
  // a Barbary xebec: three raked masts with lateen sails, a beak
  // at the bow and the ends swept up
  xebec: {
    L: 11.0, B: 2.9, F: 1.1, D: 1.2,
    masts: [
      { t: 0.16, h: [5.0, 0, 0], square: 0, lateen: true, rake: 0.04 },
      { t: 0.5, h: [7.0, 0, 0], square: 0, lateen: true, rake: 0.02 },
      { t: 0.79, h: [6.2, 0, 0], square: 0, lateen: true, rake: 0.16 },
    ],
    // 5 guns a side
    quarter: [0.2, 0.55], ports: 5, lowerPorts: 0, bowsprit: 2.4, boat: false, sheer: [1.7, 1.5], beak: 2.4,
  },
  sloop: {
    L: 7.8, B: 2.7, F: 1.05, D: 1.15,
    masts: [{ t: 0.56, h: [5.0, 7.6, 0], square: 1, gaff: true }],
    // 4 guns a side: the Dinghy class sails this model
    quarter: [0.22, 0.62], ports: 4, lowerPorts: 0, bowsprit: 3.4, boat: false,
  },
  // a corsair's little lateen-rigged boat: low and open, one
  // raked mast with a long slanting yard and a striped triangular sail, two guns a side
  dinghy: {
    L: 6.4, B: 2.3, F: 0.72, D: 0.8,
    masts: [{ t: 0.58, h: [4.6, 0, 0], square: 0, lateen: true }],
    quarter: [0.17, 0.38], ports: 2, lowerPorts: 0, bowsprit: 1.4, boat: false,
  },
};

const WOOD_A = "#7c4b29";
const WOOD_B = "#6b4024";
const WALE = "#2e1d12";
const TAR = "#2f241d";
/** A first-rate's coppered bottom, weathered to a pinkish tan. */
const COPPER = "#c49a7c";
const DECK = "#c49a63";
const IRON = "#2f3236";
/**
 * Ships' guns: dark grey gunmetal barrels on grey carriages, on every
 * ship — the deck guns and the muzzles run out of the ports.
 */
const GUNMETAL = "#7a8188";
const GUNMETAL_DARK = "#5b6268";
/** The bright worn metal of a muzzle ring and the black of the bore. */
const GUNMETAL_LIGHT = "#a7aeb5";
const BORE = "#050505";
const CARRIAGE = "#77746d";
const TRUCK = "#57544f";

/** A ship's deck gun: a grey carriage with its cheeks and four trucks, a pale gunmetal barrel with its reinforcing rings,
 * muzzle swell, trunnions and cascabel. Muzzle along +x. */
function shipCannon(seed: number) {
  const k = new Kit();
  // the carriage: bed, two stepped cheeks, axletrees and four trucks
  k.add(new THREE.BoxGeometry(1.0, 0.14, 0.6), CARRIAGE, mat(0, 0.2, 0), 0.06, seed);
  for (const sz of [-1, 1]) {
    k.add(new THREE.BoxGeometry(0.92, 0.26, 0.09), CARRIAGE, mat(0.02, 0.38, sz * 0.24), 0.06, seed + 1);
    k.add(new THREE.BoxGeometry(0.45, 0.14, 0.09), CARRIAGE, mat(-0.22, 0.56, sz * 0.24), 0.06, seed + 2);
  }
  for (const sx of [-0.33, 0.33]) k.add(new THREE.BoxGeometry(0.1, 0.1, 0.72), TRUCK, mat(sx, 0.15, 0));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.add(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10), TRUCK, mat(sx * 0.33, 0.15, sz * 0.36, Math.PI / 2, 0, 0));
  // the barrel, lying a little cocked up, breech aft
  const tilt = -Math.PI / 2 + 0.1;
  const along = (u: number) => ({ x: -0.5 + u * 1.45 * Math.cos(0.1), y: 0.58 + u * 1.45 * Math.sin(0.1) });
  const piece = (u: number, len: number, r0: number, r1: number, c: string) => {
    const p = along(u);
    k.add(new THREE.CylinderGeometry(r1, r0, len, 14), c, mat(p.x, p.y, 0, 0, 0, tilt));
  };
  piece(0.38, 1.1, 0.19, 0.13, GUNMETAL);
  piece(0.86, 0.36, 0.13, 0.125, GUNMETAL);
  // rings: base ring at the breech, the reinforce rings, the muzzle swell
  for (const [u, r] of [[0.02, 0.205], [0.24, 0.185], [0.5, 0.16], [0.7, 0.145]] as const) piece(u, 0.045, r, r, GUNMETAL_LIGHT);
  piece(0.97, 0.1, 0.15, 0.155, GUNMETAL);
  piece(1.0, 0.035, 0.16, 0.16, GUNMETAL_LIGHT);
  // the bore
  const m = along(1.02);
  k.add(new THREE.CylinderGeometry(0.08, 0.08, 0.02, 12), BORE, mat(m.x, m.y, 0, 0, 0, tilt));
  // trunnions across, the cascabel knob behind
  const tr = along(0.42);
  k.add(new THREE.CylinderGeometry(0.06, 0.06, 0.5, 8), GUNMETAL_DARK, mat(tr.x, tr.y, 0, Math.PI / 2, 0, 0));
  const cb = along(-0.05);
  k.add(new THREE.SphereGeometry(0.09, 10, 8), GUNMETAL, mat(cb.x - 0.04, cb.y, 0));
  k.add(new THREE.CylinderGeometry(0.05, 0.08, 0.08, 8), GUNMETAL_DARK, mat(cb.x + 0.02, cb.y, 0, 0, 0, tilt));
  return k.build();
}
const GLASS = "#ffcd6a";

type Tri = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Builds a sail geometry (position, color, aFlutter, aReef) from a grid of points. aReef: where each point goes when the
 * sail is taken in — the top row (a square sail's yard), or the bottom row for a gaff sail or a junk's, which come down to their booms.
 */
function sailFromGrid(pts: THREE.Vector3[][], flutter: (u: number, v: number) => [number, number], color: (u: number, v: number) => THREE.Color, hole?: (i: number, j: number) => boolean, reefTo: "top" | "bottom" = "top") {
  const rows = pts.length - 1;
  const cols = pts[0]!.length - 1;
  const pos: number[] = [];
  const colr: number[] = [];
  const fl: number[] = [];
  const reef: number[] = [];
  const push = (i: number, j: number, c: THREE.Color) => {
    const p = pts[i]![j]!;
    pos.push(p.x, p.y, p.z);
    colr.push(c.r, c.g, c.b);
    fl.push(...flutter(j / cols, i / rows));
    const q = pts[reefTo === "top" ? rows : 0]![j]!;
    reef.push(q.x, q.y, q.z);
  };
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      if (hole?.(i, j)) continue;
      const c = color((j + 0.5) / cols, (i + 0.5) / rows);
      push(i, j, c);
      push(i + 1, j, c);
      push(i + 1, j + 1, c);
      push(i, j, c);
      push(i + 1, j + 1, c);
      push(i, j + 1, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
  g.setAttribute("aFlutter", new THREE.Float32BufferAttribute(fl, 2));
  g.setAttribute("aReef", new THREE.Float32BufferAttribute(reef, 3));
  g.computeVertexNormals();
  return g;
}

/** Where a point of a triangular sail goes when it is taken in: onto its yard or stay (the edge from `a` to `b`). */
function reefOnto(a: THREE.Vector3, b: THREE.Vector3, toB: number, toClew: number) {
  const t = toClew < 0.999 ? toB / (1 - toClew) : 0.5;
  return a.clone().lerp(b, Math.min(1, Math.max(0, t)));
}

/** Cloth panels: alternate shades per column, darker bolt-rope edges, a reef band near the head. */
function clothColor(base: THREE.Color, cols: number) {
  return (u: number, v: number) => {
    const c = Math.floor(u * cols);
    let k = c % 2 ? 0.93 : 1.0;
    if (c === 0 || c === cols - 1) k *= 0.9;
    if (v > 0.78 && v < 0.84) k *= 0.9;
    return base.clone().multiplyScalar(k * (0.9 + 0.12 * v));
  };
}

export function buildShip(spec: ShipSpec, mats: ShipMaterials): BuiltShip {
  const d = DIMS[spec.kind];
  const { L, B, F, D } = d;
  const k = (d.kRef ?? L) / 13.5;
  const r = rng(spec.seed);
  const paint = col(spec.paint);
  const trim = spec.trim;
  const sailCol = col(spec.sail);
  const glass = spec.ghostly ? "#7ff5e1" : spec.dread ? "#ff4a24" : GLASS;
  /** A flagship (the Man-o'-War, the first-rate): stacked gun decks, three rows of stern windows, five lanterns, an ensign. */
  const royal = spec.kind === "manowar" || spec.kind === "firstrate";
  const firstRate = spec.kind === "firstrate";
  /** Torn cells in a Ghost Vessel's sails (none on other ships). */
  const tear =
    spec.ghostly || spec.dread ? (i: number, j: number) => ((i * 7 + j * 13 + spec.seed) % (spec.dread ? 13 : 11) === 0 || (i === 0 && (j * 5 + spec.seed) % 4 === 0)) : undefined;

  const ends = d.ends ?? 0;
  const [sheerS, sheerB] = d.sheer ?? [1, 1];
  const fineW = (t: number) => (B / 2) * (t < 0.6 ? 0.8 + 0.2 * smoothstep(0, 0.6, t) : Math.pow(Math.max(0, Math.cos(((t - 0.6) / 0.4) * (Math.PI / 2))), 0.62));
  // a junk's bluff bow keeps its breadth to the stem (a flat bow transom), a little narrower at the very end
  const halfW = (t: number) => (ends ? Math.max(fineW(t), (B / 2) * ends * (1 - 0.25 * smoothstep(0.9, 1, t))) : fineW(t));
  const deckY = (t: number) => F + 0.55 * F * Math.pow(1 - t, 2.6) * sheerS + 0.5 * F * Math.pow(t, 3.2) * sheerB;
  const keelY = (t: number) => -D * (1 - 0.85 * smoothstep(0.84, 1, t)) * (1 - 0.35 * smoothstep(0.14, 0, t));
  const xAt = (t: number) => -L / 2 + L * t;
  const bul = 0.42 * k;

  // ---- hull -----------------------------------------------------------------------------------
  const N = 30;
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const x = xAt(t);
    const w = Math.max(0.002, halfW(t));
    const yd = deckY(t);
    const yk = keelY(t);
    const side = [
      V(x, yd + bul, w * 0.9),
      V(x, yd - 0.05, w * 0.95),
      V(x, yd - 0.05 - (yd - 0.05 - (yd - 0.5 * F)) / 3, w * 0.97),
      V(x, yd - 0.05 - ((yd - 0.05 - (yd - 0.5 * F)) * 2) / 3, w * 0.99),
      V(x, yd - 0.5 * F, w),
      V(x, (yd - 0.5 * F + 0.12) / 2, w * 0.995),
      V(x, 0.12, w * 0.98),
      V(x, yk * 0.5, w * 0.78),
      V(x, yk * 0.9, w * 0.25),
      V(x, yk, 0),
    ];
    rows.push([...side.map((p) => V(p.x, p.y, -p.z)), ...side.slice(0, -1).reverse()]);
  }
  // the sides: bare planking, or painted strakes (a little darker on the lower plank of a band, so the planking shows)
  const st = spec.strakes ?? {};
  const shade = (c: string, k2: number) => col(c).multiplyScalar(k2);
  const bands = [
    paint,
    st.top ? col(st.top) : col(WOOD_A),
    st.upper ? col(st.upper) : col(WOOD_B),
    st.upper ? shade(st.upper, 0.9) : col(WOOD_A),
    col(st.wale ?? WALE),
    st.lower ? col(st.lower) : col(WOOD_B),
    col(firstRate ? COPPER : TAR),
    col(firstRate ? COPPER : TAR),
    col(firstRate ? COPPER : TAR),
  ];
  const bandFor = (j: number) => bands[j < 9 ? j : 17 - j]!;
  const tris: Tri[] = [];
  for (let i = 0; i < N; i++)
    for (let j = 0; j < 18; j++) {
      const a = rows[i]![j]!;
      const b = rows[i]![j + 1]!;
      const c = rows[i + 1]![j + 1]!;
      const e = rows[i + 1]![j]!;
      const kc = bandFor(j).clone().multiplyScalar(0.93 + r() * 0.12);
      tris.push([a, e, c, kc], [a, c, b, kc]);
    }
  if (firstRate) {
    const ochre = col(spec.trim);
    for (const f of [0.26, 0.47, 0.68, 0.89]) {
      const h2 = 0.075 * F;
      for (let i = 0; i < N; i++) {
        const ta = Math.max(0.03, i / N);
        const tb = Math.min(0.95, (i + 1) / N);
        if (tb <= ta) continue;
        for (const sz of [-1, 1]) {
          const p = (t: number, dy: number) => V(xAt(t), deckY(t) - f * F + dy, sz * (halfW(t) * 0.995 + 0.02));
          if (deckY(ta) - f * F - h2 < 0.25) continue;
          const kc = ochre.clone().multiplyScalar(0.94 + r() * 0.1);
          const a = p(ta, -h2);
          const b = p(tb, -h2);
          const c = p(tb, h2);
          const e = p(ta, h2);
          tris.push([a, b, c, kc], [a, c, e, kc], [a, c, b, kc], [a, e, c, kc]);
        }
      }
    }
  }
  // main deck: planks run fore and aft (strips across the beam)
  const strips = 7;
  for (let i = 0; i < N; i++)
    for (let s = 0; s < strips; s++) {
      const t0 = i / N;
      const t1 = (i + 1) / N;
      const p = (t: number, f: number) => V(xAt(t), deckY(t) - 0.05, (f * 2 - 1) * halfW(t) * 0.95);
      const kc = col(DECK).multiplyScalar((s % 2 ? 0.92 : 1) * (0.95 + r() * 0.08));
      tris.push([p(t0, s / strips), p(t1, s / strips), p(t1, (s + 1) / strips), kc], [p(t0, s / strips), p(t1, (s + 1) / strips), p(t0, (s + 1) / strips), kc]);
    }
  const stern = rows[0]!;
  const sc = V(stern[9]!.x, F * 0.7, 0);
  for (let j = 0; j < 18; j++) tris.push([sc, stern[j]!, stern[j + 1]!, paint.clone().multiplyScalar(0.8)]);
  // a bluff bow is closed by its own flat transom
  if (ends) {
    const bowRow = rows[N]!;
    const bc = V(bowRow[9]!.x, F * 0.7, 0);
    // both windings, so it is solid from outside whichever way the section runs (from ahead the
    // junk looked hollow, the sea showing through)
    for (let j = 0; j < 18; j++) {
      const c = paint.clone().multiplyScalar(0.8);
      tris.push([bc, bowRow[j + 1]!, bowRow[j]!, c], [bc, bowRow[j]!, bowRow[j + 1]!, c]);
    }
    // and the bulwark across the top, rail to rail (it left a V open over the bow, the sea showing through)
    const cTop = paint.clone().multiplyScalar(0.8);
    tris.push([bc, bowRow[18]!, bowRow[0]!, cTop], [bc, bowRow[0]!, bowRow[18]!, cTop]);
  }
  const hull = new Kit();
  hull.add(triangles(tris), "keep", undefined, 0.02, spec.seed);
  /** The sails as furled bundles on their yards, built beside the set sails so they can be swapped in (see `canvas`). */
  const furl = new Kit();

  // rails and wales along the sides
  for (let i = 0; i < N; i++)
    for (const side of [1, 17] as const) {
      const j0 = side === 1 ? 0 : 18;
      const sgn = side === 1 ? 1 : -1;
      const top0 = rows[i]![j0]!;
      const top1 = rows[i + 1]![j0]!;
      hull.add(new THREE.CylinderGeometry(0.07 * k, 0.07 * k, 1, 4), "#4a2c18", between(top0, top1));
      const g0 = rows[i]![side]!.clone().add(V(0, 0, -0.03 * sgn));
      const g1 = rows[i + 1]![side]!.clone().add(V(0, 0, -0.03 * sgn));
      hull.add(new THREE.CylinderGeometry(0.05 * k, 0.05 * k, 1, 4), trim, between(g0, g1));
      const w0 = rows[i]![side === 1 ? 4 : 14]!.clone().add(V(0, 0, -0.04 * sgn));
      const w1 = rows[i + 1]![side === 1 ? 4 : 14]!.clone().add(V(0, 0, -0.04 * sgn));
      hull.add(new THREE.CylinderGeometry(0.08 * k, 0.08 * k, 1, 4), WALE, between(w0, w1));
      // the flagship's gilded bands between its gun decks
      if (royal && !firstRate)
        for (const f of [0.44, 0.72]) {
          const ta = i / N;
          const tb = (i + 1) / N;
          const a = V(xAt(ta), deckY(ta) - f * F, -sgn * (halfW(ta) + 0.03));
          const b = V(xAt(tb), deckY(tb) - f * F, -sgn * (halfW(tb) + 0.03));
          hull.add(new THREE.CylinderGeometry(0.06 * k, 0.06 * k, 1, 4), trim, between(a, b));
        }
    }

  // castles: quarterdeck (+ poop), forecastle — boxes per hull segment so they follow the sheer and taper
  const deckFaces = (top: string, sideCol: THREE.Color) => (_p: THREE.Vector3, n: THREE.Vector3, out: THREE.Color) => (n.y > 0.8 ? out.set(top) : out.copy(sideCol));
  const castle = (t0: number, t1: number, h: number, base: (t: number) => number, widthK: number) => {
    const segs = Math.max(2, Math.round((t1 - t0) * N));
    for (let s = 0; s < segs; s++) {
      const ta = t0 + ((t1 - t0) * s) / segs;
      const tb = t0 + ((t1 - t0) * (s + 1)) / segs;
      const tm = (ta + tb) / 2;
      const w = Math.max(0.2, halfW(tm) * widthK) * 2;
      hull.add(new THREE.BoxGeometry(xAt(tb) - xAt(ta) + 0.02, h, w), deckFaces(DECK, paint), mat(xAt(tm), base(tm) + h / 2, 0), 0.04, s, true);
    }
    // balustrade along the castle top
    for (const sz of [-1, 1])
      for (let s = 0; s <= segs * 2; s++) {
        const t = t0 + ((t1 - t0) * s) / (segs * 2);
        hull.add(new THREE.CylinderGeometry(0.035 * k, 0.035 * k, 0.4 * k, 4), "#4a2c18", mat(xAt(t), base(t) + h + 0.2 * k, sz * Math.max(0.2, halfW(t) * widthK) * 0.96));
      }
    // windows along the sides
    for (let s = 0; s < segs; s++)
      for (const sz of [-1, 1]) {
        const t = t0 + ((t1 - t0) * (s + 0.5)) / segs;
        hull.add(new THREE.BoxGeometry(0.34 * k, 0.32 * k, 0.06), glass, mat(xAt(t), base(t) + h * 0.55, sz * (Math.max(0.2, halfW(t) * widthK) + 0.02)));
        hull.add(new THREE.BoxGeometry(0.44 * k, 0.06 * k, 0.07), trim, mat(xAt(t), base(t) + h * 0.55 + 0.2 * k, sz * (Math.max(0.2, halfW(t) * widthK) + 0.03)));
      }
  };
  const [tq, hq] = d.quarter;
  castle(0, tq, hq, (t) => deckY(t) - 0.05, 0.93);
  // bulkhead at the front of the quarterdeck: door and windows
  const xq = xAt(tq);
  const yq = deckY(tq) - 0.05;
  hull.add(new THREE.BoxGeometry(0.06, 1.0 * hq, 0.55 * k), "#3d2414", mat(xq + 0.02, yq + 0.5 * hq, 0));
  for (const sz of [-1, 1]) hull.add(new THREE.BoxGeometry(0.06, 0.3 * k, 0.34 * k), glass, mat(xq + 0.02, yq + 0.6 * hq, sz * halfW(tq) * 0.5));
  if (d.poop) castle(0, d.poop[0], d.poop[1], (t) => deckY(t) - 0.05 + hq, 0.86);
  if (d.fore) castle(d.fore[0], 0.97, d.fore[1], (t) => deckY(t) - 0.05, 0.92);

  // stern: transom panel with two rows of gallery windows, gilded carving and three lanterns
  const topStern = deckY(0) - 0.05 + hq + (d.poop ? d.poop[1] : 0);
  const w0 = halfW(0) * 0.93;
  const sx = -L / 2 - 0.06;
  hull.add(new THREE.BoxGeometry(0.14, topStern - F * 0.45, w0 * 2), spec.paint, mat(sx, (topStern + F * 0.45) / 2, 0));
  const winRows = d.eastern ? 0 : royal ? 3 : d.poop ? 2 : 1;
  for (let rr = 0; rr < winRows; rr++)
    for (let i = 0; i < 5; i++) {
      const z = -w0 * 0.72 + (i * w0 * 1.44) / 4;
      const y = deckY(0) + 0.25 * k + rr * hq * 0.95;
      hull.add(new THREE.BoxGeometry(0.06, 0.4 * k, 0.32 * k), glass, mat(sx - 0.05, y, z));
      hull.add(new THREE.BoxGeometry(0.07, 0.5 * k, 0.06), trim, mat(sx - 0.06, y, z + 0.2 * k));
    }
  for (const y of [deckY(0) - 0.15, topStern - 0.1]) hull.add(new THREE.BoxGeometry(0.08, 0.1 * k, w0 * 2), trim, mat(sx - 0.05, y, 0));
  // a junk's stern carries a painted emblem instead of windows
  if (d.eastern) {
    hull.add(new THREE.CylinderGeometry(0.75 * k, 0.75 * k, 0.05, 16), trim, mat(sx - 0.07, (topStern + deckY(0)) / 2, 0, 0, 0, Math.PI / 2));
    hull.add(new THREE.CylinderGeometry(0.5 * k, 0.5 * k, 0.06, 16), "#8a2a1e", mat(sx - 0.08, (topStern + deckY(0)) / 2, 0, 0, 0, Math.PI / 2));
  }
  hull.add(new THREE.SphereGeometry(0.22 * k, 8, 6), trim, mat(sx - 0.1, deckY(0) - 0.45 * k, 0, 0, 0, 0, 0.5, 1, 1.4));
  const lanterns = royal ? [-w0 * 0.8, -w0 * 0.4, 0, w0 * 0.4, w0 * 0.8] : spec.kind === "dinghy" ? [0] : [-w0 * 0.7, 0, w0 * 0.7];
  for (const z of lanterns) {
    hull.add(new THREE.CylinderGeometry(0.04 * k, 0.04 * k, 0.6 * k, 4), IRON, mat(sx + 0.1, topStern + 0.3 * k, z));
    hull.add(new THREE.CylinderGeometry(0.16 * k, 0.12 * k, 0.42 * k, 6), glass, mat(sx + 0.1, topStern + 0.75 * k, z));
    hull.add(new THREE.ConeGeometry(0.2 * k, 0.24 * k, 6), trim, mat(sx + 0.1, topStern + 1.06 * k, z));
  }
  // quarter galleries (not on the little dinghy)
  for (const sz of spec.kind === "dinghy" || d.eastern || d.oars ? [] : [-1, 1]) {
    hull.add(new THREE.BoxGeometry(1.3 * k, hq * 0.85, 0.35 * k), spec.paint, mat(-L / 2 + 0.75 * k, deckY(0.05) + hq * 0.45, sz * (halfW(0.05) + 0.12 * k)));
    for (let i = 0; i < 2; i++) hull.add(new THREE.BoxGeometry(0.3 * k, 0.32 * k, 0.06), glass, mat(-L / 2 + 0.45 * k + i * 0.6 * k, deckY(0.05) + hq * 0.5, sz * (halfW(0.05) + 0.3 * k)));
    hull.add(new THREE.ConeGeometry(0.3 * k, 0.5 * k, 4), trim, mat(-L / 2 + 0.75 * k, deckY(0.05) - 0.2 * k, sz * (halfW(0.05) + 0.12 * k), Math.PI, 0, 0));
  }

  // gun ports with red lids and run-out cannon, in orderly tiers: every tier of
  // a ship spans the same stretch of hull at an even spacing, a lower tier either right under the upper one (in columns)
  // or exactly between its ports (staggered, like a chequerboard)
  const muzzles: BuiltShip["guns"] = [];
  const portsAt = (ts: number[], y: (t: number) => number) => {
    for (const t of ts) {
      if (d.paddles !== undefined && Math.abs(t - d.paddles) < 0.075) continue;
      const x = xAt(t);
      for (const sz of [-1, 1] as const) {
        const z = sz * halfW(t) * 1.0;
        // the port: a deep black opening in a frame of dark timber
        hull.add(new THREE.BoxGeometry(0.42 * k, 0.38 * k, 0.1), spec.dread ? "#7a1a0c" : "#070605", mat(x, y(t), z));
        for (const [fx, fy, fw, fh] of [[0, 0.21, 0.5, 0.05], [0, -0.21, 0.5, 0.05], [0.235, 0, 0.05, 0.42], [-0.235, 0, 0.05, 0.42]] as const)
          hull.add(new THREE.BoxGeometry(fw * k, fh * k, 0.12), "#2b1d13", mat(x + fx * k, y(t) + fy * k, z + sz * 0.01));
        // the lids: red on most ships; a first-rate's are dark, so her ports read as black squares on the ochre bands
        if (firstRate) hull.add(new THREE.BoxGeometry(0.44 * k, 0.14 * k, 0.05), "#221e1a", mat(x, y(t) + 0.26 * k, z + sz * 0.06 * k, sz * -0.35, 0, 0));
        else hull.add(new THREE.BoxGeometry(0.46 * k, 0.42 * k, 0.05), "#8a2a20", mat(x, y(t) + 0.33 * k, z + sz * 0.12 * k, sz * -0.9, 0, 0));
        // run out less far: the muzzle a little past the side
        hull.add(new THREE.CylinderGeometry(0.085 * k, 0.11 * k, 0.6 * k, 12), GUNMETAL, mat(x, y(t), z + sz * 0.08 * k, Math.PI / 2, 0, 0));
        // the muzzle: a bright swell, a ring at the lip and the black bore
        hull.add(new THREE.CylinderGeometry(0.105 * k, 0.1 * k, 0.08 * k, 12), GUNMETAL_LIGHT, mat(x, y(t), z + sz * 0.34 * k, Math.PI / 2, 0, 0));
        hull.add(new THREE.CylinderGeometry(0.112 * k, 0.112 * k, 0.03 * k, 12), GUNMETAL_LIGHT, mat(x, y(t), z + sz * 0.385 * k, Math.PI / 2, 0, 0));
        hull.add(new THREE.CylinderGeometry(0.06 * k, 0.06 * k, 0.02, 10), BORE, mat(x, y(t), z + sz * (0.4 * k + 0.002), Math.PI / 2, 0, 0));
        muzzles.push({ at: V(x, y(t), z + sz * 0.38 * k), side: sz });
      }
    }
  };
  /** n ports evenly over [a, b]. */
  const even = (n: number, a: number, b: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * (i + 0.5)) / n);
  /** The points halfway between neighbouring ports (a staggered tier of n − 1). */
  const between2 = (ts: number[]) => ts.slice(1).map((t, i) => (t + ts[i]!) / 2);
  const upperY = (t: number) => deckY(t) - 0.4 * F;
  const lowerY = (t: number) => deckY(t) - 0.82 * F;
  if (firstRate) {
    // four gun decks, in columns, each on its ochre band
    const cols = even(d.ports, 0.1, 0.84);
    for (const f of [0.26, 0.47, 0.68, 0.89]) portsAt(cols, (t) => deckY(t) - f * F);
  } else if (royal) {
    // three full gun decks, in columns
    const cols = even(d.ports, 0.12, 0.83);
    portsAt(cols, (t) => deckY(t) - 0.3 * F);
    portsAt(cols, (t) => deckY(t) - 0.58 * F);
    portsAt(cols, (t) => deckY(t) - 0.86 * F);
  } else if (spec.kind === "galleon") {
    // the Galleon runs out 10 a side (5 above 5, in columns)
    const cols = even(5, 0.2, 0.84);
    portsAt(cols, upperY);
    portsAt(cols, lowerY);
  } else if (spec.kind === "phantom") {
    // the Ghost Vessel: 15 a side, 8 above and 7 staggered between them
    const up = even(8, 0.16, 0.86);
    portsAt(up, upperY);
    portsAt(between2(up), lowerY);
  } else {
    const up = even(d.ports, tq + 0.02, d.fore ? d.fore[0] : 0.85);
    portsAt(up, upperY);
    if (d.lowerPorts) portsAt(d.lowerPorts === d.ports ? up : even(d.lowerPorts, up[0]!, up[up.length - 1]!), lowerY);
  }

  // deck fittings: hatches, capstan, wheel, guns, barrels, ropes, ship's boat
  const tm = (tq + (d.fore ? d.fore[0] : 0.95)) / 2;
  const hx = xAt(tm);
  const hy = deckY(tm) - 0.05;
  hull.add(new THREE.BoxGeometry(1.2 * k, 0.16, 0.9 * k), "#3d2a1a", mat(hx + 0.8 * k, hy + 0.08, 0));
  for (let i = 0; i < 4; i++) hull.add(new THREE.BoxGeometry(0.05, 0.18, 0.92 * k), "#a07246", mat(hx + 0.35 * k + i * 0.3 * k, hy + 0.1, 0));
  hull.add(new THREE.CylinderGeometry(0.22 * k, 0.28 * k, 0.6 * k, 8), "#6b4628", mat(xq + 0.9 * k, deckY(tq) + 0.25 * k, 0));
  for (let i = 0; i < 3; i++) hull.add(new THREE.BoxGeometry(1.2 * k, 0.05 * k, 0.05 * k), "#a07246", mat(xq + 0.9 * k, deckY(tq) + 0.5 * k, 0, 0, (i * Math.PI) / 3, 0));
  const wheelX = xq - 0.35 * k;
  const wheelY = deckY(tq) - 0.05 + hq;
  hull.add(new THREE.BoxGeometry(0.12 * k, 0.6 * k, 0.12 * k), "#4a2c18", mat(wheelX, wheelY + 0.3 * k, 0));
  hull.add(new THREE.TorusGeometry(0.34 * k, 0.035 * k, 4, 12), "#6b4628", mat(wheelX + 0.1 * k, wheelY + 0.75 * k, 0, 0, Math.PI / 2, 0));
  for (let i = 0; i < 4; i++) hull.add(new THREE.CylinderGeometry(0.02 * k, 0.02 * k, 0.9 * k, 4), "#6b4628", mat(wheelX + 0.1 * k, wheelY + 0.75 * k, 0, (i * Math.PI) / 4, 0, 0));
  const guns = spec.kind === "galleon" ? 2 : spec.kind === "brigantine" ? 3 : spec.kind === "dinghy" ? 1 : 2;
  for (let i = 0; i < guns; i++)
    for (const sz of [-1, 1]) {
      const t = tq + 0.06 + i * 0.12;
      hull.place(shipCannon(spec.seed + i), mat(xAt(t), deckY(t) - 0.05, sz * (halfW(t) * 0.7), 0, sz * Math.PI / 2 * -1, 0, 0.75 * k));
    }
  hull.place(barrel(spec.seed), mat(hx - 1.4 * k, hy, halfW(tm) * 0.55, 0, 0, 0, 0.8 * k));
  hull.place(barrel(spec.seed + 1), mat(hx - 1.0 * k, hy, halfW(tm) * 0.62, 0, 0, 0, 0.8 * k));
  hull.place(ropeCoil(spec.seed), mat(hx + 1.8 * k, hy, -halfW(tm) * 0.55, 0, 0, 0, k));
  if (d.boat) {
    const bk = new Kit();
    bk.add(new THREE.CylinderGeometry(0.42, 0.3, 2.2, 8, 1, false, 0, Math.PI), "#8a5a32", mat(0, 0.42, 0, 0, 0, Math.PI / 2), 0.06);
    bk.add(new THREE.BoxGeometry(2.0, 0.05, 0.7), "#b88d5a", mat(0, 0.4, 0));
    for (let i = 0; i < 3; i++) bk.add(new THREE.BoxGeometry(0.1, 0.06, 0.78), "#6b4628", mat(-0.6 + i * 0.6, 0.42, 0));
    hull.place(bk.build(), mat(hx + 0.2 * k, hy + 0.2, -halfW(tm) * 0.25, Math.PI, 0, 0, k));
  }

  // ---- more detail --------------------------------------
  // the rudder on the stern post, with iron pintle bands and a tiller head
  {
    const rx = -L / 2 - 0.42 * k;
    const rTop = deckY(0) - 0.1;
    const rBot = keelY(0.02) * 0.92;
    hull.add(new THREE.BoxGeometry(0.55 * k, rTop - rBot, 0.14 * k), "#5a3820", mat(rx, (rTop + rBot) / 2, 0));
    for (let i = 0; i < 4; i++) hull.add(new THREE.BoxGeometry(0.62 * k, 0.07 * k, 0.18 * k), IRON, mat(rx + 0.03 * k, rBot + (rTop - rBot) * (0.18 + 0.2 * i), 0));
    hull.add(new THREE.BoxGeometry(0.2 * k, 0.25 * k, 0.2 * k), "#4a2c18", mat(rx + 0.15 * k, rTop + 0.1 * k, 0));
  }
  // a binnacle before the wheel
  hull.add(new THREE.BoxGeometry(0.28 * k, 0.42 * k, 0.28 * k), "#4a2c18", mat(wheelX + 0.6 * k, wheelY + 0.21 * k, 0));
  hull.add(new THREE.SphereGeometry(0.15 * k, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), trim, mat(wheelX + 0.6 * k, wheelY + 0.42 * k, 0));
  // the ship's bell on a little belfry at the break of the forecastle (or by the foremast)
  {
    const bt = d.fore ? d.fore[0] - 0.02 : Math.min(0.9, d.masts[d.masts.length - 1]!.t + 0.08);
    const bx = xAt(bt);
    const by = deckY(bt) - 0.05;
    for (const sz of [-1, 1]) hull.add(new THREE.BoxGeometry(0.07 * k, 0.75 * k, 0.07 * k), "#4a2c18", mat(bx, by + 0.37 * k, sz * 0.22 * k));
    hull.add(new THREE.BoxGeometry(0.1 * k, 0.07 * k, 0.55 * k), "#4a2c18", mat(bx, by + 0.75 * k, 0));
    hull.add(new THREE.CylinderGeometry(0.06 * k, 0.15 * k, 0.24 * k, 8, 1, true), trim, mat(bx, by + 0.6 * k, 0));
  }
  // round shot stacked by the deck guns, crates and casks about the masts
  for (let i = 0; i < guns; i++)
    for (const sz of [-1, 1]) {
      const t = tq + 0.06 + i * 0.12;
      const px = xAt(t) + 0.42 * k;
      const pz = sz * halfW(t) * 0.42;
      const py = deckY(t) - 0.05;
      const rr = 0.075 * k;
      for (const [dx, dz, dy] of [[-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 1, 0], [0, 0, 1.4]] as const) {
        hull.add(new THREE.SphereGeometry(rr, 6, 4), IRON, mat(px + dx * rr, py + rr + dy * rr, pz + dz * rr));
      }
    }
  d.masts.forEach((m, mi) => {
    const t = m.t + 0.035;
    const s = spec.seed + 40 + mi * 3;
    hull.place(crate(s), mat(xAt(t), deckY(t) - 0.05, halfW(t) * 0.5, 0, r() * 0.6, 0, 0.75 * k));
    hull.place(barrel(s + 1), mat(xAt(t) - 0.15 * k, deckY(t) - 0.05, -halfW(t) * 0.52, 0, 0, 0, 0.7 * k));
  });
  hull.place(barrel(spec.seed + 7), mat(xq + 0.35 * k, deckY(tq) - 0.05, halfW(tq) * 0.6, 0, 0, 0, 0.75 * k));
  hull.place(barrel(spec.seed + 8), mat(xq + 0.35 * k, deckY(tq) - 0.05, -halfW(tq) * 0.6, 0, 0, 0, 0.75 * k));
  // rolled hammocks stowed along the waist rails of the bigger ships (they stop splinters and musket balls)
  if (spec.kind !== "sloop" && spec.kind !== "dinghy" && spec.kind !== "xebec" && !d.eastern && !d.oars) {
    const t0 = tq + 0.02;
    const t1 = (d.fore ? d.fore[0] : 0.88) - 0.02;
    for (let i = 0; i < N; i++) {
      const ta = i / N;
      const tb = (i + 1) / N;
      if (ta < t0 || tb > t1) continue;
      for (const j0 of [0, 18] as const) {
        const sgn = j0 === 0 ? 1 : -1;
        const a = rows[i]![j0]!.clone().add(V(0, 0.13 * k, sgn * 0.06 * k));
        const b = rows[i + 1]![j0]!.clone().add(V(0, 0.13 * k, sgn * 0.06 * k));
        hull.add(new THREE.CylinderGeometry(0.12 * k, 0.12 * k, 1, 6), "#d8ccb0", between(a, b), 0.06, i + j0);
      }
    }
  }

  // bow: bowsprit + jib-boom, figurehead, head rails, catheads with anchors
  const bowT = 0.985;
  const stem = V(xAt(bowT), deckY(bowT) + 0.15, 0);
  const sprAng = 0.3;
  const sprTip = stem.clone().add(V(Math.cos(sprAng) * d.bowsprit * k, Math.sin(sprAng) * d.bowsprit * k, 0));
  const jibTip = sprTip.clone().add(V(Math.cos(sprAng - 0.05) * 1.8 * k, Math.sin(sprAng - 0.05) * 1.8 * k, 0));
  if (d.bowsprit > 0) {
    hull.add(new THREE.CylinderGeometry(0.1 * k, 0.16 * k, 1, 6), "#5d3d24", between(stem, sprTip));
    hull.add(new THREE.CylinderGeometry(0.05 * k, 0.08 * k, 1, 5), "#5d3d24", between(sprTip.clone().add(V(-0.6 * k, -0.15 * k, 0)), jibTip));
  }
  const fig = royal ? 1.5 : 1;
  if (spec.dread) {
    // a skull for a figurehead, bone-pale, its eye sockets lit red
    const sk = V(xAt(0.995) + 0.75 * k, deckY(1) - 0.2 * F, 0);
    hull.add(new THREE.SphereGeometry(0.48 * k, 10, 8), "#d9d1ba", mat(sk.x, sk.y, 0, 0, 0, 0, 1.05, 1, 0.9));
    hull.add(new THREE.BoxGeometry(0.4 * k, 0.32 * k, 0.5 * k), "#cfc6ad", mat(sk.x + 0.12 * k, sk.y - 0.38 * k, 0));
    for (const sz of [-1, 1]) hull.add(new THREE.SphereGeometry(0.13 * k, 6, 5), "#ff3a18", mat(sk.x + 0.36 * k, sk.y + 0.06 * k, sz * 0.18 * k));
    hull.add(new THREE.BoxGeometry(0.12 * k, 0.12 * k, 0.08 * k), "#1a0a06", mat(sk.x + 0.44 * k, sk.y - 0.12 * k, 0));
  } else if (!d.eastern) {
    hull.add(new THREE.IcosahedronGeometry(0.32 * k * fig, 1), trim, mat(xAt(0.995) + 0.45 * k, deckY(1) - 0.35 * F, 0, 0, 0, -0.6, 1.5, 0.8, 0.55));
    hull.add(new THREE.SphereGeometry(0.14 * k, 6, 4), "#e3b58c", mat(xAt(0.995) + 0.85 * k, deckY(1) - 0.1 * F, 0));
  }
  // a steamship's funnels: tall, black, a red band near the top
  const stacks: THREE.Vector3[] = [];
  for (const ft of d.funnels ?? []) {
    const fx = xAt(ft);
    const fy = deckY(ft) - 0.05;
    const fh = 6.2 * k;
    hull.add(new THREE.CylinderGeometry(0.62 * k, 0.7 * k, fh, 14), "#151515", mat(fx, fy + fh / 2, 0));
    hull.add(new THREE.CylinderGeometry(0.64 * k, 0.64 * k, 0.55 * k, 14), "#7a160e", mat(fx, fy + fh * 0.84, 0));
    hull.add(new THREE.TorusGeometry(0.64 * k, 0.07 * k, 5, 14), "#262626", mat(fx, fy + fh, 0, Math.PI / 2, 0, 0));
    stacks.push(V(fx, fy + fh + 0.1, 0));
  }
  // and her paddle wheels, in great half-round boxes on both sides, a gilded sunburst on each
  if (d.paddles !== undefined) {
    const pt = d.paddles;
    const px = xAt(pt);
    const r = 2.0 * k;
    for (const sz of [-1, 1]) {
      const pz = sz * (halfW(pt) + 0.45 * k);
      hull.add(new THREE.CylinderGeometry(r, r, 0.9 * k, 18, 1, false, Math.PI / 2, Math.PI), spec.paint, mat(px, 0.35, pz, Math.PI / 2, 0, 0));
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI;
        const tip = V(px + Math.cos(a) * r * 0.92, 0.35 + Math.sin(a) * r * 0.92, pz + sz * 0.47 * k);
        hull.add(new THREE.CylinderGeometry(0.04 * k, 0.04 * k, 1, 4), trim, between(V(px, 0.4, pz + sz * 0.47 * k), tip));
      }
      hull.add(new THREE.TorusGeometry(r, 0.07 * k, 4, 18, Math.PI), trim, mat(px, 0.35, pz + sz * 0.47 * k));
    }
  }
  // a xebec's beak or a galley's ram, reaching out past the stem low over the water
  if (d.beak) {
    const root = V(xAt(0.975), deckY(0.975) - 0.55 * F, 0);
    const tip = root.clone().add(V(d.beak * k, 0.3 * k, 0));
    hull.add(new THREE.ConeGeometry(0.3 * k, 1, 6), "#4a2c18", between(root, tip));
    hull.add(new THREE.CylinderGeometry(0.035 * k, 0.035 * k, 1, 4), trim, between(root.clone().add(V(0, 0.32 * k, 0)), tip));
  }
  // a junk's eyes, to see the way
  if (d.eastern)
    for (const sz of [-1, 1]) {
      const et = 0.95;
      const ez = sz * (halfW(et) + 0.03);
      hull.add(new THREE.CylinderGeometry(0.34 * k, 0.34 * k, 0.04, 14), "#f2ead6", mat(xAt(et), deckY(et) - 0.35 * F, ez, Math.PI / 2, 0, 0));
      hull.add(new THREE.CylinderGeometry(0.17 * k, 0.17 * k, 0.05, 12), "#141010", mat(xAt(et) + 0.06 * k, deckY(et) - 0.35 * F, ez + sz * 0.02, Math.PI / 2, 0, 0));
    }
  // a galley's oars: a bank along each side, from the rowers' benches out through the oar ports into the sea
  if (d.oars) {
    const t0 = tq + 0.04;
    const t1 = (d.fore ? d.fore[0] : 0.88) - 0.05;
    for (let i = 0; i < d.oars; i++) {
      const t = t0 + ((t1 - t0) * (i + 0.5)) / d.oars;
      const ox = xAt(t);
      for (const sz of [-1, 1]) {
        const port = V(ox, deckY(t) - 0.35 * F, sz * halfW(t));
        const loom = V(ox + 0.15 * k, deckY(t) + 0.15 * k, sz * halfW(t) * 0.35);
        const blade = V(ox - 0.55 * k, -0.08, sz * (halfW(t) + 3.0 * k));
        hull.add(new THREE.BoxGeometry(0.22 * k, 0.22 * k, 0.06), "#14100c", mat(ox, port.y, port.z));
        hull.add(new THREE.CylinderGeometry(0.035 * k, 0.045 * k, 1, 4), "#9a6b3c", between(loom, blade));
        hull.add(new THREE.BoxGeometry(0.5 * k, 0.05 * k, 0.16 * k), "#8a5e34", mat(blade.x, blade.y + 0.04, blade.z - sz * 0.1 * k, 0, 0, 0));
      }
    }
  }
  for (const sz of d.eastern ? [] : [-1, 1]) {
    hull.add(new THREE.CylinderGeometry(0.04 * k, 0.04 * k, 1, 4), trim, between(V(xAt(0.9), deckY(0.9) - 0.1, sz * halfW(0.9)), V(xAt(0.995) + 0.7 * k, deckY(1) - 0.2 * F, 0)));
    const ct = 0.86;
    const cz = sz * (halfW(ct) + 0.25 * k);
    hull.add(new THREE.BoxGeometry(0.2 * k, 0.2 * k, 0.6 * k), "#4a2c18", mat(xAt(ct), deckY(ct) + 0.1, sz * halfW(ct)));
    hull.add(new THREE.BoxGeometry(0.1 * k, 1.1 * k, 0.1 * k), IRON, mat(xAt(ct), deckY(ct) - 0.55 * k, cz));
    hull.add(new THREE.BoxGeometry(0.7 * k, 0.08 * k, 0.08 * k), IRON, mat(xAt(ct), deckY(ct) - 0.05 * k, cz));
    hull.add(new THREE.TorusGeometry(0.32 * k, 0.05 * k, 4, 8, Math.PI), IRON, mat(xAt(ct), deckY(ct) - 0.95 * k, cz, Math.PI, 0, 0));
  }

  // ---- masts, yards, sails, rigging --------------------------------------------------------------
  const sails: THREE.BufferGeometry[] = [];
  const lines: number[] = [];
  const line = (a: THREE.Vector3, b: THREE.Vector3) => lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const flags: BuiltShip["flags"] = [];
  const mainIndex = d.masts.reduce((best, m, i) => (m.h[1] > d.masts[best]!.h[1] ? i : best), 0);
  const mastTops: THREE.Vector3[] = [];

  /** The tallest mast flies the Jolly Roger on a ship of lateen or junk masts. */
  const tallest = d.masts.reduce((best, m, i) => (m.h[0] + m.h[1] > d.masts[best]!.h[0] + d.masts[best]!.h[1] ? i : best), 0);
  /** A triangular sail (tack, peak, clew), bellied to leeward, panels shaded alternately. */
  const triSail = (tackP: THREE.Vector3, peakP: THREE.Vector3, clewP: THREE.Vector3) => {
    const n = 7;
    const pos: number[] = [];
    const colr: number[] = [];
    const fl: number[] = [];
    const reef: number[] = [];
    const pt = (a: number, b: number) => {
      const p = tackP.clone().multiplyScalar(1 - a - b).add(peakP.clone().multiplyScalar(a)).add(clewP.clone().multiplyScalar(b));
      const bil = Math.min(1, 27 * a * b * (1 - a - b));
      p.z += 0.55 * k * bil + 0.12 * k * b;
      return { p, bil };
    };
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n - i; j++) {
        const tri3 = [[[i, j], [i + 1, j], [i, j + 1]]];
        if (j + 1 < n - i) tri3.push([[i + 1, j], [i + 1, j + 1], [i, j + 1]]);
        const c = sailCol.clone().multiplyScalar((i % 2 ? 0.93 : 1) * (0.95 + 0.05 * (j % 2)));
        for (const tri of tri3)
          for (const [a, b] of tri) {
            const { p, bil } = pt(a! / n, b! / n);
            pos.push(p.x, p.y, p.z);
            colr.push(c.r, c.g, c.b);
            fl.push(0, bil);
            const q = reefOnto(tackP, peakP, a! / n, b! / n);
            reef.push(q.x, q.y, q.z);
          }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
    g.setAttribute("aFlutter", new THREE.Float32BufferAttribute(fl, 2));
    g.setAttribute("aReef", new THREE.Float32BufferAttribute(reef, 3));
    g.computeVertexNormals();
    sails.push(g);
  };

  d.masts.forEach((m, mi) => {
    const x = xAt(m.t);
    const base = deckY(m.t) - 0.05;
    const [h1, h2, h3] = m.h.map((h) => h * k) as [number, number, number];
    if (m.lateen && d.masts.length > 1) {
      // a lateen mast: stepped on the castle it stands in, raked,
      // a long yard slung across it low forward and high aft, a big triangular sail under it
      const raised = (m.t < tq ? hq : 0) + (d.poop && m.t < d.poop[0] ? d.poop[1] : 0);
      const b0 = base + raised;
      const rake = m.rake ?? 0.05;
      const head = V(x + Math.sin(rake) * h1, b0 + h1, 0);
      hull.add(new THREE.CylinderGeometry(0.11 * k, 0.18 * k, 1, 7), "#6a4528", between(V(x, base - 0.1, 0), head));
      hull.add(new THREE.SphereGeometry(0.09 * k, 6, 4), "#3a2414", mat(head.x, head.y + 0.05, 0));
      mastTops.push(head.clone());
      flags.push({ pos: head.clone().add(V(0, 0.08, 0)), jolly: mi === tallest });
      const yardLen = h1 * 1.3;
      const ang = 0.55;
      const sling = V(x + Math.sin(rake) * h1 * 0.84 - 0.05 * k, b0 + h1 * 0.84, 0.14 * k);
      const yd = V(-Math.cos(ang), Math.sin(ang), 0);
      const tack = sling.clone().addScaledVector(yd, -yardLen * 0.42);
      const peak = sling.clone().addScaledVector(yd, yardLen * 0.58);
      const clew = V(x - yardLen * 0.36, b0 + 0.55 * k, 0.12 * k);
      hull.add(new THREE.CylinderGeometry(0.05 * k, 0.08 * k, 1, 6), "#4a2c18", between(tack, peak));
      for (const sz of [-1, 1]) line(head, V(x - 0.2 * k, deckY(m.t - 0.03) + bul, sz * halfW(m.t - 0.03) * 0.95));
      const tackT = Math.min(0.98, m.t + (tack.x - x) / L);
      line(tack, V(Math.min(tack.x, xAt(tackT)), deckY(tackT) + bul + raised * (tackT < tq ? 1 : 0), 0));
      (spec.furled ? hull : furl).add(new THREE.CylinderGeometry(0.13 * k, 0.13 * k, 1, 6), sailCol.clone().multiplyScalar(0.85), between(tack.clone().add(V(0, -0.15, 0)), peak.clone().add(V(0, -0.15, 0))));
      if (spec.furled) return;
      triSail(tack, peak, clew);
      line(clew, V(clew.x - 0.4 * k, deckY(Math.max(0.02, m.t - 0.06)) + bul + raised, 0.4 * k));
      return;
    }
    if (m.junk) {
      // a junk's mast and its ribbed lug sail: battens across it, a sheet from every batten to a point aft
      const rake = m.rake ?? 0;
      const mx = (y: number) => x + Math.sin(rake) * (y - base);
      const head = V(mx(base + h1), base + h1, 0);
      hull.add(new THREE.CylinderGeometry(0.12 * k, 0.2 * k, 1, 7), "#5a3a22", between(V(x, base - 0.1, 0), head));
      hull.add(new THREE.SphereGeometry(0.09 * k, 6, 4), "#3a2414", mat(head.x, head.y + 0.05, 0));
      mastTops.push(head.clone());
      flags.push({ pos: head.clone().add(V(0, 0.08, 0)), jolly: mi === tallest });
      const W = h1 * 0.62;
      const yBot = base + 0.9 * k;
      const yTop = base + h1 * 0.94;
      const rowsN = 7;
      const at = (u: number, v: number) => {
        const y = yBot + v * (yTop - yBot);
        const luff = mx(y) + 0.2 * W;
        const leech = mx(y) - 0.78 * W - 0.14 * W * Math.sin(Math.PI * v);
        return V(luff + (leech - luff) * u, y + u * 0.07 * h1 * v, 0.28 * k * Math.sin(Math.PI * u));
      };
      (spec.furled ? hull : furl).add(new THREE.BoxGeometry(W * 0.95, 0.55 * k, 0.32 * k), sailCol.clone().multiplyScalar(0.85), mat(mx(yBot) - 0.3 * W, yBot + 0.3 * k, 0));
      if (spec.furled) return;
      const grid: THREE.Vector3[][] = [];
      for (let i = 0; i <= rowsN; i++) {
        const row: THREE.Vector3[] = [];
        for (let j = 0; j <= 5; j++) row.push(at(j / 5, i / rowsN));
        grid.push(row);
      }
      sails.push(sailFromGrid(grid, (u, _v) => [Math.sin(Math.PI * u) * 0.4, 0], clothColor(sailCol, 5), tear, "bottom"));
      const sheetFoot = V(mx(base) - 0.95 * W, deckY(Math.max(0.02, m.t - 0.1)) + bul, 0);
      for (let i = 0; i <= rowsN; i++) {
        const a = at(0, i / rowsN).add(V(0, 0, 0.04 * k));
        const b = at(1, i / rowsN).add(V(0, 0, 0.04 * k));
        hull.add(new THREE.CylinderGeometry(0.03 * k, 0.03 * k, 1, 4), i === 0 || i === rowsN ? "#4a2c18" : "#3a2414", between(a, b));
        if (i > 0 && i < rowsN) line(b, sheetFoot);
      }
      return;
    }
    if (m.lateen) {
      // the mast, raked a little forward; the yard slung across it, low at the bow and high over the stern
      const rake = 0.08;
      const head = V(x + Math.sin(rake) * h1, base + h1, 0);
      hull.add(new THREE.CylinderGeometry(0.1 * k, 0.16 * k, 1, 7), "#6a4528", between(V(x, base - 0.1, 0), head));
      hull.add(new THREE.SphereGeometry(0.08 * k, 6, 4), "#3a2414", mat(head.x, head.y + 0.05, 0));
      mastTops.push(head.clone());
      flags.push({ pos: head.clone().add(V(0, 0.08, 0)), jolly: true });
      const sling = V(head.x - 0.1 * k, base + h1 * 0.82, 0.12 * k);
      const yd = V(-Math.cos(0.5), Math.sin(0.5), 0);
      const tack = sling.clone().addScaledVector(yd, -3.0 * k).add(V(0, 0, 0.05));
      const peak = sling.clone().addScaledVector(yd, 4.1 * k);
      hull.add(new THREE.CylinderGeometry(0.05 * k, 0.07 * k, 1, 6), "#4a2c18", between(tack, peak));
      for (const sz of [-1, 1]) {
        line(head, V(x - 0.25 * k, deckY(m.t - 0.04) + bul, sz * halfW(m.t - 0.04) * 0.95));
        line(head, V(x + 0.3 * k, deckY(m.t + 0.04) + bul, sz * halfW(m.t + 0.04) * 0.95));
      }
      line(tack, V(xAt(0.97), deckY(0.97) + 0.1, 0));
      if (!spec.furled) furl.add(new THREE.CylinderGeometry(0.12 * k, 0.12 * k, 1, 6), sailCol.clone().multiplyScalar(0.85), between(tack.clone().add(V(0, -0.12, 0)), peak.clone().add(V(0, -0.12, 0))));
      if (!spec.furled) {
        // the sail: a big triangle under the yard, cut in red and cream stripes, bellied out to leeward
        const clew = V(xAt(Math.max(0.08, m.t - 0.44)), deckY(m.t - 0.44) + 0.55 * k, 0.1 * k);
        const stripe = col("#c8322b");
        const n = 7;
        const pos: number[] = [];
        const colr: number[] = [];
        const fl: number[] = [];
        const reef: number[] = [];
        const pt = (a: number, b: number) => {
          const p = tack.clone().multiplyScalar(1 - a - b).add(peak.clone().multiplyScalar(a)).add(clew.clone().multiplyScalar(b));
          const bil = Math.min(1, 27 * a * b * (1 - a - b));
          p.z += 0.6 * k * bil + 0.15 * k * b;
          return { p, bil };
        };
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n - i; j++) {
            const tris = [[[i, j], [i + 1, j], [i, j + 1]]];
            if (j + 1 < n - i) tris.push([[i + 1, j], [i + 1, j + 1], [i, j + 1]]);
            const c = (i % 2 ? stripe : sailCol).clone().multiplyScalar(0.92 + 0.08 * ((j % 2) as number));
            for (const tri of tris)
              for (const [a, b] of tri) {
                const { p, bil } = pt(a! / n, b! / n);
                pos.push(p.x, p.y, p.z);
                colr.push(c.r, c.g, c.b);
                fl.push(0, bil);
                const q = reefOnto(tack, peak, a! / n, b! / n);
                reef.push(q.x, q.y, q.z);
              }
          }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
        g.setAttribute("aFlutter", new THREE.Float32BufferAttribute(fl, 2));
        g.setAttribute("aReef", new THREE.Float32BufferAttribute(reef, 3));
        g.computeVertexNormals();
        sails.push(g);
        line(clew, V(xAt(Math.max(0.04, m.t - 0.46)), deckY(m.t - 0.46) + bul, 0.6 * k));
      } else hull.add(new THREE.CylinderGeometry(0.14 * k, 0.14 * k, 1, 6), sailCol.clone().multiplyScalar(0.85), between(tack.clone().add(V(0, -0.15, 0)), peak.clone().add(V(0, -0.15, 0))));
      return;
    }
    const fore = mi === d.masts.length - 1 && d.masts.length > 1;
    const scale = fore ? 0.93 : 1;
    hull.add(new THREE.CylinderGeometry(0.17 * k, 0.24 * k, h1 + 0.5 * k, 8), "#6a4528", mat(x, base + (h1 + 0.5 * k) / 2, 0));
    const topEnd = h3 ? h2 + 0.4 * k : h2 + 0.5 * k;
    hull.add(new THREE.CylinderGeometry(0.1 * k, 0.15 * k, topEnd - h1 + 0.5 * k, 7), "#6a4528", mat(x, base + (h1 + topEnd) / 2 - 0.25 * k, 0));
    if (h3) hull.add(new THREE.CylinderGeometry(0.06 * k, 0.09 * k, h3 - h2 + 0.8 * k, 6), "#6a4528", mat(x, base + (h2 + h3) / 2 + 0.2 * k, 0));
    const head = base + (h3 ? h3 + 0.6 * k : topEnd);
    hull.add(new THREE.SphereGeometry(0.1 * k, 6, 4), "#3a2414", mat(x, head, 0));
    mastTops.push(V(x, base + h2, 0));
    flags.push({ pos: V(x, head + 0.05, 0), jolly: mi === mainIndex });
    // fighting top + crosstrees
    hull.add(new THREE.CylinderGeometry(0.85 * k, 0.75 * k, 0.12 * k, 10), "#6b4628", mat(x, base + h1, 0));
    hull.add(new THREE.TorusGeometry(0.82 * k, 0.04 * k, 4, 14), "#4a2c18", mat(x, base + h1 + 0.3 * k, 0, Math.PI / 2, 0, 0));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      hull.add(new THREE.CylinderGeometry(0.025 * k, 0.025 * k, 0.3 * k, 4), "#4a2c18", mat(x + Math.cos(a) * 0.82 * k, base + h1 + 0.15 * k, Math.sin(a) * 0.82 * k));
    }
    hull.add(new THREE.BoxGeometry(0.12 * k, 0.08 * k, 1.4 * k), "#4a2c18", mat(x, base + h2, 0));

    // square sails (or furled bundles)
    const tiers: [number, number, number][] = [];
    const yardW = [B * 1.8, B * 1.48, B * 1.05];
    if (m.square >= 2 || (m.square >= 1 && !m.gaff && !h3)) tiers.push([base + 1.4 * k, base + h1 - 0.35 * k, yardW[0]! * scale]);
    if (m.square >= 1) tiers.push([base + h1 + 0.25 * k, base + h2 - 0.3 * k, yardW[1]! * scale * (m.gaff ? 0.85 : 1)]);
    if (m.square >= 3 && h3) tiers.push([base + h2 + 0.2 * k, base + h3 - 0.35 * k, yardW[2]! * scale]);
    // yards are braced round when under way so the sails catch a quartering wind (and show their faces)
    const brace = spec.furled ? 0 : 0.45;
    const cb = Math.cos(brace);
    const sb = Math.sin(brace);
    const braced = (p: THREE.Vector3) => V(x + (p.x - x) * cb - p.z * sb, p.y, (p.x - x) * sb + p.z * cb);
    tiers.forEach(([y0, y1, w], ti) => {
      const hgt = y1 - y0;
      const arm = (sz: number, extra: number, dx: number, dy: number) => braced(V(x + dx, y1 + dy, sz * (w / 2 + extra)));
      hull.add(new THREE.CylinderGeometry(0.06 * k, 0.06 * k, 1, 5), "#4a2c18", between(arm(-1, 0.25 * k, 0.16 * k, 0.05), arm(1, 0.25 * k, 0.16 * k, 0.05)));
      for (const sz of [-1, 1]) hull.add(new THREE.BoxGeometry(0.12 * k, 0.12 * k, 0.12 * k), IRON, mat(arm(sz, 0.25 * k, 0.16 * k, 0.05).x, y1 + 0.05, arm(sz, 0.25 * k, 0.16 * k, 0.05).z));
      (spec.furled ? hull : furl).add(new THREE.CylinderGeometry(0.18 * k, 0.18 * k, 1, 7), sailCol.clone().multiplyScalar(0.85), between(arm(-1, -0.05 * w, 0.25 * k, -0.15 * k), arm(1, -0.05 * w, 0.25 * k, -0.15 * k)), 0.08, spec.seed + ti);
      if (spec.furled) return;
      const cols = 8;
      const grid: THREE.Vector3[][] = [];
      const bulge = (0.55 + 0.12 * ti) * k;
      for (let i = 0; i <= 5; i++) {
        const v = i / 5;
        const row: THREE.Vector3[] = [];
        for (let j = 0; j <= cols; j++) {
          const u = j / cols;
          const taper = 1 + (0.5 - v) * 0.16;
          const roach = 0.1 * hgt * Math.sin(Math.PI * u) * Math.pow(1 - v, 4);
          row.push(braced(V(x + 0.25 * k + bulge * Math.sin(Math.PI * u) * (0.3 + 0.7 * Math.sin(Math.PI * (0.12 + 0.88 * v))), y0 + v * hgt + roach, (u - 0.5) * w * taper)));
        }
        grid.push(row);
      }
      sails.push(sailFromGrid(grid, (u, v) => [Math.sin(Math.PI * u) * (1 - v) * 0.9 + 0.1, 0], clothColor(sailCol, cols), tear));
      // running rigging: braces from the yardarms aft to the rail, sheets from the sail's lower corners down to the deck
      const aftT = Math.max(0.03, m.t - 0.13 - ti * 0.03);
      const fwdT = Math.min(0.95, m.t + 0.06);
      for (const sz of [-1, 1]) {
        line(arm(sz, 0.25 * k, 0.16 * k, 0.05), V(xAt(aftT), deckY(aftT) + bul, sz * halfW(aftT) * 0.95));
        const clew = grid[0]![sz < 0 ? 0 : cols]!;
        line(clew, V(xAt(fwdT), deckY(fwdT) + bul, sz * halfW(fwdT) * 0.92));
      }
    });

    // gaff (spanker / mainsail) behind the mast
    if (m.gaff) {
      const y0 = base + 1.2 * k;
      const y1 = base + h1 - 0.25 * k;
      // a schooner's foresail ends just short of the mainmast; its mainsail runs back over the stern
      const aftMast = d.masts[mi - 1];
      const boom =
        spec.kind === "schooner" || spec.kind === "tern"
          ? aftMast
            ? (m.t - aftMast.t) * L - 0.35 * k
            : m.t * L + 0.4 * k
          : spec.kind === "sloop"
            ? m.t * L + 1.2
            : Math.min(m.t * L + 0.8, 4.6 * k);
      const gaffLen = boom * 0.72;
      const peakA = 0.55;
      const tack = V(x - 0.25 * k, y0, 0);
      const throat = V(x - 0.25 * k, y1, 0);
      const peak = V(x - 0.25 * k - Math.cos(peakA) * gaffLen, y1 + Math.sin(peakA) * gaffLen, 0);
      const clew = V(x - 0.25 * k - boom, y0 + 0.2 * k, 0);
      hull.add(new THREE.CylinderGeometry(0.06 * k, 0.07 * k, 1, 5), "#4a2c18", between(tack, clew));
      hull.add(new THREE.CylinderGeometry(0.05 * k, 0.06 * k, 1, 5), "#4a2c18", between(throat, peak));
      (spec.furled ? hull : furl).add(new THREE.CylinderGeometry(0.16 * k, 0.16 * k, 1, 6), sailCol.clone().multiplyScalar(0.85), between(tack.clone().add(V(0, 0.15 * k, 0)), clew.clone().add(V(0, 0.15 * k, 0))));
      if (!spec.furled) {
        const grid: THREE.Vector3[][] = [];
        for (let i = 0; i <= 5; i++) {
          const v = i / 5;
          const row: THREE.Vector3[] = [];
          for (let j = 0; j <= 6; j++) {
            const u = j / 6;
            const bottom = tack.clone().lerp(clew, u);
            const top = throat.clone().lerp(peak, u);
            const p = bottom.lerp(top, v);
            p.z += 0.5 * k * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, v * 1.1));
            row.push(p);
          }
          grid.push(row);
        }
        sails.push(sailFromGrid(grid, (u, v) => [0, Math.sin(Math.PI * u) * Math.sin(Math.PI * v)], clothColor(sailCol, 6), tear, "bottom"));
      }
    }

    // shrouds with ratlines, topmast shrouds, backstays
    const chainT = m.t;
    for (const sz of [-1, 1]) {
      const feet: THREE.Vector3[] = [];
      const heads: THREE.Vector3[] = [];
      for (let j = 0; j < 4; j++) {
        const t = chainT + (j - 1.5) * 0.025;
        const foot = V(xAt(t), deckY(t) + bul, sz * (halfW(t) + 0.12 * k));
        const headP = V(x + (j - 1.5) * 0.18 * k, base + h1, sz * 0.7 * k);
        feet.push(foot);
        heads.push(headP);
        line(foot, headP);
      }
      for (let s = 1; s < 9; s++) {
        const f = s / 9;
        line(feet[0]!.clone().lerp(heads[0]!, f), feet[3]!.clone().lerp(heads[3]!, f));
      }
      // the channel: a ledge outside the hull that spreads the shrouds, a deadeye for each, chainplates down to the wale
      const cy = deckY(chainT) + bul * 0.35;
      const cz = sz * (halfW(chainT) + 0.13 * k);
      hull.add(new THREE.BoxGeometry(feet[3]!.x - feet[0]!.x + 0.45 * k, 0.07 * k, 0.3 * k), "#4a2c18", mat(x, cy, cz));
      for (const foot of feet) {
        hull.add(new THREE.CylinderGeometry(0.08 * k, 0.08 * k, 0.06 * k, 8), "#2a1a10", mat(foot.x, cy + 0.12 * k, cz + sz * 0.08 * k, Math.PI / 2, 0, 0));
        line(V(foot.x, cy + 0.2 * k, cz + sz * 0.08 * k), foot);
        const lowT = (foot.x + L / 2) / L;
        hull.add(new THREE.CylinderGeometry(0.022 * k, 0.022 * k, 1, 4), IRON, between(V(foot.x, cy, cz + sz * 0.05 * k), V(foot.x - 0.06 * k, deckY(lowT) - 0.5 * F, sz * (halfW(lowT) + 0.03))));
      }
      for (let j = 0; j < 3; j++) line(V(x + (j - 1) * 0.2 * k, base + h1, sz * 0.78 * k), V(x, base + h2, sz * 0.12 * k));
      const back = 0.09;
      line(V(x, base + h2, 0), V(xAt(Math.max(0.02, m.t - back)), deckY(m.t - back) + bul, sz * halfW(m.t - back)));
    }
  });
  // the flagship flies an ensign from a staff over its stern (not the first-rate: it would foul the spanker)
  if (royal && !firstRate) {
    const staffTop = V(sx - 0.3 * k, topStern + 2.6 * k, 0);
    hull.add(new THREE.CylinderGeometry(0.05 * k, 0.07 * k, 2.4 * k, 6), "#4a2c18", between(V(sx + 0.2, topStern, 0), staffTop));
    hull.add(new THREE.SphereGeometry(0.1 * k, 6, 4), trim, mat(staffTop.x, staffTop.y + 0.05, 0));
    flags.push({ pos: staffTop.clone().add(V(0, -0.1, 0)), jolly: false, stern: true });
  }
  // an old galleon's spritsail: a square sail on a yard under the bowsprit
  if (d.spritsail && d.bowsprit > 0) {
    const mid = stem.clone().lerp(sprTip, 0.62);
    const w = B * 0.95;
    const yardY = mid.y - 0.1 * k;
    hull.add(new THREE.CylinderGeometry(0.05 * k, 0.05 * k, 1, 5), "#4a2c18", between(V(mid.x, yardY, -w / 2 - 0.2 * k), V(mid.x, yardY, w / 2 + 0.2 * k)));
    if (!spec.furled) {
      const grid: THREE.Vector3[][] = [];
      for (let i = 0; i <= 4; i++) {
        const v = i / 4;
        const row: THREE.Vector3[] = [];
        for (let j = 0; j <= 6; j++) {
          const u = j / 6;
          row.push(V(mid.x + 0.35 * k * Math.sin(Math.PI * u) * Math.sin(Math.PI * v), yardY - 1.7 * k + v * 1.6 * k, (u - 0.5) * w));
        }
        grid.push(row);
      }
      sails.push(sailFromGrid(grid, (u, _v) => [Math.sin(Math.PI * u) * 0.6, 0], clothColor(sailCol, 6), tear));
    }
  }
  // stays: each mast head to the next mast forward, the foremost to the bowsprit / jib-boom (none on a junk)
  if (!d.eastern) for (let i = 0; i + 1 < mastTops.length; i++) line(mastTops[i]!, V(mastTops[i + 1]!.x, deckY(d.masts[i + 1]!.t) + d.masts[i + 1]!.h[0] * k * 0.8, 0));
  const foremost = mastTops[mastTops.length - 1]!;
  const foreM0 = d.masts[d.masts.length - 1]!;
  const lateenRig = foreM0.lateen === true || foreM0.junk === true || d.bowsprit <= 0;
  if (d.bowsprit > 0) line(foremost, sprTip);
  if (!lateenRig) line(foremost.clone().add(V(0, 1.2 * k, 0)), jibTip);

  // jibs between the jib-boom / bowsprit and the foremast (a lateen boat, a junk and a galley have none)
  if (!spec.furled && !lateenRig) {
    const foreM = d.masts[d.masts.length - 1]!;
    const fx = xAt(foreM.t);
    const fBase = deckY(foreM.t);
    const jib = (tackP: THREE.Vector3, headP: THREE.Vector3, clewP: THREE.Vector3, shadeK: number) => {
      const n = 5;
      const pos: number[] = [];
      const colr: number[] = [];
      const fl: number[] = [];
      const reef: number[] = [];
      const pt = (a: number, b: number) => {
        const p = tackP.clone().multiplyScalar(1 - a - b).add(headP.clone().multiplyScalar(a)).add(clewP.clone().multiplyScalar(b));
        const bil = Math.min(1, 27 * a * b * (1 - a - b));
        p.z += 0.4 * k * bil;
        return { p, bil };
      };
      const c = sailCol.clone().lerp(col("#ffffff"), spec.dread ? 0 : 0.18).multiplyScalar(shadeK);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n - i; j++) {
          const quad = [
            [i, j],
            [i + 1, j],
            [i, j + 1],
          ];
          const tri2 = j + 1 < n - i ? [[i + 1, j], [i + 1, j + 1], [i, j + 1]] : null;
          for (const tri of tri2 ? [quad, tri2] : [quad]) {
            const shadeTri = ((i + j) % 2 ? 0.95 : 1) as number;
            for (const [a, b] of tri) {
              const { p, bil } = pt(a! / n, b! / n);
              pos.push(p.x, p.y, p.z);
              colr.push(c.r * shadeTri, c.g * shadeTri, c.b * shadeTri);
              fl.push(0, bil);
              const q = reefOnto(tackP, headP, a! / n, b! / n);
              reef.push(q.x, q.y, q.z);
            }
          }
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(colr, 3));
      g.setAttribute("aFlutter", new THREE.Float32BufferAttribute(fl, 2));
      g.setAttribute("aReef", new THREE.Float32BufferAttribute(reef, 3));
      g.computeVertexNormals();
      sails.push(g);
    };
    jib(jibTip, V(fx + 0.2 * k, fBase + foreM.h[1] * k * 0.95, 0), V(fx + 2.2 * k, fBase + 1.1 * k, 0), 1);
    jib(sprTip, V(fx + 0.2 * k, fBase + foreM.h[0] * k * 0.95, 0), V(fx + 1.4 * k, fBase + 0.9 * k, 0), 0.96);
    if (firstRate) {
      // a flying jib off the end of the jib-boom, up to the fore topgallant
      const flyTip = jibTip.clone().add(V(1.6 * k, 0.35 * k, 0));
      hull.add(new THREE.CylinderGeometry(0.035 * k, 0.05 * k, 1, 5), "#5d3d24", between(jibTip.clone().add(V(-0.5 * k, -0.1 * k, 0)), flyTip));
      line(V(fx, fBase + foreM.h[2] * k, 0), flyTip);
      jib(flyTip, V(fx + 0.2 * k, fBase + foreM.h[2] * k * 0.9, 0), V(fx + 3.6 * k, fBase + foreM.h[1] * k * 0.62, 0), 1.02);
      // staysails on the stays between the masts: from the after mast's topmast head down to the foot of the next mast
      for (let i = 0; i + 1 < d.masts.length; i++) {
        const aft = d.masts[i]!;
        const fwd = d.masts[i + 1]!;
        const ax = xAt(aft.t);
        const bx = xAt(fwd.t);
        const head = V(ax + 0.25 * k, deckY(aft.t) + aft.h[1] * k * 0.9, 0);
        const tack = V(bx - 0.3 * k, deckY(fwd.t) + fwd.h[0] * k * 0.42, 0);
        const clew = V(ax + (bx - ax) * 0.3, deckY(aft.t) + aft.h[0] * k * 0.62, 0);
        jib(tack, head, clew, 0.97);
        // and a topmast staysail above it
        const head2 = V(ax + 0.2 * k, deckY(aft.t) + aft.h[2] * k * 0.92, 0);
        const tack2 = V(bx - 0.35 * k, deckY(fwd.t) + fwd.h[0] * k * 1.02, 0);
        const clew2 = V(ax + (bx - ax) * 0.32, deckY(aft.t) + aft.h[1] * k * 0.98, 0);
        jib(tack2, head2, clew2, 0.94);
      }
    }
  }

  // ---- assemble -------------------------------------------------------------------------------
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const hullGeo = hull.build();
  geos.push(hullGeo);
  const hullMesh = new THREE.Mesh(hullGeo, mats.hull);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  group.add(hullMesh);
  /** The sails as one two-sided mesh, to keep the crew's stations clear of them (see `clearOfSails`). */
  let sailTest: THREE.Mesh | null = null;
  let canvas: BuiltShip["canvas"] = null;
  if (sails.length) {
    const sailGeo = mergeGeometries(sails, false);
    sails.forEach((g) => g.dispose());
    if (sailGeo) {
      geos.push(sailGeo);
      const sailMesh = new THREE.Mesh(sailGeo, mats.sail);
      sailMesh.castShadow = true;
      sailMesh.receiveShadow = true;
      group.add(sailMesh);
      if (furl.size) {
        const furlGeo = furl.build();
        geos.push(furlGeo);
        const furledMesh = new THREE.Mesh(furlGeo, mats.hull);
        furledMesh.castShadow = true;
        furledMesh.visible = false;
        group.add(furledMesh);
        canvas = { set: sailMesh, furled: furledMesh };
      }
      sailTest = new THREE.Mesh(sailGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      sailTest.updateMatrixWorld(true);
    }
  }
  const rigGeo = new THREE.BufferGeometry();
  rigGeo.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  geos.push(rigGeo);
  group.add(new THREE.LineSegments(rigGeo, mats.rigging));

  const crew: THREE.Vector3[] = [
    V(xAt(tq) + 1.2 * k, deckY(tq + 0.05) - 0.05, halfW(tq + 0.05) * 0.45),
    V(xAt(tm) - 0.5 * k, deckY(tm) - 0.05, -halfW(tm) * 0.4),
    V(wheelX - 0.5 * k, wheelY, 0.1),
  ];
  if (d.fore) crew.push(V(xAt(d.fore[0] + 0.06), deckY(d.fore[0] + 0.06) - 0.05 + d.fore[1], 0));
  const crewFacing: (number | null)[] = crew.map(() => null);
  const crewRole: CrewRole[] = crew.map((_, i) => (i === 2 ? "officer" : "deck"));
  // more hands for a full crew, in the order a small crew would fill them: lookouts aloft, gun
  // crews by the deck guns, officers aft, men along the waist, the forecastle. (Facing: 0 = to starboard, π/2 = forward.)
  const hand = (p: THREE.Vector3, facing: number | null, role: CrewRole) => {
    crew.push(p);
    crewFacing.push(facing);
    crewRole.push(role);
  };
  [...d.masts].filter((m) => !m.lateen && !m.junk).sort((a, b) => b.h[0] - a.h[0]).slice(0, 2).forEach((m) => hand(V(xAt(m.t) - 0.3 * k, deckY(m.t) - 0.05 + m.h[0] * k + 0.06 * k, 0.35 * k), Math.PI / 2, "lookout"));
  for (let i = 0; i < guns; i++)
    for (const sz of [-1, 1]) {
      const t = tq + 0.06 + i * 0.12;
      hand(V(xAt(t) - 0.4 * k, deckY(t) - 0.05, sz * halfW(t) * 0.42), sz > 0 ? 0 : Math.PI, "gunner");
    }
  for (const sz of [-1, 1]) {
    const t = tq * 0.55;
    hand(V(xAt(t), deckY(t) - 0.05 + hq, sz * halfW(t) * 0.45), Math.PI / 2, "officer");
  }
  for (const [dx, sz] of [[-2.0, 1], [-2.0, -1], [2.3, 1], [2.3, -1], [1.0, 1], [-0.6, -1]] as const) {
    const x = hx + dx * k;
    const t = (x + L / 2) / L;
    if (t <= tq + 0.03 || t >= (d.fore ? d.fore[0] : 0.93) - 0.02) continue;
    hand(V(x, deckY(t) - 0.05, sz * halfW(t) * 0.6), sz > 0 ? -0.6 : Math.PI + 0.6, "deck");
  }
  if (d.fore)
    for (const sz of [-1, 1]) {
      const t = (d.fore[0] + 0.95) / 2;
      hand(V(xAt(t), deckY(t) - 0.05 + d.fore[1], sz * halfW(t) * 0.4), Math.PI / 2, "deck");
    }
  // keep the crew out of the canvas (on some ships men stood inside the sails, e.g. at a sloop's wheel
  // under its low gaff mainsail, or under the jibs on the forecastle): each station is tried as a standing man; one that
  // cuts a sail is moved a little to the side or fore and aft, and dropped if no spot near it is clear
  if (sailTest) {
    const ray = new THREE.Raycaster();
    const up = V(0, 1, 0);
    const across = [V(1, 0, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 0, -1)];
    const hits = (o: THREE.Vector3, dir: THREE.Vector3, far: number) => {
      ray.set(o, dir);
      ray.far = far;
      return ray.intersectObject(sailTest!, false).length > 0;
    };
    const clearOfSails = (p: THREE.Vector3) => {
      for (const [dx, dz] of [[0, 0], [CREW_RADIUS, 0], [-CREW_RADIUS, 0], [0, CREW_RADIUS], [0, -CREW_RADIUS]] as const) {
        if (hits(V(p.x + dx, p.y + 0.05, p.z + dz), up, CREW_HEIGHT)) return false;
      }
      for (const h of [0.35, 0.75, CREW_HEIGHT - 0.1]) for (const d of across) if (hits(V(p.x, p.y + h, p.z), d, CREW_RADIUS)) return false;
      return true;
    };
    const onDeck = (p: THREE.Vector3) => Math.abs(p.z) < halfW(Math.min(1, Math.max(0, (p.x + L / 2) / L))) * 0.82;
    const kept: number[] = [];
    crew.forEach((p, i) => {
      // (lookouts stand in the tops, clear of the deck's sails; the test still checks the topsails round them)
      if (clearOfSails(p)) return void kept.push(i);
      const away = p.z >= 0 ? 1 : -1;
      for (const [dx, dz] of [[0, -away * 0.4], [0, away * 0.4], [-0.45, 0], [0.45, 0], [0, -away * 0.75], [0, away * 0.75], [-0.9, 0], [0.9, 0]] as const) {
        const q = V(p.x + dx * k, p.y, p.z + dz * k);
        if (crewRole[i] !== "lookout" && !onDeck(q)) continue;
        if (clearOfSails(q)) {
          p.copy(q);
          kept.push(i);
          return;
        }
      }
    });
    if (kept.length < crew.length) {
      const pickAll = <T,>(a: T[]) => kept.map((i) => a[i]!);
      const [c2, f2, r2] = [pickAll(crew), pickAll(crewFacing), pickAll(crewRole)];
      crew.splice(0, crew.length, ...c2);
      crewFacing.splice(0, crewFacing.length, ...f2);
      crewRole.splice(0, crewRole.length, ...r2);
    }
    (sailTest.material as THREE.Material).dispose();
  }
  muzzles.sort((a, b) => a.side - b.side || b.at.x - a.at.x);
  return { group, length: L, flags, crew, crewFacing, crewRole, guns: muzzles, stacks, canvas, dispose: () => geos.forEach((g) => g.dispose()) };
}
