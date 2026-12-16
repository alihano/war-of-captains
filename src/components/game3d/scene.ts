/**
 * The 3D island (Three.js): terrain, see-through tropical water, detailed procedural buildings, palms and rocks,
 * ships with wakes and crews, a Yuka crowd, three.quarks effects, pmndrs post-processing, quality tiers and
 * day / sunset / night lighting.
 *
 * `mountIsland3D(container, { mode })`:
 *  - "demo" (the /art-test page) shows sample ships;
 *  - "game" (/play) shows the player's ships from `setView`, sails them out and home on voyages, floats a chest over
 *    ships with loot, scaffolds buildings under construction and reports clicks via `onSelect`.
 * The homepage and the trailer use "game" mode too, with a cinematic camera (`setCamera`, `onFrame`).
 */
import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import type { ParticleSystem } from "three.quarks";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { IslandView, ShipArt, TimeOfDay } from "@/game/island-view";
import { CELL, cellAt, centreOf, dims, footprintCells, FOOTPRINTS, GRID, laneCells, modelOrigin, takenCells, toWorld, type Placement } from "@/game/placement";
import { buildPlot, captainsHouse, chest, fishery, FISHERY, foundation, house, keep, LUMBER, lumberCamp, MARKET, marketplace, pier, ruinedPier, shipyard, tavern, tower, TRAINING, trainingGrounds, well, type Built, type HouseSpec } from "./buildings3d";
import { CLASSIC, classicLayout, islandMap, placeAt } from "./island-map";
import { Crowd } from "./crowd";
import { barrel, between, broadleaf, bush, crate, flowers, grassTuft, Kit, mat, palm, rockGeometry, rockPaint } from "./models";
import { fbm2, rng } from "./noise";
import { animatePirate, createPirate, type Pirate, type PirateGear, type PirateMode } from "./pirates";
import { createPost } from "./post";
import { dolphinGeometry, DolphinPod, fishingNet, GullFlock, gullParts, Whale, whaleGeometry } from "./sealife";
import { capQuality, detectQuality, FrameGovernor, type QualityTier } from "./quality";
import { buildShip, type BuiltShip, type ShipKind, type ShipSpec } from "./ships3d";
import { ALL_SITES, buildTerrain, coastSdf, height, lay, pathDistance, PATHS, PIER_X, ROCKS, SEA_STACKS, SITES, TERRAIN } from "./terrain";
/** World centre of a grid cell. */
const cellCentre = (c: number, r: number) => ({ x: GRID.x0 + (c + 0.5) * CELL, z: GRID.z0 + (r + 0.5) * CELL });
import { Vfx } from "./vfx";
import { createWater, SEA_HAZE } from "./water";

const SUN_DIR = new THREE.Vector3(-0.55, 0.78, -0.32).normalize();
const PIRATE_SCALE = 0.82;
/** Crew aboard ships, relative to people ashore. */
const SHIP_CREW_SCALE = 0.7;
/** Real time a ship takes to sail out of (or back into) the bay at the start / end of a voyage. */
const SAIL_MS = 14000;
const STONE_TONES = ["#c2b195", "#a9997f", "#b8a88c"];
const smoothstep01 = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const WAKE = {
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uTime; varying vec2 vUv;
    void main() {
      float along = 1.0 - vUv.x;
      float across = abs(vUv.y - 0.5) * 2.0;
      float spread = along * 0.85 + 0.1;
      float ripple = 0.75 + 0.25 * sin(along * 40.0 - uTime * 6.0);
      float edge = smoothstep(0.13, 0.0, abs(across - spread)) * ripple;
      float centre = smoothstep(0.3 * spread + 0.05, 0.0, across) * (1.0 - along * 1.4);
      float a = clamp(edge * 0.75 + centre * 0.8, 0.0, 1.0) * (1.0 - along);
      gl_FragColor = vec4(0.96, 0.99, 1.0, a * 0.8);
      #include <colorspace_fragment>
    }`,
};

/** A closed sea lane round the island, clear of the coast, the islet and the sea stacks. */
const SEA_LANE = new THREE.CatmullRomCurve3(
  ([[-62, 38], [-16, 42], [34, 41], [58, 26], [94, 14], [100, -24], [56, -44], [0, -52], [-52, -48], [-80, -14], [-82, 22]] as const).map(([x, z]) => new THREE.Vector3(lay(x), 0, lay(z))),
  true,
  "centripetal",
);

/** The passenger ship's route: across the bay mouth (in view of the harbour), then a wide loop round the island. */
const PASSENGER_LANE = new THREE.CatmullRomCurve3(
  ([[-100, 52], [-20, 50], [60, 49], [112, 30], [118, -40], [40, -72], [-60, -72], [-116, -20]] as const).map(([x, z]) => new THREE.Vector3(lay(x), 0, lay(z))),
  true,
  "centripetal",
);

/** Pier faces of port 1 (the harbour pier spans x 3.6…6.4, z 21.5…35.5); ships lie alongside, bows to the sea. */
const PIER = { west: PIER_X - 1.4, east: PIER_X + 1.4, z: lay(30) };
/** Selection targets of buildings (same ids as the panels use). */
/** b: game building · p: locked plot · s: player ship · i: story-only building or ship at sea · m: the Marketplace · d: decoration. */
type Target = `b:${string}` | `p:${string}` | `s:${string}` | `i:${string}` | `m:${string}` | `d:${string}`;

/** Ship class → model, scale and colours. */
export const SHIP_LOOK: Record<ShipArt, { kind: ShipKind; scale: number; paint: string; sail: string; trim?: string; ghostly?: boolean; strakes?: ShipSpec["strakes"]; dread?: boolean; ensign?: ShipSpec["ensign"] }> = {
  //
  dinghy: { kind: "sloop", scale: 0.8, paint: "#5a3b24", sail: "#efe4cc" },
  // Every ship its own look, after the ships of the 1700s: a build of its own, painted sides and its
  // own sails; sized between its neighbours.
  // a Barbary xebec: green and red with a yellow rail, three white lateen sails, a beaked bow
  xebec: { kind: "xebec", scale: 0.64, paint: "#1f4a2c", sail: "#f4eee0", trim: "#d9b04a", strakes: { top: "#d9a640", upper: "#a8302a", wale: "#14251a", lower: "#1f4a2c" } },
  // a West Indies trading schooner: sea-green rail, bare planking, cream sails
  sloop: { kind: "schooner", scale: 0.84, paint: "#1f4a5a", sail: "#efe4cc" },
  // a war galley: long and low, dark with a gilded rail, banks of oars, buff square sails
  galley: { kind: "galley", scale: 0.7, paint: "#2a1d14", sail: "#ddc9a0", trim: "#d1a24a", strakes: { top: "#8a2a1e", upper: "#2a1d14", wale: "#120d09", lower: "#2a1d14" } },
  // a pirate brigantine: red rail and red sails over bare planking
  brigantine: { kind: "brigantine", scale: 0.86, paint: "#6e1f1a", sail: "#d8452c" },
  // a South Seas war junk: dark varnished wood with a red rail, rust-red ribbed sails, eyes on the bow
  junk: { kind: "junk", scale: 0.82, paint: "#9a2a1c", sail: "#c8703f", trim: "#e0b04a", strakes: { top: "#2b1a10", upper: "#3d2414", wale: "#120c08", lower: "#3d2414" } },
  // a Spanish treasure galleon: towering castles, a red rail over dark oiled wood, red sails
  galleon: { kind: "galleon", scale: 0.84, paint: "#22201f", sail: "#c9382a", strakes: { top: "#7d2119", upper: "#4a2e1a", wale: "#1a1410", lower: "#3e2716" } },
  ghost: { kind: "phantom", scale: 0.88, paint: "#1c2a2c", sail: "#8fe0d8", trim: "#5fbfb0", ghostly: true },
  // a corsair schooner: a long, low, dark oxblood hull with a bone-white streak, weathered canvas
  corsair: { kind: "tern", scale: 0.8, paint: "#2a1714", sail: "#bdb6a2", trim: "#a8823e", strakes: { top: "#2a1714", upper: "#4a2a20", wale: "#d8cfb4", lower: "#2a1714" } },
  // a Spanish war galleon: four masts (two lateen mizzens), a spritsail, towering castles; red and gold, white sails
  // bright Spanish red and gold, so she stands apart from the dark, low Ghost Vessel
  wargalleon: { kind: "wargalleon", scale: 0.9, paint: "#a82a1c", sail: "#f6efdc", trim: "#f0c850", strakes: { top: "#e8b54a", upper: "#b8301e", wale: "#e8b54a", lower: "#5a1a12" } },
  // royal colours, unlike any other ship: navy hull with gold bands, purple sails, bright gold
  manowar: { kind: "manowar", scale: 0.92, paint: "#1e2f6b", sail: "#8a55c4", trim: "#f2c14e", strakes: { top: "#1e2f6b", upper: "#d4ab45", wale: "#141b3a", lower: "#d4ab45" } },
  // the Black Leviathan: a first-rate ship of the line —
  // the biggest afloat, four gun decks, a near-black hull banded in ochre along every tier, a coppered bottom, cream
  // canvas on three towering masts, staysails, three jibs and a spritsail; the bands oak-brown, not yellow; a little
  // smaller; no flag at the main truck
  leviathan: { kind: "firstrate", scale: 0.92, ensign: "none", paint: "#17181c", sail: "#efe6cf", trim: "#a37548", strakes: { top: "#17181c", upper: "#17181c", wale: "#0f1013", lower: "#17181c" } },
};
const BEAM: Record<ShipKind, number> = { firstrate: 5.3, steamer: 5.0, manowar: 4.7, wargalleon: 4.4, phantom: 3.9, tern: 3.7, galleon: 4.0, junk: 4.0, brigantine: 3.3, schooner: 2.9, xebec: 2.9, galley: 2.7, sloop: 2.7, dinghy: 2.3 };

/**
 * Spain's colours of the 18th-century navy: red, yellow twice as broad,
 * red, with a crowned shield on the yellow towards the hoist. Drawn once on a canvas.
 */
function spainFlag() {
  const c = document.createElement("canvas");
  c.width = 240;
  c.height = 150;
  const g = c.getContext("2d")!;
  g.fillStyle = "#b8191e";
  g.fillRect(0, 0, 240, 150);
  g.fillStyle = "#f2c21b";
  g.fillRect(0, 37.5, 240, 75);
  // the shield: quartered (castle red, lion white), an oval of gold round it, the crown above
  const x = 72;
  const y = 77;
  g.fillStyle = "#c9a227";
  g.beginPath();
  g.ellipse(x, y, 20, 25, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#b8191e";
  g.fillRect(x - 15, y - 19, 15, 19);
  g.fillRect(x, y, 15, 19);
  g.fillStyle = "#f4efe4";
  g.fillRect(x, y - 19, 15, 19);
  g.fillRect(x - 15, y, 15, 19);
  g.fillStyle = "#f2c21b";
  g.fillRect(x - 11, y - 14, 7, 9);
  g.fillRect(x + 4, y + 5, 7, 9);
  g.fillStyle = "#7a1a6b";
  g.beginPath();
  g.arc(x + 7.5, y - 9.5, 4, 0, Math.PI * 2);
  g.arc(x - 7.5, y + 9.5, 4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#c9a227";
  g.beginPath();
  g.moveTo(x - 16, y - 28);
  g.lineTo(x - 16, y - 38);
  g.lineTo(x - 9, y - 32);
  g.lineTo(x, y - 41);
  g.lineTo(x + 9, y - 32);
  g.lineTo(x + 16, y - 38);
  g.lineTo(x + 16, y - 28);
  g.closePath();
  g.fill();
  g.fillStyle = "#b8191e";
  g.fillRect(x - 16, y - 29, 32, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Black flag with skull and crossbones, drawn once on a canvas. */
function jollyRoger() {
  const c = document.createElement("canvas");
  c.width = 160;
  c.height = 100;
  const g = c.getContext("2d")!;
  g.fillStyle = "#151515";
  g.fillRect(0, 0, 160, 100);
  g.fillStyle = "#f1ede2";
  g.strokeStyle = "#f1ede2";
  g.lineCap = "round";
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(48, 76);
  g.lineTo(112, 30);
  g.moveTo(48, 30);
  g.lineTo(112, 76);
  g.stroke();
  for (const [x, y] of [[46, 78], [114, 28], [46, 28], [114, 78]] as const) {
    g.beginPath();
    g.arc(x - 4, y, 6, 0, Math.PI * 2);
    g.arc(x + 4, y, 6, 0, Math.PI * 2);
    g.fill();
  }
  g.beginPath();
  g.arc(80, 42, 19, 0, Math.PI * 2);
  g.fill();
  g.fillRect(69, 50, 22, 15);
  g.fillStyle = "#151515";
  g.beginPath();
  g.arc(73, 42, 5.5, 0, Math.PI * 2);
  g.arc(87, 42, 5.5, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(80, 47);
  g.lineTo(77, 53);
  g.lineTo(83, 53);
  g.fill();
  for (let i = 0; i < 4; i++) g.fillRect(72 + i * 5, 58, 1.6, 7);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface LightPreset {
  sun: string;
  sunI: number;
  sunDir: THREE.Vector3;
  sky: string;
  ground: string;
  hemiI: number;
  bg: string;
  shallow: string;
  mid: string;
  deep: string;
  /** Far water fades into this (`SEA_HAZE`). */
  haze: string;
  glow: number;
}
const LIGHTS: Record<TimeOfDay, LightPreset> = {
  day: { sun: "#fff0d6", sunI: 2.9, sunDir: SUN_DIR, sky: "#d4f0ff", ground: "#8a9a5b", hemiI: 1.25, bg: "#0b5f96", shallow: "#33d6cc", mid: "#0fa6bf", deep: "#0a5890", haze: SEA_HAZE.day, glow: 0 },
  sunset: { sun: "#ffad70", sunI: 2.2, sunDir: new THREE.Vector3(-0.85, 0.35, -0.2).normalize(), sky: "#ffc59a", ground: "#6d5a48", hemiI: 0.95, bg: "#1b4c78", shallow: "#3fbfb3", mid: "#16809a", deep: "#123f6e", haze: SEA_HAZE.sunset, glow: 0.7 },
  night: { sun: "#9db6ff", sunI: 0.6, sunDir: new THREE.Vector3(0.4, 0.8, -0.3).normalize(), sky: "#2b4170", ground: "#151c2a", hemiI: 0.5, bg: "#05162c", shallow: "#1c6f78", mid: "#0c4c6b", deep: "#04223f", haze: SEA_HAZE.night, glow: 2.2 },
};

interface Sailing {
  ship: BuiltShip;
  lane: THREE.CatmullRomCurve3;
  /** Fraction of the sea lane per second (negative = the other way round). */
  speed: number;
  start: number;
}

/** One of the player's ships: docked (sails furled) and under-way (sails set) models swapped by state. */
interface PlayerShip {
  key: string;
  root: THREE.Group;
  furled: THREE.Group;
  sailing: THREE.Group;
  spray: { play(): void; pause(): void } | null;
  chest: THREE.Object3D;
  sparkle: { play(): void; pause(): void } | null;
  berth: THREE.Vector3;
  /** Heading of the port it lies at (ships lie bows to the sea). */
  yaw: number;
  route: THREE.CatmullRomCurve3;
  /** Where the helmsman stands at the wheel, in the frame of the ship under sail. */
  wheel: THREE.Vector3 | null;
  dispose(): void;
}

export interface Island3DOptions {
  mode: "demo" | "game";
  onSelect?: (target: string | null) => void;
  onReady?: () => void;
  reducedMotion?: boolean;
  /** Placement mode: the grid cell under the pointer (`tap`: clicked or tapped, else the mouse moved over it). */
  onCell?: (c: number, r: number, tap: boolean) => void;
  /** Called every frame (ambient seconds, frame seconds) before the camera is placed: the homepage moves its camera here. */
  onFrame?: (t: number, dt: number) => void;
  /** A lower pixel-ratio cap than the quality tier's (the homepage's full-screen backdrop). */
  maxPixelRatio?: number;
  /** The highest quality tier to use (the homepage's backdrop: "medium"). */
  maxTier?: QualityTier;
  /**
   * false: a backdrop that takes no input — no map controls (they would swallow the page's wheel and touch scrolling)
   * and no picking. Default true.
   */
  interactive?: boolean;
}

export interface Island3DApi {
  setView(view: IslandView): void;
  /** An HTML element (the construction countdown) the scene keeps over the scaffold in use. */
  setTag(el: HTMLElement | null): void;
  /**
   * Cinematic shots (the trailer renderer): the camera stands at `position` looking at `target` (optionally with a field
   * of view in degrees), free of the map controls' limits, until `null` hands it back to the controls.
   */
  setCamera(shot: { position: [number, number, number]; target: [number, number, number]; fov?: number } | null): void;
  /**
   * Cinematic sky (the trailer renderer): a zenith-to-horizon gradient round the camera instead of the flat colour;
   * `sea` fills below the horizon (seen past the edge of the water far out).
   */
  setSky(sky: { zenith: string; horizon: string; glow?: string; sea?: string } | null): void;
  /**
   * Cinematic props (the trailer renderer): ships built like the scene's own (a class's look, or any spec; flags, crew
   * and wake) and the scene's particle effects, to stage what the island doesn't hold — a sea battle. The caller places
   * the ships every frame.
   */
  stage(): Island3DStage;
  /** The sea's look: the stylised tropical sea, or the realistic open ocean. */
  setSeaStyle(style: "classic" | "ocean"): void;
  /**
   * How far the camera sees (its far plane, 1200 by default) and, optionally, a haze that land and ships fade into with
   * distance — the open sea (an island on the horizon lost a piece as the camera turned, cut by the
   * far plane).
   */
  setViewDistance(far: number, haze?: { color: string; near: number; far: number } | null): void;
  zoomStep(dir: 1 | -1): void;
  /** Stops (true) or restarts the render loop; the last frame stays on screen. */
  setPaused(paused: boolean): void;
  /**
   * Draw only one frame in `n` (the world still runs every frame): for when a full-screen panel covers the view, such
   * as the Sea Battle's chart. 1 draws every frame.
   */
  setDrawEvery(n: number): void;
  dispose(): void;
}

export interface Island3DStage {
  root: THREE.Group;
  vfx: Vfx;
  /** The island's own boats as they lie now (moored, sailing the lanes, fishing): hulls from above, for the battle's ships to keep clear of. */
  traffic(): { x: number; z: number; heading: number; half: number; beam: number }[];
  ship(look: ShipArt | ShipSpec, o?: { crew?: number; jolly?: boolean; blue?: boolean; wake?: boolean; armed?: boolean }): BuiltShip;
}

export function mountIsland3D(container: HTMLElement, opts: Island3DOptions = { mode: "demo" }): Island3DApi {
  const game = opts.mode === "game";
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  // quality tier: phones get lighter shadows/effects; ?q=low|medium|high overrides, ?fixed keeps the pixel ratio
  const q = opts.maxTier ? capQuality(detectQuality(), opts.maxTier) : detectQuality();
  const params = new URLSearchParams(window.location.search);
  let pixelRatio = Math.min(window.devicePixelRatio, q.maxPixelRatio, opts.maxPixelRatio ?? Infinity);
  renderer.setPixelRatio(pixelRatio);
  renderer.shadowMap.enabled = true;
  // a ship broken in two is drawn as two copies, each cut at the break (the Sea Battle's sinking)
  renderer.localClippingEnabled = true;
  renderer.shadowMap.type = q.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  container.appendChild(renderer.domElement);
  // the graphics driver reset under us (or the browser took the context back): say so, the page can offer a reload
  const onContextLost = (e: Event) => {
    e.preventDefault();
    window.dispatchEvent(new CustomEvent("war-of-captains:webgl-lost"));
  };
  renderer.domElement.addEventListener("webglcontextlost", onContextLost);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(LIGHTS.day.bg);

  const camera = new THREE.PerspectiveCamera(30, 1, 1, 1200);
  // ?cam=near|village|training|wide picks a framing (art review screenshots)
  const views: Record<string, [THREE.Vector3, THREE.Vector3]> = {
    near: [new THREE.Vector3(lay(4), 0, lay(20)), new THREE.Vector3(-14, 30, 34)],
    village: [new THREE.Vector3(lay(-14), 0, lay(-2)), new THREE.Vector3(8, 36, 40)],
    training: [new THREE.Vector3(lay(28), 0, lay(9)), new THREE.Vector3(9, 19, 21)],
    fishery: [new THREE.Vector3(lay(49.6), 0, lay(14)), new THREE.Vector3(-6, 20, 22)],
    lumber: [new THREE.Vector3(lay(-39), 0, lay(-1)), new THREE.Vector3(12, 19, 22)],
    market: [new THREE.Vector3(lay(16), 0, lay(6)), new THREE.Vector3(2, 24, 26)],
    build: [new THREE.Vector3(lay(9), 0, lay(-19)), new THREE.Vector3(14, 30, 30)],
    fleet: [new THREE.Vector3(lay(4), 0, lay(72)), new THREE.Vector3(0, 46, 150)],
    yard: [new THREE.Vector3(lay(-20), 0, lay(23)), new THREE.Vector3(8, 24, 28)],
    forest: [new THREE.Vector3(lay(-38), 0, lay(-4)), new THREE.Vector3(26, 40, 44)],
    whale: [new THREE.Vector3(lay(-80), 0, lay(86)), new THREE.Vector3(6, 40, 40)],
    fishing: [new THREE.Vector3(lay(10), 0, lay(72)), new THREE.Vector3(7, 14, 16)],
    sea: [new THREE.Vector3(lay(0), 0, lay(44)), new THREE.Vector3(0, 44, 42)],
    lighthouse: [new THREE.Vector3(lay(72), 5, lay(-8)), new THREE.Vector3(-18, 13, 30)],
    wide: [new THREE.Vector3(lay(6), 0, lay(11)), new THREE.Vector3(0, lay(98), lay(90))],
    // starting /play camera: the whole island, from the Lumber Camp in the west to the fishing quarter in the east
    play: [new THREE.Vector3(lay(4), 0, lay(7)), new THREE.Vector3(0, lay(96), lay(89))],
  };
  const [target, offset] = views[params.get("cam") ?? (game ? "play" : "wide")] ?? views.wide!;
  camera.position.copy(target).add(offset);

  // light: sky/ground fill + warm sun from the north-west so shadows fall towards the viewer's lower right
  const hemi = new THREE.HemisphereLight(LIGHTS.day.sky, LIGHTS.day.ground, LIGHTS.day.hemiI);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(LIGHTS.day.sun, LIGHTS.day.sunI);
  const sunTarget = new THREE.Vector3(6, 0, 6);
  sun.position.copy(SUN_DIR).multiplyScalar(140).add(sunTarget);
  sun.target.position.copy(sunTarget);
  sun.castShadow = true;
  sun.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
  Object.assign(sun.shadow.camera, { left: -lay(88), right: lay(88), top: lay(71), bottom: -lay(71), near: 10, far: lay(267) });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  // materials; lamp-coloured faces (lit windows, lanterns) glow at dusk and night via `glow`
  const time = { value: 0 };
  const glow = { value: 0 };
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  solid.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = glow;
    sh.fragmentShader = `uniform float uGlow;\n${sh.fragmentShader}`.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      #ifdef USE_COLOR
        float lamp = step(0.88, vColor.r) * step(0.5, vColor.g) * step(vColor.g, 0.75) * step(vColor.b, 0.26);
        totalEmissiveRadiance += vColor.rgb * lamp * uGlow;
      #endif`,
    );
  };
  const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  foliage.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = `uniform float uTime;\n${sh.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float sway = max(0.0, position.y - 3.2);
      float ph = float(gl_InstanceID) * 1.7;
      transformed.x += sin(uTime * 1.3 + ph) * 0.03 * sway;
      transformed.z += cos(uTime * 0.9 + ph) * 0.022 * sway;`,
    );
  };
  const sailMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
  sailMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = `uniform float uTime;\nattribute vec2 aFlutter;\n${sh.vertexShader}`.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      float ph = uTime * 2.2 + position.y * 0.8 + position.z * 0.5 + position.x * 0.3 + modelMatrix[3].x;
      transformed.x += sin(ph) * 0.07 * aFlutter.x;
      transformed.z += sin(ph * 1.3 + 1.7) * 0.09 * aFlutter.y;`,
    );
  };
  const waveFlag = (m: THREE.MeshStandardMaterial) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = `uniform float uTime;\n${sh.vertexShader}`.replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float fph = uTime * 6.0 - position.x * 4.0 + modelMatrix[3].x * 0.7 + modelMatrix[3].z * 0.3;
        transformed.z += sin(fph) * 0.13 * position.x;
        transformed.y += sin(fph * 0.7) * 0.03 * position.x;`,
      );
    };
    return m;
  };
  const roger = jollyRoger();
  const jollyMat = waveFlag(new THREE.MeshStandardMaterial({ map: roger, side: THREE.DoubleSide, roughness: 0.9 }));
  const pennantMat = waveFlag(new THREE.MeshStandardMaterial({ color: "#c8322b", side: THREE.DoubleSide, roughness: 0.9 }));
  const pennantBlueMat = waveFlag(new THREE.MeshStandardMaterial({ color: "#2f6fb0", side: THREE.DoubleSide, roughness: 0.9 }));
  const spain = spainFlag();
  const spainMat = waveFlag(new THREE.MeshStandardMaterial({ map: spain, side: THREE.DoubleSide, roughness: 0.9 }));
  const rigging = new THREE.LineBasicMaterial({ color: "#2a1d14" });
  const netMat = new THREE.LineBasicMaterial({ color: "#2a3a2c", transparent: true, opacity: 0.75 });
  const disposables: { dispose(): void }[] = [solid, foliage, sailMat, jollyMat, pennantMat, pennantBlueMat, rigging, netMat, roger, spain, spainMat];

  const flagGeo = new THREE.PlaneGeometry(1.5, 0.95, 12, 3).translate(0.75, -0.475, 0);
  const pennantGeo = new THREE.PlaneGeometry(2.2, 0.42, 14, 1).translate(1.1, -0.21, 0);
  {
    const pos = pennantGeo.getAttribute("position");
    for (let i = 0; i < pos.count; i++) pos.setY(i, -0.21 + (pos.getY(i) + 0.21) * (1 - (pos.getX(i) / 2.2) * 0.85));
  }
  disposables.push(flagGeo, pennantGeo);
  const makeFlag = (jolly: boolean, scale = 1, blue = false) => {
    const m = new THREE.Mesh(jolly ? flagGeo : pennantGeo, jolly ? jollyMat : blue ? pennantBlueMat : pennantMat);
    m.scale.setScalar(scale);
    m.castShadow = true;
    return m;
  };

  /** Everything that can be clicked carries `userData.target`. */
  const pickables: THREE.Object3D[] = [];
  const addMesh = (g: THREE.BufferGeometry, m: THREE.Matrix4 | null, tag?: Target, parent: THREE.Object3D = scene) => {
    const mesh = new THREE.Mesh(g, solid);
    if (m) mesh.applyMatrix4(m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (tag) {
      mesh.userData.target = tag;
      pickables.push(mesh);
    }
    parent.add(mesh);
    disposables.push(g);
    return mesh;
  };
  /**
   * One place on the island with everything that belongs to it — the building, its flags, its people and its effects.
   * In game mode a new island starts with only the old lighthouse and a ruined harbour: a site shows
   * once its building stands (see `setView`); the town's homes, tavern, well and Marketplace grow with the island level.
   */
  type Site = { group: THREE.Group; effects: { play(): void; pause(): void }[]; shown: boolean };
  const sites = new Map<string, Site>();
  const siteOf = (key: string) => {
    let st = sites.get(key);
    if (!st) {
      st = { group: new THREE.Group(), effects: [], shown: !game };
      st.group.visible = !game;
      scene.add(st.group);
      sites.set(key, st);
    }
    return st;
  };
  const showSite = (key: string, on: boolean) => {
    const st = sites.get(key);
    if (!st || st.shown === on) return;
    st.shown = on;
    st.group.visible = on;
    for (const e of st.effects) {
      if (on) e.play();
      else e.pause();
    }
  };
  /** Hidden ancestors hide (and unpick) a mesh too. */
  const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
  // particle effects (three.quarks); chimney smoke is capped on lighter tiers
  const vfx = new Vfx(scene, q.particles);
  disposables.push(vfx);
  let smokeBudget = q.tier === "high" ? 99 : q.tier === "medium" ? 6 : 2;
  /**
   * Adds a building, hangs flags on its poles (Jolly Roger on the first pole when `jolly`) and starts its effects —
   * into a site, when given, so they show and stop with it.
   */
  const addBuilt = (b: Built, m: THREE.Matrix4, jolly = false, tag?: Target, site?: Site) => {
    const parent = site?.group ?? scene;
    const mesh = addMesh(b.geometry, m, tag, parent);
    b.flags.forEach((f, i) => {
      const flag = makeFlag(jolly && i === 0);
      flag.position.copy(f.clone().applyMatrix4(m));
      parent.add(flag);
    });
    const systems = [
      ...b.smokes.flatMap((p) => (smokeBudget-- > 0 ? [vfx.chimneySmoke(p.clone().applyMatrix4(m))] : [])),
      ...b.sparkles.map((p) => vfx.sparkles(p.clone().applyMatrix4(m))),
      ...b.fires.flatMap((p) => vfx.fire(p.clone().applyMatrix4(m))),
    ];
    if (site)
      for (const ps of systems) {
        const fx = vfx.toggle(ps);
        if (!site.shown) fx.pause();
        site.effects.push(fx);
      }
    return mesh;
  };

  // terrain + water
  const terrain = buildTerrain();
  scene.add(terrain.mesh);
  disposables.push(terrain.mesh.geometry, terrain.mesh.material as THREE.Material, terrain.heightTexture);
  const water = createWater(terrain.heightTexture, SUN_DIR);
  scene.add(water.mesh);
  disposables.push(water.mesh.geometry, water.material);

  const at = (x: number, z: number, ry = 0, s = 1) => mat(x, height(x, z), z, 0, ry, 0, s);

  // buildings: the old lighthouse on the islet and the harbour pier (port 1) are fixed; everything else stands where the
  // captain put it
  addBuilt(tower(17, 1.9, 6, { lantern: true }), at(SITES.islet.x, SITES.islet.z, -0.9), false, "i:fort");
  // town houses: timber-framed homes, a merchant's mansion with a turret, shops, houses with balconies and outside stairs
  const A: HouseSpec = { w: 3.8, d: 3.2, floors: 2, stoneLower: true, plaster: "#efe0c2", roof: "#c4532d", shutter: "#2f5d7a", jetty: true, chimney: true, balcony: true };
  const B: HouseSpec = { w: 4.4, d: 3.4, floors: 2, stoneLower: false, plaster: "#e6cfa6", roof: "#8b5a36", shutter: "#3c6e47", jetty: true, dormer: true, porch: true };
  const C: HouseSpec = { w: 3.4, d: 3.0, floors: 1, stoneLower: false, plaster: "#f2e6cc", roof: "#b5482a", shutter: "#7a2e22", chimney: true, porch: true };
  const D: HouseSpec = { w: 4.0, d: 3.2, floors: 2, stoneLower: true, plaster: "#f0e4cc", roof: "#5f7184", shutter: "#c8a03a", chimney: true, dormer: true, stair: true };
  const E: HouseSpec = { w: 4.6, d: 3.6, floors: 3, stoneLower: true, plaster: "#f3e8d0", roof: "#a8452a", shutter: "#2f5d7a", jetty: true, chimney: true, balcony: true };
  const F: HouseSpec = { w: 3.8, d: 3.0, floors: 2, stoneLower: false, plaster: "#dfc49a", roof: "#c4532d", shutter: "#5a1f1a", jetty: true, awning: ["#2f5d7a", "#f3e7cf"], sign: true };
  const G: HouseSpec = { w: 4.2, d: 3.4, floors: 3, stoneLower: false, plaster: "#efe0c2", roof: "#7a5232", shutter: "#3c6e47", jetty: true, dormer: true, chimney: true };
  const townSpecs = [E, B, A, G, F, D, C];
  // invisible boxes make thin or small things easy to click
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  disposables.push(hitMat);

  // harbour: main pier into the bay, cargo on the beach
  const pierDeck = Math.max(0.6, height(PIER_X, lay(21.5)) + 0.2);
  addBuilt(pier(21, 16, 2.8, pierDeck), mat(PIER_X, 0, lay(21.5)), false, "b:harbor", siteOf("harbor"));
  // a new island's harbour lies in ruins until the captain restores it (game mode)
  if (game) addBuilt(ruinedPier(29, 16, 2.8, pierDeck), mat(PIER_X, 0, lay(21.5)), false, "b:harbor", siteOf("ruins"));
  const r = rng(5);
  const cargo = new Kit();
  for (let i = 0; i < 6; i++) cargo.place(i % 2 ? barrel(i) : crate(i), mat(lay(2.6) + r() * 1.4, height(lay(3), lay(20)), lay(19) + r() * 2.5, 0, r() * 3));
  addMesh(cargo.build(), null);

  /** Things that darken the ground around their base (baked into the land's vertex colours below). */
  const occluders: { x: number; z: number; r: number; k: number }[] = [];
  // rocks: coastal clusters and big boulders on the north hill (deterministic, see `ROCKS`), sea stacks
  const rocks = new Kit();
  /** Shore rocks one by one, so the builders can clear the ones a building goes up on (see `clearGround`). */
  const rockGeos = ROCKS.map((k) => {
    occluders.push({ x: k.x, z: k.z, r: k.s * 1.45, k: 0.4 });
    return new Kit().add(rockGeometry(k.seed, k.big ? 2 : 1), rockPaint, mat(k.x, k.y, k.z, k.rx, k.ry, k.rz, k.s, k.sy, k.s), 0.07, k.x * 1000 + k.z).build();
  });
  disposables.push(...rockGeos);
  let shoreRocks: THREE.Mesh | null = null;
  const placeRocks = (keep: (i: number) => boolean) => {
    if (shoreRocks) {
      scene.remove(shoreRocks);
      shoreRocks.geometry.dispose();
      shoreRocks = null;
    }
    const kept = rockGeos.filter((_, i) => keep(i));
    if (!kept.length) return;
    shoreRocks = new THREE.Mesh(mergeGeometries(kept), solid);
    shoreRocks.castShadow = true;
    shoreRocks.receiveShadow = true;
    scene.add(shoreRocks);
  };
  placeRocks(() => true);
  disposables.push({ dispose: () => shoreRocks?.geometry.dispose() });
  for (const [lx, lz, s] of SEA_STACKS) {
    const x = lay(lx);
    const z = lay(lz);
    rocks.add(rockGeometry(Math.floor(x * 31 + z), 2), rockPaint, mat(x, height(x, z) * 0.15 - 0.6, z, 0, x, 0, s, s * 1.15, s), 0.07, x);
    rocks.add(rockGeometry(Math.floor(x * 37 + z), 1), rockPaint, mat(x + s * 0.9, -0.5, z + s * 0.6, 0, z, 0, s * 0.45), 0.07, z);
  }
  addMesh(rocks.build(), null);

  // palms (instanced, swaying) and bushes
  const palms = Array.from({ length: 6 }, (_, i) => palm(300 + i));
  const palmSpots: THREE.Matrix4[][] = palms.map(() => []);
  const trees = Array.from({ length: 5 }, (_, i) => broadleaf(500 + i));
  const treeSpots: THREE.Matrix4[][] = trees.map(() => []);
  const bushModels = Array.from({ length: 5 }, (_, i) => bush(400 + i));
  const bushSpots: THREE.Matrix4[][] = bushModels.map(() => []);
  const pr = rng(91);
  const nearSite = (x: number, z: number, pad: number) => ALL_SITES.some((s) => Math.hypot(x - s.x, z - s.z) < s.r + pad);
  /** How thick the western forest is: it grows in from x ≈ -26 (layout) to the west coast; a meadow is kept in front of the Lumber Camp so the camp stays in view. */
  const forest = (x: number, z: number) => smoothstep01((lay(-26) - x) / lay(9)) * smoothstep01((Math.hypot(x - SITES.lumber_camp.x - 3, z - SITES.lumber_camp.z - 10) - 8) / 4);
  const addTree = (x: number, z: number, h: number) => treeSpots[Math.floor(pr() * trees.length)]!.push(mat(x, h - 0.15, z, 0, pr() * 6.28, 0, 0.85 + pr() * 0.4));
  for (let x = lay(-100); x < lay(118); x += 2.1)
    for (let z = lay(-80); z < lay(88); z += 2.1) {
      const px = x + (pr() - 0.5) * 1.8;
      const pz = z + (pr() - 0.5) * 1.8;
      const h = height(px, pz);
      if (h < 0.5 || h > 7) continue;
      const slope = Math.hypot(height(px + 0.5, pz) - h, height(px, pz + 0.5) - h) / 0.5;
      if (slope > 0.6 || nearSite(px, pz, 2.5) || pathDistance(px, pz) < 1.8 || (px > lay(1) && px < lay(9) && pz > lay(16))) continue;
      const d = coastSdf(px, pz);
      const grove = fbm2(px * 0.05, pz * 0.05, 92);
      const west = forest(px, pz);
      // only in the thick of the forest, west > 0.6, so the meadow keeps its building room
      if (west > 0.6 && d < -2.2 && pr() < 0.48 * west * smoothstep01(grove * 2.2 - 0.3)) {
        addTree(px, pz, h);
        continue;
      }
      const pPalm = (d > -9 && d < -1.2 ? 0.2 : 0.035) * smoothstep01(grove * 1.6 - 0.3);
      if (pr() < pPalm) palmSpots[Math.floor(pr() * palms.length)]!.push(mat(px, h - 0.1, pz, 0, pr() * 6.28, 0, 0.62 + pr() * 0.26));
      else if (h > 1 && pr() < 0.05) bushSpots[Math.floor(pr() * bushModels.length)]!.push(mat(px, h - 0.1, pz, 0, pr() * 6.28, 0, 0.7 + pr() * 0.6));
    }
  // a second, offset grid of trees thickens the deep forest
  for (let x = lay(-60) + 1.05; x < lay(-24); x += 2.1)
    for (let z = lay(-26) + 1.05; z < lay(16); z += 2.1) {
      const px = x + (pr() - 0.5) * 1.6;
      const pz = z + (pr() - 0.5) * 1.6;
      const w = forest(px, pz);
      if (w < 0.6) continue;
      const h = height(px, pz);
      if (h < 0.5 || h > 7 || coastSdf(px, pz) > -2.6 || nearSite(px, pz, 2.5) || pathDistance(px, pz) < 2) continue;
      const slope = Math.hypot(height(px + 0.5, pz) - h, height(px, pz + 0.5) - h) / 0.5;
      if (slope < 0.6 && pr() < 0.32 * w * smoothstep01(fbm2(px * 0.05, pz * 0.05, 92) * 2.2 - 0.3)) addTree(px, pz, h);
    }
  /**
   * Instanced plants, kept so the builders can clear the ones a building goes up on (see `clearGround`). `pad`: how far
   * from a building a plant is cleared: broadleaf trees 7 m,
   * so a building in or by the forest stands in a clearing, palms 3 m, bushes 0.9 m.
   */
  const plants: { inst: THREE.InstancedMesh; spots: THREE.Matrix4[]; pad: number }[] = [];
  const plant = (g: THREE.BufferGeometry, material: THREE.Material, spots: THREE.Matrix4[], pad: number) => {
    disposables.push(g);
    if (!spots.length) return;
    const inst = new THREE.InstancedMesh(g, material, spots.length);
    spots.forEach((m, j) => inst.setMatrixAt(j, m));
    inst.castShadow = true;
    inst.receiveShadow = true;
    scene.add(inst);
    plants.push({ inst, spots, pad });
  };
  palms.forEach((p, i) => plant(p.geometry, foliage, palmSpots[i]!, 3));
  trees.forEach((p, i) => plant(p.geometry, foliage, treeSpots[i]!, 7));
  bushModels.forEach((g, i) => plant(g, solid, bushSpots[i]!, 0.9));

  // contact shadows: buildings, towers, rocks and palm trunks darken the land around their base (never the seabed,
  // so the sea keeps its colour) — the grounding SSAO gave, at no runtime cost
  const at3 = new THREE.Vector3();
  for (const spots of palmSpots) for (const m of spots) occluders.push({ x: at3.setFromMatrixPosition(m).x, z: at3.z, r: 1.5, k: 0.22 });
  for (const spots of treeSpots) for (const m of spots) occluders.push({ x: at3.setFromMatrixPosition(m).x, z: at3.z, r: 2.4, k: 0.3 });
  {
    const pos = terrain.mesh.geometry.getAttribute("position");
    const colr = terrain.mesh.geometry.getAttribute("color");
    const { cx, cz, sizeX, sizeZ, segX, segZ } = TERRAIN;
    const minX = cx - sizeX / 2;
    const minZ = cz - sizeZ / 2;
    const ao = new Float32Array(pos.count);
    for (const o of occluders) {
      const i0 = Math.max(0, Math.floor(((o.x - o.r - minX) / sizeX) * segX));
      const i1 = Math.min(segX, Math.ceil(((o.x + o.r - minX) / sizeX) * segX));
      const j0 = Math.max(0, Math.floor(((o.z - o.r - minZ) / sizeZ) * segZ));
      const j1 = Math.min(segZ, Math.ceil(((o.z + o.r - minZ) / sizeZ) * segZ));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const v = j * (segX + 1) + i;
          const d = Math.hypot(pos.getX(v) - o.x, pos.getZ(v) - o.z);
          if (d < o.r) ao[v]! += o.k * (1 - smoothstep01((d / o.r - 0.5) * 2));
        }
    }
    for (let v = 0; v < pos.count; v++) {
      if (ao[v]! <= 0 || pos.getY(v) <= 0.02) continue;
      const f = 1 - Math.min(0.5, ao[v]!) * smoothstep01(pos.getY(v) * 4);
      colr.setXYZ(v, colr.getX(v) * f, colr.getY(v) * f, colr.getZ(v) * f);
    }
    colr.needsUpdate = true;
  }

  // grass tufts in patches and a sprinkle of flowers (instanced; skipped on the low tier)
  const tuftGeo = grassTuft(7);
  const flowerGeo = flowers(8);
  disposables.push(tuftGeo, flowerGeo);
  const tufts: THREE.Matrix4[] = [];
  const blooms: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const bloomColors = ["#f6f1e4", "#f6d04d", "#f28cb4", "#f5a25a"].map((c) => new THREE.Color(c));
  const gr = rng(93);
  for (let x = lay(-70); x < lay(90); x += 1.1)
    for (let z = lay(-45); z < lay(50); z += 1.1) {
      const px = x + (gr() - 0.5) * 1.0;
      const pz = z + (gr() - 0.5) * 1.0;
      const h = height(px, pz);
      if (!q.grass || h < 1.25 || nearSite(px, pz, 0.8) || pathDistance(px, pz) < 1.1) continue;
      const patch = fbm2(px * 0.09, pz * 0.09, 94);
      if (gr() < smoothstep01((patch - 0.45) * 3) * 0.55) tufts.push(mat(px, h - 0.05, pz, 0, gr() * 6.28, 0, 0.7 + gr() * 0.7));
      else if (gr() < smoothstep01((patch - 0.6) * 4) * 0.12) blooms.push({ m: mat(px, h - 0.05, pz, 0, gr() * 6.28, 0, 0.8 + gr() * 0.5), c: bloomColors[Math.floor(gr() * bloomColors.length)]! });
    }
  if (tufts.length) {
    const tuftMesh = new THREE.InstancedMesh(tuftGeo, solid, tufts.length);
    tufts.forEach((m, i) => tuftMesh.setMatrixAt(i, m));
    tuftMesh.receiveShadow = true;
    scene.add(tuftMesh);
  }
  if (blooms.length) {
    const bloomMesh = new THREE.InstancedMesh(flowerGeo, solid, blooms.length);
    blooms.forEach((b, i) => {
      bloomMesh.setMatrixAt(i, b.m);
      bloomMesh.setColorAt(i, b.c);
    });
    bloomMesh.receiveShadow = true;
    scene.add(bloomMesh);
  }

  // pirates: crews on deck, dock hands, shipwrights, and walkers on the island paths
  const pirates: { p: Pirate; mode: PirateMode }[] = [];
  let pirateSeed = 1;
  const spawn = (parent: THREE.Object3D, x: number, y: number, z: number, ry: number, mode: PirateMode, captain = false, armed: PirateGear = false, civilian = false) => {
    const p = createPirate(pirateSeed++, solid, captain, armed, civilian);
    p.root.position.set(x, y, z);
    p.root.rotation.y = ry;
    p.root.scale.setScalar(PIRATE_SCALE);
    parent.add(p.root);
    disposables.push(...p.geometries);
    pirates.push({ p, mode });
    return p;
  };

  // ships
  const shipMats = { hull: solid, sail: sailMat, rigging };
  const wakeMat = new THREE.ShaderMaterial({ ...WAKE, uniforms: { uTime: time }, transparent: true, depthWrite: false });
  const wakeGeo = new THREE.PlaneGeometry(16, 8).rotateX(-Math.PI / 2);
  disposables.push(wakeMat, wakeGeo);
  /**
   * Builds a ship group with flags (and optionally crew and a wake). `jolly: false` flies plain pennants (`blue` for
   * civilians). `armed`: a crew cleared for action (the Sea Battle): gun crews working their guns (`userData.side` says
   * which broadside, so the battle can set each man's `userData.cycle`), men in the waist fetching round shot to the guns
   * or heaving on ropes, the forecastle hands hauling, the lookouts and officers watching. The crewmen's roots are kept
   * in `group.userData.crew`.
   */
  const makeShip = (spec: ShipSpec, o: { wake?: boolean; crew?: number; jolly?: boolean; blue?: boolean; armed?: boolean; parent?: THREE.Object3D } = {}) => {
    const s = buildShip(spec, shipMats);
    for (const f of s.flags) {
      // no flag at the main truck
      if (spec.ensign === "none" && (f.jolly || f.stern)) continue;
      // a ship under a nation's colours flies them at the main truck (and astern, if she has an ensign staff)
      const national = spec.ensign === "spain" && (f.jolly || f.stern);
      const flag = national ? new THREE.Mesh(flagGeo, spainMat) : makeFlag(f.jolly && o.jolly !== false, s.length / 13.5, o.blue);
      if (national) {
        flag.scale.setScalar(1.55 * (f.stern ? 1.75 : 1));
        flag.castShadow = true;
      }
      flag.position.copy(f.pos);
      s.group.add(flag);
    }
    const aboard = s.crew.slice(0, o.crew ?? 0);
    const gunSpots = aboard.filter((_, i) => s.crewRole[i] === "gunner");
    let deckHands = 0;
    s.group.userData.crew = aboard.map((c, i) => {
      const role = s.crewRole[i] ?? "deck";
      const facing = s.crewFacing[i] ?? i * 2.1;
      let p: Pirate;
      if (!o.armed) p = spawn(s.group, c.x, c.y, c.z, facing, "idle", i === 2);
      else if (role === "gunner") {
        p = spawn(s.group, c.x, c.y, c.z, facing, "gun", false, "rammer");
        p.root.userData.side = c.z >= 0 ? 1 : -1;
      } else if (role === "deck") {
        // every other man in the waist fetches round shot to the nearest gun on his side; the rest heave on ropes
        const near = gunSpots.filter((g) => Math.sign(g.z) === Math.sign(c.z) || c.z === 0).sort((a, b) => a.distanceTo(c) - b.distanceTo(c))[0];
        // (only on the same deck as the gun: no one walks through the air off the forecastle)
        const carrier = deckHands++ % 2 === 0 && near && c.distanceTo(near) > 0.6 && Math.abs(c.y - near.y) < 0.35;
        if (carrier) {
          p = spawn(s.group, c.x, c.y, c.z, facing, "carry", false, "ball");
          const b = near!.clone();
          b.x += c.x < near!.x ? -0.45 : 0.45;
          b.z *= 0.75;
          p.root.userData.path = { a: c.clone(), b };
        } else p = spawn(s.group, c.x, c.y, c.z, facing, "haul");
      } else p = spawn(s.group, c.x, c.y, c.z, facing, "idle", role === "officer");
      // a hand aboard is drawn smaller than one ashore, in proportion to the decks
      p.root.scale.multiplyScalar(SHIP_CREW_SCALE);
      return p.root;
    });
    // a steamship's funnels smoke (the toggles let a battle stop the smoke of ships it has put away)
    if (s.stacks.length) {
      const k = s.length / 13.5;
      const smoke = s.stacks.map((p) => vfx.toggle(vfx.stackSmoke(s.group, p, k)));
      s.group.userData.stackSmoke = smoke;
      const dispose = s.dispose;
      s.dispose = () => {
        for (const t of smoke) t.pause();
        dispose();
      };
    }
    if (o.wake) {
      const wake = new THREE.Mesh(wakeGeo, wakeMat);
      wake.position.set(-s.length / 2 - 7.2, 0.04, 0);
      wake.renderOrder = 2;
      s.group.add(wake);
    }
    (o.parent ?? scene).add(s.group);
    return s;
  };
  const sailing: Sailing[] = [];
  const moored: BuiltShip[] = [];
  if (game) {
    // ambient traffic: a merchantman (no Jolly Roger) working the lane — the player's own ships are added by setView
    sailing.push({ ship: makeShip({ kind: "brigantine", paint: "#5a4632", sail: "#f0e6cf", trim: "#b98a3e", seed: 600 }, { wake: true, crew: 2, jolly: false }), lane: SEA_LANE, speed: 1 / 300, start: 0.12 });
  } else {
    moored.push(
      makeShip({ kind: "galleon", paint: "#6e1f1a", sail: "#d8452c", trim: "#d1a24a", furled: true, seed: 501 }, { crew: 4 }),
      makeShip({ kind: "sloop", paint: "#1f4a5a", sail: "#efe4cc", trim: "#c99a45", furled: true, seed: 502 }, { crew: 2 }),
    );
    // both lie alongside the pier, bows to the open sea
    moored[0]!.group.position.set(8.9, 0, 32);
    moored[0]!.group.rotation.y = -Math.PI / 2;
    moored[1]!.group.position.set(1.8, 0, 28.5);
    moored[1]!.group.rotation.y = -Math.PI / 2 + 0.08;
    sailing.push(
      { ship: makeShip({ kind: "galleon", paint: "#22201f", sail: "#c9382a", trim: "#d1a24a", seed: 503 }, { wake: true, crew: 3 }), lane: SEA_LANE, speed: 1 / 260, start: 0.09 },
      { ship: makeShip({ kind: "brigantine", paint: "#1f4a5a", sail: "#f0e6cf", trim: "#c99a45", seed: 504 }, { wake: true, crew: 3 }), lane: SEA_LANE, speed: -1 / 210, start: 0.16 },
    );
  }
  // a passenger ship (white sails, blue pennants, travellers on deck) on its own wide lane
  {
    const liner = makeShip({ kind: "galleon", paint: "#2f5d7a", sail: "#f6f1e6", trim: "#d1a24a", seed: 610 }, { wake: true, crew: 2, jolly: false, blue: true });
    liner.group.scale.setScalar(0.92);
    const deckSpots: [number, number][] = [[-1.5, 0.6], [-0.5, -0.7], [0.6, 0.8], [1.6, -0.5], [2.6, 0.4], [-2.6, -0.3]];
    deckSpots.forEach(([x, z], i) => spawn(liner.group, x, 1.55, z, i * 1.3, "idle", false, false, true));
    sailing.push({ ship: liner, lane: PASSENGER_LANE, speed: 1 / 340, start: 0.06 });
  }
  for (const sl of sailing) vfx.bowSpray(sl.ship.group, new THREE.Vector3(sl.ship.length / 2 + 0.6, 0.25, 0));
  /** Ships at sea can be clicked too: each opens a short story card. */
  const tagShip = (root: THREE.Object3D, tag: Target) => {
    root.traverse((o) => (o.userData.target = tag));
    pickables.push(root);
  };
  for (const sl of sailing) tagShip(sl.ship.group, sl.lane === PASSENGER_LANE ? "i:passenger" : "i:merchant");
  disposables.push(...moored, ...sailing.map((s) => s.ship));

  // dock hands on the pier and a carpenter on the beach (the placed buildings bring their own people, see below)
  const deck = pierDeck + 0.06;
  spawn(siteOf("harbor").group, PIER_X - 0.8, deck, lay(31), Math.PI * 0.9, "idle");
  spawn(siteOf("harbor").group, PIER_X + 1.0, deck, lay(26), Math.PI / 2, "idle");
  spawn(scene, lay(3.5), height(lay(3.5), lay(19.5)), lay(19.5), 0.6, "work", false, "hammer");

  // walkers: a Yuka crowd on the path graph (A* errands, path following, separation)
  const crowd = new Crowd(PATHS, rng(97));
  const walkers = Array.from({ length: q.walkers }, () => ({ agent: crowd.spawn(), p: spawn(siteOf("town1").group, 0, 0, 0, 0, "walk") }));
  /** How many of them are out: the town's people come with its homes. */
  let walkersOut = game ? 0 : walkers.length;
  walkers.forEach((w, i) => (w.p.root.visible = i < walkersOut));

  // drill cannons at the Training Grounds fire in turn, wherever they stand; a shot that lands in the sea splashes
  const cannon = opts.reducedMotion ? null : vfx.muzzlePool(2);
  const cannonSplash = vfx.burstPool("splash", 2, 1);
  let nextShot = 2.5;
  let shotIndex = 0;

  // sea life: humpbacks surfacing offshore, a dolphin pod off the bay mouth; fishing boats with nets and gulls
  const spout = vfx.burstPool("spout", 2, 1);
  const bigSplash = vfx.burstPool("splash", 2, 1.7);
  const smallSplash = vfx.burstPool("splash", q.tier === "low" ? 3 : 6, 0.8);
  const whaleGeo = whaleGeometry(801);
  const dolphinGeo = dolphinGeometry(802);
  const gull = gullParts();
  disposables.push(whaleGeo, dolphinGeo, gull.body, gull.wing);
  const lifeMesh = (g: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(g, solid);
    m.castShadow = true;
    return m;
  };
  const whales = [
    new Whale(lifeMesh(whaleGeo), { x: lay(-80), z: lay(86), r: 14, speed: 1.3, start: 0.4, cycle: 26, offset: 4 }, { spout, splash: bigSplash }),
    new Whale(lifeMesh(whaleGeo), { x: lay(96), z: lay(80), r: 12, speed: 1.1, start: 2.2, cycle: 30, offset: 17 }, { spout, splash: bigSplash }),
  ].slice(0, q.tier === "low" ? 1 : 2);
  const pods = [new DolphinPod(Array.from({ length: q.tier === "low" ? 3 : 4 }, () => lifeMesh(dolphinGeo)), { x: lay(-4), z: lay(50), rx: lay(34), rz: 5, speed: 4.2, start: 1 }, smallSplash, 803)];
  for (const w of whales) scene.add(w.root);
  for (const pd of pods) scene.add(pd.root);
  // far offshore, clear of both sea lanes
  const fishingSpots: [number, number, number][] = ([[-60, 68, 0.6], [10, 72, -2.2], [72, 66, 1.4], [-40, -96, 2.8]] as const).map(([x, z, ry]) => [lay(x), lay(z), ry]);
  const fishing = fishingSpots.slice(0, q.tier === "low" ? 2 : 4).map(([x, z, ry], i) => {
    const root = new THREE.Group();
    root.position.set(x, 0, z);
    root.rotation.y = ry;
    const boat = makeShip({ kind: "sloop", paint: i % 2 ? "#6b4a2e" : "#3f5a4a", sail: "#e8dcc0", trim: "#8a6a3a", furled: true, seed: 820 + i }, { parent: root, jolly: false });
    boat.group.scale.setScalar(0.55);
    disposables.push(boat);
    const gear = fishingNet(830 + i);
    disposables.push(gear.net, gear.floats);
    root.add(new THREE.LineSegments(gear.net, netMat), new THREE.Mesh(gear.floats, solid));
    spawn(root, -0.6, 0.66, 0.35, Math.PI / 2, "work", false, false, true);
    spawn(root, 0.9, 0.66, -0.2, Math.PI * 0.6, "idle", false, false, true);
    scene.add(root);
    tagShip(root, "i:fishing");
    const flock = new GullFlock(gull, solid, new THREE.Vector3(x, 0, z), q.tier === "low" ? 2 : 3, 840 + i);
    scene.add(flock.root);
    return { root, ry, flock, phase: i * 1.9, boat };
  });
  /** The island's own boats, as hulls (half a beam about a sixth of the length, as the models are built). */
  const trafficShips: BuiltShip[] = [...moored, ...sailing.map((sl) => sl.ship), ...fishing.map((fb) => fb.boat)];
  const trafficAt = new THREE.Vector3();
  const trafficScale = new THREE.Vector3();
  const trafficQuat = new THREE.Quaternion();
  const trafficDir = new THREE.Vector3();
  let pendingSplash: { at: number; go: () => void } | null = null;

  // ---- game mode: the player's ships, construction, selection, time of day ---------------------------------
  const playerShips = new Map<string, PlayerShip>();
  /** Where a berth lies and which way its port faces: port 1's pier, or a placed port's (ships lie bows to the sea). */
  const berthSpot = (berth: number, look: (typeof SHIP_LOOK)[ShipArt]) => {
    const half = (BEAM[look.kind] * look.scale) / 2 + 0.35;
    if (berth < 2) return { at: new THREE.Vector3(berth === 0 ? PIER.west - half : PIER.east + half, 0, PIER.z), yaw: 0 };
    const no = 2 + Math.floor((berth - 2) / 2);
    const p = view?.layout?.find((o) => o.id === `port${no}`) ?? placeAt(`port${no}`, "port", CLASSIC.ports[Math.min(1, no - 2)]!);
    const o = modelOrigin(p);
    const lx = (berth % 2 ? 1 : -1) * (1.6 + half);
    const lz = 9;
    return { at: new THREE.Vector3(o.x + lx * Math.cos(o.yaw) + lz * Math.sin(o.yaw), 0, o.z - lx * Math.sin(o.yaw) + lz * Math.cos(o.yaw)), yaw: o.yaw };
  };
  /** The placed port a berth belongs to, so ships move with it. */
  const portKey = (berth: number) => {
    if (berth < 2) return "1";
    const p = view?.layout?.find((o) => o.id === `port${2 + Math.floor((berth - 2) / 2)}`);
    return p ? `${p.c}:${p.r}:${p.rot}` : "classic";
  };
  const addPlayerShip = (s: IslandView["ships"][number]): PlayerShip => {
    const look = SHIP_LOOK[s.art];
    const root = new THREE.Group();
    const seed = 700 + playerShips.size * 13 + s.berth;
    const trim = look.trim ?? (s.tier ? "#e0b04a" : "#a8823e");
    const base = { kind: look.kind, paint: look.paint, sail: look.sail, trim, seed, ghostly: look.ghostly, strakes: look.strakes, dread: look.dread, ensign: look.ensign };
    const furled = makeShip({ ...base, furled: true }, { parent: root, crew: 2 });
    const under = makeShip(base, { parent: root, wake: true });
    for (const b of [furled, under]) b.group.scale.setScalar(look.scale);
    const tag = `s:${s.id}` as Target;
    root.traverse((o) => (o.userData.target = tag));
    const chestModel = new THREE.Mesh(chest(seed), solid);
    chestModel.scale.setScalar(1.6);
    chestModel.userData.target = tag;
    chestModel.castShadow = true;
    root.add(chestModel);
    const { at: berth, yaw } = berthSpot(s.berth, look);
    // out of the bay, across the lane and away over the horizon (and the same way home), turned with the port
    const route = new THREE.CatmullRomCurve3(
      [[0, 0], [0, 8], [7, 19], [20, 38], [42, 95]].map(([dx = 0, dz = 0]) => berth.clone().add(new THREE.Vector3(dx * Math.cos(yaw) + dz * Math.sin(yaw), 0, -dx * Math.sin(yaw) + dz * Math.cos(yaw)))),
    );
    const bow = new THREE.Vector3(under.length / 2 + 0.6, 0.25, 0);
    const spray = q.particles > 0.4 ? vfx.toggle(vfx.bowSpray(under.group, bow)) : null;
    const sparkle = vfx.toggle(vfx.sparkles(new THREE.Vector3(0, 0, 0), 0.9));
    sparkle.emitter.removeFromParent();
    chestModel.add(sparkle.emitter);
    scene.add(root);
    pickables.push(root);
    return {
      key: `${s.art}:${s.tier}:${s.berth}:${portKey(s.berth)}`,
      root,
      furled: furled.group,
      sailing: under.group,
      spray,
      chest: chestModel,
      sparkle,
      berth,
      yaw,
      route,
      // beside the wheel on the port side: a gaff sail runs fore and aft over the quarterdeck, billowing to starboard
      wheel: under.crew[2] ? under.crew[2].clone().setZ(-0.6 * (under.length / 13.5)) : null,
      dispose: () => {
        scene.remove(root);
        pickables.splice(pickables.indexOf(root), 1);
        furled.dispose();
        under.dispose();
        chestModel.geometry.dispose();
      },
    };
  };

  // scaffolding while a building goes up or is upgraded (with builders and dust), in the building's own frame
  type ScaffoldSpec = { x: number; z: number; y?: number; ry: number; w: number; d: number; h: number };
  const SCAFFOLD_AT: Record<string, ScaffoldSpec> = {
    captains_house: { x: 0, z: 0, ry: 0, w: 9.6, d: 6.6, h: 7.4 },
    vault: { x: 0, z: 0, ry: 0, w: 9.4, d: 8.2, h: 6.8 },
    shipyard: { x: 0, z: 0, ry: 0, w: 6, d: 6, h: 5 },
    training_grounds: { x: 0, z: -TRAINING.hd + 1.95, ry: 0, w: 7.2, d: 3.8, h: 5.6 },
    fishery: { x: -3.4, z: -2.4, ry: 0.18, w: 3.6, d: 3.2, h: 3.4 },
    lumber_camp: { x: -2.4, z: -2.4, ry: 0.08, w: 4.8, d: 3.6, h: 3.6 },
    marketplace: { x: 0, z: 0, ry: 0, w: 7, d: 4.2, h: 4.4 },
    tavern: { x: -0.3, z: 0.6, ry: 0, w: 6.4, d: 5.6, h: 6.4 },
    port: { x: 0, z: -1, ry: 0, w: 4, d: 4.4, h: 2.6 },
  };
  /** The old harbour (port 1) being restored. */
  const HARBOUR_SCAFFOLD: ScaffoldSpec = { x: SITES.pierRoot.x, z: SITES.pierRoot.z + 2, ry: 0, w: 4, d: 3.6, h: 2.6 };
  const scaffolds = new Map<string, THREE.Object3D>();
  // the scaffold in use and the countdown tag (an HTML element from `setTag`) that floats over it
  let activeScaffold: THREE.Object3D | null = null;
  let tag: HTMLElement | null = null;
  const tagAt = new THREE.Vector3();
  let viewW = 1;
  let viewH = 1;
  /**
   * The construction site over a building being upgraded: braced scaffolding with plank decks,
   * rails and a ladder, a canvas sheet, a hoist lifting a swinging load, timber and stone at the foot, builders
   * hammering on the decks, a foreman and dust.
   */
  const scaffoldFor = (key: string, s: ScaffoldSpec) => {
    const cached = scaffolds.get(key);
    if (cached) return cached;
    const k = new Kit();
    const POLE = "#8a6038";
    const PLANK = "#b88d5a";
    const ox = s.w / 2 + 0.55;
    const oz = s.d / 2 + 0.55;
    const levels = Math.max(2, Math.round(s.h / 1.8));
    const deckY = (l: number) => (l * s.h) / (levels + 0.3);
    const top = s.h + 0.5;
    // standards on a ~1.6 grid round the outside
    const nx = Math.max(2, Math.round((2 * ox) / 1.6));
    const nz = Math.max(2, Math.round((2 * oz) / 1.6));
    const xs = Array.from({ length: nx + 1 }, (_, i) => -ox + (i * 2 * ox) / nx);
    const zs = Array.from({ length: nz + 1 }, (_, i) => -oz + (i * 2 * oz) / nz);
    for (const x of xs) for (const z of [-oz, oz]) k.add(new THREE.CylinderGeometry(0.06, 0.075, top, 5), POLE, mat(x, top / 2, z), 0.06, x * 7 + z);
    for (const z of zs.slice(1, -1)) for (const x of [-ox, ox]) k.add(new THREE.CylinderGeometry(0.06, 0.075, top, 5), POLE, mat(x, top / 2, z), 0.06, x * 3 + z);
    // decks, toe boards and hand rails on every level; X braces in every bay
    for (let l = 1; l <= levels; l++) {
      const y = deckY(l);
      for (const sz of [-1, 1]) {
        k.add(new THREE.BoxGeometry(2 * ox + 0.2, 0.07, 0.62), PLANK, mat(0, y, sz * (oz - 0.32)), 0.1, l * 3 + sz);
        k.add(new THREE.BoxGeometry(2 * ox, 0.05, 0.05), POLE, mat(0, y + 0.85, sz * oz));
        k.add(new THREE.BoxGeometry(2 * ox, 0.12, 0.03), "#9a7045", mat(0, y + 0.1, sz * (oz + 0.02)));
      }
      for (const sx of [-1, 1]) {
        k.add(new THREE.BoxGeometry(0.62, 0.07, 2 * oz + 0.2), PLANK, mat(sx * (ox - 0.32), y, 0), 0.1, l * 5 + sx);
        k.add(new THREE.BoxGeometry(0.05, 0.05, 2 * oz), POLE, mat(sx * ox, y + 0.85, 0));
      }
    }
    const brace = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) =>
      k.add(new THREE.CylinderGeometry(0.025, 0.025, 1, 4), "#7a5530", between(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz)));
    for (let l = 0; l < levels; l++) {
      const y0 = l === 0 ? 0.15 : deckY(l);
      const y1 = deckY(l + 1);
      for (let i = 0; i < nx; i++)
        for (const z of [-oz, oz]) {
          const [xa, xb] = (i + l) % 2 ? [xs[i]!, xs[i + 1]!] : [xs[i + 1]!, xs[i]!];
          brace(xa, y0, z, xb, y1, z);
        }
      for (let j = 0; j < nz; j++)
        for (const x of [-ox, ox]) {
          const [za, zb] = (j + l) % 2 ? [zs[j]!, zs[j + 1]!] : [zs[j + 1]!, zs[j]!];
          brace(x, y0, za, x, y1, zb);
        }
    }
    // a ladder up the front, a canvas sheet hung on the left side
    for (const dx of [-0.22, 0.22]) k.add(new THREE.BoxGeometry(0.05, deckY(levels) + 0.9, 0.05), POLE, mat(ox - 0.7 + dx, (deckY(levels) + 0.9) / 2, oz + 0.2));
    for (let y = 0.3; y < deckY(levels) + 0.6; y += 0.32) k.add(new THREE.BoxGeometry(0.44, 0.035, 0.04), "#9a7045", mat(ox - 0.7, y, oz + 0.2));
    k.add(new THREE.BoxGeometry(0.03, deckY(levels) * 0.85, 2 * oz * 0.8), "#e9dcc0", mat(-ox - 0.06, deckY(levels) * 0.5, -0.1), 0.05);
    for (let i = 0; i < 4; i++) k.add(new THREE.BoxGeometry(0.035, deckY(levels) * 0.85, 0.04), "#c8b490", mat(-ox - 0.08, deckY(levels) * 0.5, -oz * 0.8 + (i * 1.6 * oz) / 3));
    // the hoist: a mast at the back corner with a jib and a pulley; a pennant on top
    const mastH = top + 2.2;
    // (the jib runs along the side, so the load hangs just outside the scaffolding)
    const mx = ox + 0.9;
    k.add(new THREE.CylinderGeometry(0.09, 0.12, mastH, 6), POLE, mat(mx, mastH / 2, -oz));
    k.add(new THREE.BoxGeometry(0.12, 0.12, 2.8), POLE, mat(mx, mastH - 0.25, -oz + 1.3));
    brace(mx, mastH - 1.2, -oz, mx, mastH - 0.3, -oz + 1.9);
    k.add(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 10), "#4a4d52", mat(mx, mastH - 0.38, -oz + 2.5, 0, 0, Math.PI / 2));
    k.add(new THREE.ConeGeometry(0.28, 0.7, 3), "#e0b23c", mat(mx + 0.17, mastH + 0.05, -oz, 0, 0, -Math.PI / 2), 0.05);
    // materials at the foot: stacked timber, cut stone, a sawhorse with a plank, a mortar tub
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) k.add(new THREE.BoxGeometry(1.8, 0.1, 0.24), i % 2 ? PLANK : "#a77d4b", mat(ox + 1.1, 0.06 + row * 0.11, oz + 0.9 + i * 0.27, 0, row * 0.08, 0), 0.08, row * 4 + i);
    for (let i = 0; i < 7; i++) k.add(new THREE.BoxGeometry(0.42, 0.3, 0.32), STONE_TONES[i % STONE_TONES.length]!, mat(-ox - 0.9 + (i % 3) * 0.46, 0.15 + Math.floor(i / 3) * 0.31, oz + 0.7 + (i % 2) * 0.05, 0, (i % 3) * 0.2, 0), 0.06, i);
    for (const dx of [-0.5, 0.5]) for (const dz of [-0.18, 0.18]) k.add(new THREE.BoxGeometry(0.06, 0.6, 0.06), "#7a5530", mat(-0.4 + dx, 0.3, oz + 1.9 + dz, dz * 0.8, 0, 0));
    k.add(new THREE.BoxGeometry(1.5, 0.06, 0.28), PLANK, mat(-0.4, 0.62, oz + 1.9));
    k.add(new THREE.CylinderGeometry(0.3, 0.26, 0.3, 10), "#6b4628", mat(0.9, 0.15, oz + 2.0), 0.06);
    k.add(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 10), "#cfc6b4", mat(0.9, 0.29, oz + 2.0));
    const g = k.build();
    disposables.push(g);
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(g, solid);
    mesh.castShadow = true;
    group.add(mesh);
    // the swinging load (a pallet of planks on a rope) hangs from the pulley
    const pivot = new THREE.Group();
    pivot.position.set(mx, mastH - 0.45, -oz + 2.5);
    const ropeGeo = new THREE.CylinderGeometry(0.02, 0.02, 1, 4).translate(0, -0.5, 0);
    const lk = new Kit();
    lk.add(new THREE.BoxGeometry(0.7, 0.08, 1.2), "#7a5530", mat(0, -0.04, 0));
    for (let i = 0; i < 3; i++) lk.add(new THREE.BoxGeometry(0.2, 0.1, 1.1), PLANK, mat(-0.22 + i * 0.22, 0.06 + (i % 2) * 0.1, 0), 0.08, i);
    for (const sz of [-1, 1]) lk.add(new THREE.CylinderGeometry(0.012, 0.012, 1, 3), "#d9c08a", between(new THREE.Vector3(0, 0, sz * 0.55), new THREE.Vector3(0, 0.6, 0)));
    const loadGeo = lk.build();
    disposables.push(ropeGeo, loadGeo);
    const rope = new THREE.Mesh(ropeGeo, solid);
    const load = new THREE.Mesh(loadGeo, solid);
    load.castShadow = true;
    pivot.add(rope, load);
    group.add(pivot);
    const lowest = mastH - 1.2;
    group.userData.animate = (t: number) => {
      const len = 0.6 + (lowest - 0.6) * (0.5 + 0.5 * Math.sin(t * 0.35));
      rope.scale.y = len - 0.6;
      load.position.y = -len;
      pivot.rotation.z = Math.sin(t * 1.4) * 0.07;
      pivot.rotation.x = Math.cos(t * 1.1) * 0.05;
    };
    // builders hammering on the decks and at the sawhorse, the foreman watching with the plans
    spawn(group, -s.w * 0.15, deckY(1) + 0.04, oz - 0.32, Math.PI, "work", false, "hammer");
    spawn(group, ox - 0.32, deckY(Math.min(2, levels)) + 0.04, s.d * 0.1, -Math.PI / 2, "work", false, "hammer");
    spawn(group, s.w * 0.25, deckY(levels) + 0.04, -oz + 0.32, 0, "work", false, "hammer");
    spawn(group, -0.4, 0, oz + 2.45, Math.PI, "work", false, "hammer");
    spawn(group, ox + 1.4, 0, oz + 2.3, Math.PI * 0.8, "idle");
    const dust = vfx.toggle(vfx.dust(new THREE.Vector3(0, 0.3, oz + 0.6)));
    dust.emitter.removeFromParent();
    group.add(dust.emitter);
    const dustHigh = vfx.toggle(vfx.dust(new THREE.Vector3(-s.w * 0.15, deckY(1) + 0.3, oz)));
    dustHigh.emitter.removeFromParent();
    group.add(dustHigh.emitter);
    group.position.set(s.x, s.y ?? height(s.x, s.z), s.z);
    group.rotation.y = s.ry;
    // the countdown tag sits just over the top deck
    group.userData.tagY = top + 0.8;
    group.userData.dust ={ play: () => (dust.play(), dustHigh.play()), pause: () => (dust.pause(), dustHigh.pause()) };
    scene.add(group);
    scaffolds.set(key, group);
    return group;
  };

  // ---- placed buildings: each building, port and decoration stands where the captain put it, on
  // a stone terrace levelled over the ground, with its people and effects; rebuilt when it moves or is finished
  const MAP = islandMap();
  interface Node {
    key: string;
    placement: Placement;
    group: THREE.Group;
    /** Ground level of the terrace top (world y). */
    top: number;
    picks: THREE.Object3D[];
    systems: ParticleSystem[];
    people: Pirate[];
    geos: THREE.BufferGeometry[];
    smokes: number;
    cleanup: (() => void)[];
    tick?: (t: number) => void;
    /** Drill cannons (world muzzle points and the way they face). */
    muzzles?: { at: THREE.Vector3; dir: THREE.Vector3 }[];
    /** Sawdust over the slipway while a ship is being built. */
    slipDust?: { play(): void; pause(): void };
  }
  const nodes = new Map<string, Node>();
  let liveSmokes = 0;
  const smokeCap = q.tier === "high" ? 99 : q.tier === "medium" ? 6 : 2;
  const tagOf = (p: Placement): Target => (FOOTPRINTS[p.kind].decor ? `d:${p.id}` : p.kind === "port" ? `b:harbor:${p.id.slice(4)}` : p.kind === "marketplace" ? "m:marketplace" : `b:${p.kind}`);
  const hashOf = (id: string) => [...id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);

  /** The terrace height under a placement: its highest land (a coastal one stands at least clear of the sea). */
  const groundOf = (p: Placement) => {
    const hs = footprintCells(p).map(([c, r]) => MAP.height(c, r));
    const land = hs.filter((h) => h >= 0.35);
    return { top: Math.max(0.6, ...(land.length ? land : hs)) + 0.05, low: Math.min(...hs) };
  };

  const buildNode = (p: Placement, state: "built" | "site", key: string): Node => {
    const o = modelOrigin(p);
    const f = FOOTPRINTS[p.kind];
    const { top, low } = groundOf(p);
    const group = new THREE.Group();
    group.position.set(o.x, top, o.z);
    group.rotation.y = o.yaw;
    scene.add(group);
    const n: Node = { key, placement: p, group, top, picks: [], systems: [], people: [], geos: [], smokes: 0, cleanup: [] };
    const tag = tagOf(p);
    const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    /** Adds a model in the building's frame: flags on its poles, its smoke, sparkles and fires. */
    const put = (b: Built, m: THREE.Matrix4 | null, jolly = false) => {
      const mesh = new THREE.Mesh(b.geometry, solid);
      if (m) mesh.applyMatrix4(m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.target = tag;
      group.add(mesh);
      pickables.push(mesh);
      n.picks.push(mesh);
      n.geos.push(b.geometry);
      const at = (v: THREE.Vector3) => (m ? v.clone().applyMatrix4(m) : v.clone());
      b.flags.forEach((fl, i) => {
        const flag = makeFlag(jolly && i === 0);
        flag.position.copy(at(fl));
        group.add(flag);
      });
      const fx = (ps: ParticleSystem, v: THREE.Vector3) => {
        ps.emitter.removeFromParent();
        ps.emitter.position.copy(at(v));
        group.add(ps.emitter);
        n.systems.push(ps);
      };
      for (const v of b.smokes)
        if (liveSmokes < smokeCap) {
          liveSmokes++;
          n.smokes++;
          fx(vfx.chimneySmoke(new THREE.Vector3()), v);
        }
      for (const v of b.sparkles) fx(vfx.sparkles(new THREE.Vector3()), v);
      for (const v of b.fires) {
        const [flame, smoke] = vfx.fire(new THREE.Vector3());
        fx(flame, v);
        fx(smoke, v);
        smoke.emitter.position.y += 0.5;
      }
      return mesh;
    };
    const person = (x: number, y: number, z: number, ry: number, mode: PirateMode, captain = false, armed: PirateGear = false, civilian = false) => {
      const pr = spawn(group, x, y, z, ry, mode, captain, armed, civilian);
      n.people.push(pr);
      return pr;
    };
    // the stone terrace under the footprint, down to the lowest ground (a coastal building's front may stand in the shallows)
    const fw = f.w * CELL - 0.3;
    const fd = f.d * CELL - 0.3;
    put(foundation(fw, fd, top - Math.min(low, top - 0.3) + 0.5), mat(-f.ox, 0, -f.oz));
    // an invisible box over the footprint: easy to click
    const hit = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.6, 3.2, fd + 0.6), hitMat);
    hit.position.set(-f.ox, 1.4, -f.oz);
    hit.userData.target = tag;
    group.add(hit);
    pickables.push(hit);
    n.picks.push(hit);
    n.geos.push(hit.geometry);
    if (state === "site") {
      // going up: the surveyed plot (the scaffold stands over it while the builders work)
      put(buildPlot(60 + (hashOf(p.id) % 40), fw - 0.4, fd - 0.4), mat(-f.ox, 0.02, -f.oz));
      return n;
    }
    switch (p.kind) {
      case "captains_house":
        put(captainsHouse(11), null, true);
        person(1.5, 0.25, 4.8, 0.1, "idle", true);
        break;
      case "vault":
        put(keep(12), null, true);
        break;
      case "tavern":
        put(tavern(13), null);
        break;
      case "marketplace":
        put(marketplace(27), null);
        for (const [x, z, fc] of MARKET.traders) person(x, 0.3, z, fc, "idle", false, false, true);
        break;
      case "shipyard": {
        put(shipyard(18), null);
        // shipwrights: at the hull, up on the side walkways, at the bench, the timber stack and the fire
        const wrights: [number, number, number, number, PirateMode][] = [
          [2.6, 0, 4, -Math.PI / 2, "work"],
          [-2.6, 0, 6, Math.PI / 2, "work"],
          [2.1, 2.23, 2.5, -Math.PI / 2, "work"],
          [-2.1, 1.9, 5.5, Math.PI / 2, "work"],
          [2.1, 1.57, 8.5, -Math.PI / 2, "work"],
          [5.2, 0, -1.3, Math.PI, "work"],
          [4.0, 0, -1.2, Math.PI * 0.85, "work"],
          [-5, 0, -0.4, Math.PI, "chop"],
          [-3.7, 0, 2.5, 0.8, "idle"],
        ];
        for (const [x, y, z, ry, mode] of wrights) person(x, y, z, ry, mode, false, mode === "chop" ? "axe" : mode === "work" ? "hammer" : false);
        const dust = vfx.dust(new THREE.Vector3());
        dust.emitter.removeFromParent();
        dust.emitter.position.set(0, 1.2, 4);
        group.add(dust.emitter);
        n.systems.push(dust);
        n.slipDust = vfx.toggle(dust);
        n.slipDust.pause();
        break;
      }
      case "training_grounds": {
        put(trainingGrounds(23), null);
        for (const [x, z, fc] of [...TRAINING.sparring, ...TRAINING.dummies]) person(x, 0, z, fc, "fight", false, true);
        for (const [x, z, fc] of TRAINING.drill) person(x, 0, z, fc, "idle", true);
        group.updateMatrixWorld(true);
        const dir = new THREE.Vector3(Math.sin(o.yaw), 0.15, Math.cos(o.yaw));
        n.muzzles = TRAINING.muzzles.map(([x, y, z]) => ({ at: group.localToWorld(local(x, y, z)), dir }));
        break;
      }
      case "fishery": {
        put(fishery(24), null);
        // the jetty runs out over the water at a fixed deck height, whatever the terrace
        const deckY = 0.8 - top;
        put(pier(25, FISHERY.jetty.length, FISHERY.jetty.width, deckY), mat(FISHERY.jetty.x, 0, FISHERY.jetty.z));
        for (const [x, z, fc, mode] of FISHERY.workers) person(x, z > 8 ? deckY + 0.06 : 0, z, fc, mode, false, false, true);
        const [bx, bz, bry] = FISHERY.boat;
        const boat = makeShip({ kind: "sloop", paint: "#3f5a4a", sail: "#e8dcc0", trim: "#8a6a3a", furled: true, seed: 850 }, { jolly: false, crew: 1, parent: group });
        boat.group.scale.setScalar(0.55);
        boat.group.position.set(bx, -top, bz);
        boat.group.rotation.y = bry;
        boat.group.traverse((ob) => (ob.userData.target = "i:fishing"));
        pickables.push(boat.group);
        n.picks.push(boat.group);
        n.cleanup.push(() => boat.dispose());
        n.tick = (t) => {
          boat.group.position.y = -top + Math.sin(t * 0.9 + 3) * 0.06;
          boat.group.rotation.x = Math.sin(t * 0.7 + 3) * 0.015;
        };
        break;
      }
      case "lumber_camp": {
        put(lumberCamp(26), null);
        for (const [x, z, fc, mode] of LUMBER.workers) person(x, 0, z, fc, mode, false, mode === "chop" ? "axe" : false);
        // a woodcutter carries logs round the camp and back for more
        const pts = [new THREE.Vector2(LUMBER.gate[0], LUMBER.gate[1]), new THREE.Vector2(-4.4, 3.2), new THREE.Vector2(-4.6, -2.6), new THREE.Vector2(3.6, -2.8)];
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!));
        const total = cum[cum.length - 1]!;
        const hauler = person(pts[0]!.x, 0, pts[0]!.y, 0, "walk");
        const lk = new Kit();
        lk.add(new THREE.CylinderGeometry(0.13, 0.14, 1.7, 7), "#6e4b2c", mat(0.22, 1.5, 0.1, Math.PI / 2, 0, 0), 0.08, 3);
        for (const sz of [-1, 1]) lk.add(new THREE.CylinderGeometry(0.12, 0.12, 0.02, 7), "#e2c48e", mat(0.22, 1.5, 0.1 + sz * 0.85, Math.PI / 2, 0, 0));
        const load = new THREE.Mesh(lk.build(), solid);
        load.castShadow = true;
        hauler.root.add(load);
        n.geos.push(load.geometry);
        n.tick = (t) => {
          const u = (t * 1.1) % (total * 2);
          const out = u < total;
          const sAlong = out ? u : total * 2 - u;
          let i = 1;
          while (i < cum.length - 1 && cum[i]! < sAlong) i++;
          const a = pts[i - 1]!;
          const b = pts[i]!;
          const k = (sAlong - cum[i - 1]!) / Math.max(1e-6, cum[i]! - cum[i - 1]!);
          hauler.root.position.set(a.x + (b.x - a.x) * k, 0, a.y + (b.y - a.y) * k);
          hauler.root.rotation.y = Math.atan2((b.x - a.x) * (out ? 1 : -1), (b.y - a.y) * (out ? 1 : -1));
          load.visible = out;
          animatePirate(hauler, t, "walk");
        };
        break;
      }
      case "port":
        put(pier(44 + Number(p.id.slice(4) || 2), 13, 2.8, 0.8 - top), null);
        break;
      case "house": {
        const v = hashOf(p.id) % townSpecs.length;
        put(house(100 + v, townSpecs[v]!), null);
        break;
      }
      case "well":
        put(well(14), null);
        break;
      case "watchtower":
        put(tower(15, 1.6, 7, { roof: "#b44a2c", flag: true, banner: "#a3282a" }), null);
        break;
    }
    return n;
  };

  const dropNode = (n: Node) => {
    scene.remove(n.group);
    for (const o of n.picks) {
      const i = pickables.indexOf(o);
      if (i >= 0) pickables.splice(i, 1);
    }
    for (const ps of n.systems) vfx.remove(ps);
    liveSmokes -= n.smokes;
    for (const pr of n.people) {
      const i = pirates.findIndex((x) => x.p === pr);
      if (i >= 0) pirates.splice(i, 1);
      for (const g of pr.geometries) g.dispose();
    }
    for (const g of n.geos) g.dispose();
    for (const c of n.cleanup) c();
  };

  /** Clears the plants and shore rocks a building, its terrace or its jetty would stand on. */
  let clearedFor = "";
  const clearGround = (layout: readonly Placement[]) => {
    const sig = layout.map((p) => `${p.id}:${p.kind}:${p.c}:${p.r}:${p.rot}`).join("|");
    if (sig === clearedFor) return;
    clearedFor = sig;
    const taken = new Set<string>();
    for (const p of layout) for (const [c, r] of takenCells(p)) taken.add(`${c},${r}`);
    const near = (x: number, z: number, pad: number) => {
      const a = cellAt(x - pad, z - pad);
      const b = cellAt(x + pad, z + pad);
      for (let c = a.c; c <= b.c; c++) for (let r = a.r; r <= b.r; r++) if (taken.has(`${c},${r}`)) return true;
      return false;
    };
    const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
    const v = new THREE.Vector3();
    for (const { inst, spots, pad } of plants) {
      spots.forEach((m, j) => inst.setMatrixAt(j, near(v.setFromMatrixPosition(m).x, v.z, pad) ? hidden : m));
      inst.instanceMatrix.needsUpdate = true;
    }
    placeRocks((i) => !near(ROCKS[i]!.x, ROCKS[i]!.z, ROCKS[i]!.s * 0.6));
  };

  /** What should stand: every placement, finished ("built") or still going up ("site"). */
  const syncNodes = (layout: readonly Placement[], levels: Record<string, number>) => {
    const want = new Map<string, { p: Placement; state: "built" | "site" }>();
    for (const p of layout) {
      const built = FOOTPRINTS[p.kind].decor ? true : p.kind === "port" ? (levels.harbor ?? 1) >= Number(p.id.slice(4)) : (levels[p.kind] ?? 0) >= 1;
      want.set(p.id, { p, state: built ? "built" : "site" });
    }
    for (const [id, n] of nodes) {
      const w = want.get(id);
      if (!w || n.key !== `${w.p.kind}:${w.p.c}:${w.p.r}:${w.p.rot}:${w.state}`) {
        dropNode(n);
        nodes.delete(id);
      }
    }
    for (const [id, w] of want) {
      if (nodes.has(id)) continue;
      const key = `${w.p.kind}:${w.p.c}:${w.p.r}:${w.p.rot}:${w.state}`;
      nodes.set(id, buildNode(w.p, w.state, key));
    }
    clearGround(layout);
  };

  /** Scaffold over a placement (its own frame, on its terrace). */
  const scaffoldAt = (p: Placement) => {
    const s = SCAFFOLD_AT[p.kind];
    if (!s) return null;
    const o = modelOrigin(p);
    const w = toWorld({ ...p }, FOOTPRINTS[p.kind].ox + s.x, FOOTPRINTS[p.kind].oz + s.z);
    return scaffoldFor(`${p.id}:${p.c}:${p.r}:${p.rot}`, { ...s, x: w.x, z: w.z, y: groundOf(p).top, ry: o.yaw + s.ry });
  };

  // ---- placement mode: the footprint under the pointer, green where it fits, red where it doesn't, blue for the
  // water a coastal building needs in front, and an arrow for the way it faces
  const ghost = new THREE.Group();
  ghost.visible = false;
  scene.add(ghost);
  const tileGeo = new THREE.PlaneGeometry(CELL * 0.9, CELL * 0.9).rotateX(-Math.PI / 2);
  const arrowGeo = new THREE.ConeGeometry(0.8, 1.8, 4).rotateX(Math.PI / 2);
  const ghostMat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const ghostMats = { ok: ghostMat("#2fd16c", 0.78), bad: ghostMat("#f0402f", 0.78), water: ghostMat("#2f9bff", 0.62), okHull: ghostMat("#2fd16c", 0.24), badHull: ghostMat("#f0402f", 0.24) };
  disposables.push(tileGeo, arrowGeo, ...Object.values(ghostMats));
  let ghostKey = "";
  let ghostHull: THREE.BufferGeometry | null = null;
  /** Where the camera glides to (placement mode brings the suggested spot into view). */
  let panGoal: THREE.Vector3 | null = null;
  // a cinematic camera (see `setCamera`) overrides the map controls; cinematic props live under `stageRoot` (see `stage`)
  let cine: { position: [number, number, number]; target: [number, number, number]; fov?: number } | null = null;
  let stageRoot: THREE.Group | null = null;
  const setGhost = (pl: IslandView["placing"]) => {
    const key = pl ? `${pl.placement.kind}:${pl.placement.c}:${pl.placement.r}:${pl.placement.rot}:${pl.ok}` : "";
    if (key === ghostKey) return;
    const appearing = !ghostKey && !!pl;
    ghostKey = key;
    ghost.clear();
    ghostHull?.dispose();
    ghostHull = null;
    ghost.visible = !!pl;
    if (!pl) return;
    const p = pl.placement;
    const top = groundOf(p).top;
    for (const [c, r] of footprintCells(p)) {
      const t = new THREE.Mesh(tileGeo, pl.ok ? ghostMats.ok : ghostMats.bad);
      t.position.set(GRID_X(c), Math.max(MAP.height(c, r), 0) + 0.15, GRID_Z(r));
      t.renderOrder = 5;
      ghost.add(t);
    }
    const lane = laneCells(p);
    for (const [c, r] of [...lane.beach, ...lane.water]) {
      const t = new THREE.Mesh(tileGeo, ghostMats.water);
      t.position.set(GRID_X(c), Math.max(MAP.height(c, r), 0) + 0.12, GRID_Z(r));
      t.renderOrder = 5;
      ghost.add(t);
    }
    const { w, d } = dims(p.kind, p.rot);
    const ctr = centreOf(p);
    // bring the suggested spot into view when it is near the edge or off screen (phones)
    if (appearing) {
      const ndc = new THREE.Vector3(ctr.x, top, ctr.z).project(camera);
      if (Math.abs(ndc.x) > 0.9 || Math.abs(ndc.y) > 0.85 || ndc.z > 1) panGoal = new THREE.Vector3(ctr.x, 0, ctr.z);
    }
    ghostHull = new THREE.BoxGeometry(w * CELL - 0.4, 3, d * CELL - 0.4);
    const hull = new THREE.Mesh(ghostHull, pl.ok ? ghostMats.okHull : ghostMats.badHull);
    hull.position.set(ctr.x, top + 1.5, ctr.z);
    hull.renderOrder = 5;
    ghost.add(hull);
    const front = toWorld(p, 0, (FOOTPRINTS[p.kind].d * CELL) / 2 + 1.4);
    const arrow = new THREE.Mesh(arrowGeo, pl.ok ? ghostMats.ok : ghostMats.bad);
    arrow.position.set(front.x, top + 0.6, front.z);
    arrow.rotation.y = modelOrigin(p).yaw;
    arrow.renderOrder = 5;
    ghost.add(arrow);
  };
  const GRID_X = (c: number) => cellCentre(c, 0).x;
  const GRID_Z = (r: number) => cellCentre(0, r).z;
  // the art-review scene shows the classic town
  if (!game) {
    const all = { captains_house: 1, vault: 1, shipyard: 1, fishery: 1, lumber_camp: 1, training_grounds: 1, marketplace: 1, tavern: 1, harbor: 3 };
    syncNodes(classicLayout(all, 3, 3), all);
  }

  // art review: ?fleet lines up the ship classes (cheapest first) off the harbour (demo mode)
  if (!game && params.has("fleet")) {
    (["dinghy", "xebec", "sloop", "galley", "brigantine", "junk", "galleon", "corsair", "ghost", "wargalleon", "manowar", "leviathan"] as const).forEach((art, i) => {
      const look = SHIP_LOOK[art];
      const sh = makeShip({ kind: look.kind, paint: look.paint, sail: look.sail, trim: look.trim ?? "#e0b04a", seed: 900 + i, ghostly: look.ghostly, strakes: look.strakes, dread: look.dread, ensign: look.ensign }, { crew: 2 });
      sh.group.scale.setScalar(look.scale);
      sh.group.position.set(lay(4) + (i - 5.5) * lay(10), 0, lay(72));
      sh.group.rotation.y = -0.35;
      disposables.push(sh);
    });
  }
  // art review: ?scaffold=<building> shows its construction site (demo mode)
  if (!game && params.get("scaffold")) {
    const kind = params.get("scaffold")!;
    const sc = kind === "harbor" ? scaffoldFor("harbor", HARBOUR_SCAFFOLD) : kind in SCAFFOLD_AT && kind !== "port" ? scaffoldAt(placeAt(kind, kind as Placement["kind"], CLASSIC[kind as keyof typeof CLASSIC] as { x: number; z: number })) : null;
    if (sc) sc.visible = true;
  }

  // selection ring under the selected building / ship
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#f3d47a", transparent: true, opacity: 0.85, depthWrite: false }));
  ring.renderOrder = 4;
  ring.visible = false;
  scene.add(ring);
  disposables.push(ring.geometry, ring.material as THREE.Material);
  /** Rings for the fixed things; placed buildings ring their footprint (see `ringFor`). */
  const RING: Record<string, { x: number; z: number; r: number }> = {
    "b:harbor": { x: PIER_X, z: lay(27), r: 5.5 },
    "i:fort": { x: SITES.islet.x, z: SITES.islet.z, r: 3.8 },
  };
  const ringFor = (sel: string) => {
    if (RING[sel]) return RING[sel]!;
    for (const n of nodes.values())
      if (tagOf(n.placement) === sel) {
        const { w, d } = dims(n.placement.kind, n.placement.rot);
        return { ...centreOf(n.placement), r: Math.max(w, d) * CELL * 0.6 };
      }
    return null;
  };

  let view: IslandView | null = null;
  let tod: TimeOfDay = "day";
  let todFrom = LIGHTS.day;
  let todTo = LIGHTS.day;
  let todT = 1;
  const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t);
  const applyLight = (t: number) => {
    const a = todFrom;
    const b = todTo;
    sun.color.copy(mix(a.sun, b.sun, t));
    sun.intensity = THREE.MathUtils.lerp(a.sunI, b.sunI, t);
    sun.position.copy(a.sunDir.clone().lerp(b.sunDir, t).normalize().multiplyScalar(140).add(sunTarget));
    hemi.color.copy(mix(a.sky, b.sky, t));
    hemi.groundColor.copy(mix(a.ground, b.ground, t));
    hemi.intensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, t);
    if (scene.background instanceof THREE.Color) scene.background.copy(mix(a.bg, b.bg, t));
    const u = water.material.uniforms;
    (u.uShallow!.value as THREE.Color).copy(mix(a.shallow, b.shallow, t));
    (u.uMid!.value as THREE.Color).copy(mix(a.mid, b.mid, t));
    (u.uDeep!.value as THREE.Color).copy(mix(a.deep, b.deep, t));
    (u.uHaze!.value as THREE.Color).copy(mix(a.haze, b.haze, t));
    (u.uSunDir!.value as THREE.Vector3).copy(a.sunDir.clone().lerp(b.sunDir, t).normalize());
    glow.value = THREE.MathUtils.lerp(a.glow, b.glow, t);
    // faint bloom by day keeps the sea's look; lamps bloom at dusk and night
    post.setBloom(0.3 + glow.value * 0.27);
  };

  const setView = (v: IslandView) => {
    view = v;
    if (v.timeOfDay !== tod) {
      todFrom = LIGHTS[tod];
      todTo = LIGHTS[v.timeOfDay];
      tod = v.timeOfDay;
      todT = 0;
    }
    if (!game) return;
    // ships: add new, rebuild changed (class / tier / berth), drop sold or retired
    const seen = new Set<string>();
    for (const s of v.ships) {
      seen.add(s.id);
      const key = `${s.art}:${s.tier}:${s.berth}:${portKey(s.berth)}`;
      const cur = playerShips.get(s.id);
      if (cur && cur.key === key) continue;
      cur?.dispose();
      playerShips.set(s.id, addPlayerShip(s));
    }
    for (const [id, ps] of playerShips)
      if (!seen.has(id)) {
        ps.dispose();
        playerShips.delete(id);
      }
    // placed buildings, ports and decorations (an island saved before free placement brings its classic town)
    const levels = v.buildings as Record<string, number>;
    syncNodes(v.layout ?? classicLayout(levels, levels.harbor ?? 1, levels.captains_house ?? 1), levels);
    for (const n of nodes.values()) {
      if (v.shipBuild) n.slipDust?.play();
      else n.slipDust?.pause();
    }
    // the old harbour: in ruins until restored; the walkers come once the Captain's House stands
    showSite("harbor", (v.buildings.harbor ?? 1) >= 1);
    showSite("ruins", (v.buildings.harbor ?? 1) < 1);
    showSite("town1", (v.buildings.captains_house ?? 1) >= 1);
    const homes = (v.layout ?? []).filter((p) => p.kind === "house").length;
    walkersOut = Math.min(walkers.length, (v.buildings.captains_house ?? 1) >= 1 ? 1 + homes : 0);
    walkers.forEach((w, i) => (w.p.root.visible = i < walkersOut));
    // construction scaffolds: the old harbour being restored, or the placement being built or upgraded
    const c = v.construction;
    let sc: THREE.Object3D | null = null;
    if (c) {
      const id = c.building === "harbor" ? (c.toLevel && c.toLevel > 1 ? `port${c.toLevel}` : null) : c.building;
      const p = id ? nodes.get(id)?.placement : undefined;
      sc = c.building === "harbor" && !id ? scaffoldFor("harbor", HARBOUR_SCAFFOLD) : p ? scaffoldAt(p) : null;
    }
    activeScaffold = sc;
    for (const s of scaffolds.values()) s.visible = s === sc;
    for (const s of scaffolds.values()) {
      const dust = s.userData.dust as { play(): void; pause(): void };
      if (s.visible) dust.play();
      else dust.pause();
    }
    setGhost(v.placing ?? null);
  };

  const updateShips = (now: number, t: number) => {
    if (!view) return;
    const tmp = new THREE.Vector3();
    for (const s of view.ships) {
      const ps = playerShips.get(s.id);
      if (!ps) continue;
      const v = s.voyage;
      const loot = v !== null && now >= v.endsAt;
      let docked = true;
      let visible = true;
      if (v && !loot) {
        const len = Math.min(SAIL_MS, (v.endsAt - v.startedAt) / 3);
        const out = (now - v.startedAt) / len;
        const back = (now - (v.endsAt - len)) / len;
        if (out < 1 || back > 0) {
          // ease-in on the way out / ease-out on the way home, so the bay part of the trip is slow and visible
          const u = out < 1 ? Math.max(0, out) ** 2.2 : (1 - Math.min(1, back)) ** 2.2;
          ps.route.getPointAt(Math.min(1, Math.max(0, u)), tmp);
          ps.root.position.set(tmp.x, Math.sin(t * 1.1) * 0.08, tmp.z);
          const tan = ps.route.getTangentAt(Math.min(1, Math.max(0, u)));
          if (out >= 1) tan.negate();
          ps.root.rotation.set(0, Math.atan2(-tan.z, tan.x), Math.sin(t * 0.6) * 0.03, "YXZ");
          docked = false;
        } else visible = false;
      }
      if (docked) {
        ps.root.position.set(ps.berth.x, Math.sin(t * 0.9 + s.berth * 1.7) * 0.06, ps.berth.z);
        ps.root.rotation.set(Math.sin(t * 0.7 + s.berth) * 0.015, -Math.PI / 2 + ps.yaw, 0, "YXZ");
      }
      ps.root.visible = visible;
      ps.furled.visible = docked;
      ps.sailing.visible = !docked;
      if (ps.spray) {
        if (docked || !visible) ps.spray.pause();
        else ps.spray.play();
      }
      ps.chest.visible = loot;
      if (loot) {
        ps.chest.position.set(0, 6.5 + Math.sin(t * 2.2) * 0.25, 0);
        ps.chest.rotation.y = t * 0.8;
        ps.sparkle?.play();
      } else ps.sparkle?.pause();
    }
    // selection ring
    const sel = view.selected;
    let spot: { x: number; z: number; r: number } | null = null;
    if (sel?.startsWith("s:")) {
      const ps = playerShips.get(sel.slice(2));
      if (ps?.root.visible) spot = { x: ps.root.position.x, z: ps.root.position.z, r: 5.5 };
    } else if (sel) spot = ringFor(sel);
    ring.visible = !!spot;
    if (spot) {
      const pulse = 1 + Math.sin(t * 3) * 0.04;
      ring.position.set(spot.x, Math.max(0.12, height(spot.x, spot.z) + 0.12), spot.z);
      ring.scale.setScalar(spot.r * pulse);
    }
  };

  // ---- post-processing, controls, picking, loop ------------------------------------------------------------
  const post = createPost(renderer, scene, camera, q);
  // development aid: ?debug exposes the player ships for inspection from the console / tests
  if (process.env.NODE_ENV !== "production" && params.has("debug")) (window as unknown as Record<string, unknown>).__island3d = { playerShips, getView: () => view, camera, whales, pods, controls: () => controls, cam: (s: typeof cine) => (cine = s) };

  const controls = new MapControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = false;
  controls.minDistance = 18;
  controls.maxDistance = lay(158);
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.15;
  controls.addEventListener("change", () => {
    // room to pan out to the whales and fishing boats offshore
    controls.target.x = THREE.MathUtils.clamp(controls.target.x, lay(-84), lay(96));
    controls.target.z = THREE.MathUtils.clamp(controls.target.z, lay(-79), lay(79));
    controls.target.y = 0;
  });
  controls.update();
  const interactive = opts.interactive !== false;
  if (!interactive) controls.disconnect();

  const raycaster = new THREE.Raycaster();
  let downAt: { x: number; y: number } | null = null;
  const onDown = (e: PointerEvent) => (downAt = { x: e.clientX, y: e.clientY });
  /** The grid cell under the pointer (the ground, or the seabed under the water). */
  const cellUnder = (e: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hit = raycaster.intersectObject(terrain.mesh)[0];
    return hit ? cellAt(hit.point.x, hit.point.z) : null;
  };
  let hoverCell = "";
  const onMove = (e: PointerEvent) => {
    if (!view?.placing || !opts.onCell || e.pointerType !== "mouse" || e.buttons) return;
    const cell = cellUnder(e);
    if (!cell || `${cell.c},${cell.r}` === hoverCell) return;
    hoverCell = `${cell.c},${cell.r}`;
    opts.onCell(cell.c, cell.r, false);
  };
  const onUp = (e: PointerEvent) => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
    downAt = null;
    if (view?.placing && opts.onCell) {
      const cell = cellUnder(e);
      if (cell) opts.onCell(cell.c, cell.r, true);
      return;
    }
    if (!opts.onSelect) return;
    const rect = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hit = raycaster.intersectObjects(pickables, true).find((h) => shown(h.object) && typeof h.object.userData.target === "string");
    opts.onSelect(hit ? (hit.object.userData.target as string) : null);
  };
  if (interactive) {
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("pointermove", onMove);
  } else renderer.domElement.style.pointerEvents = "none";

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    post.setSize(w, h);
    viewW = w;
    viewH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const governor = params.has("fixed")
    ? null
    : new FrameGovernor(pixelRatio, (ratio) => {
        pixelRatio = ratio;
        renderer.setPixelRatio(ratio);
        resize();
      });
  const lanePos = new THREE.Vector3();
  const laneDir = new THREE.Vector3();
  const clock = new THREE.Clock();
  // ?t=seconds starts the ambient clock later; with ?freeze it stays there (art review screenshots)
  const t0 = Number(params.get("t")) || 0;
  const freeze = params.has("freeze");
  let raf = 0;
  let paused = false;
  let readySent = false;
  let drawEvery = 1;
  let frameNo = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, clock.getDelta());
    const t = freeze ? t0 : clock.elapsedTime + t0;
    time.value = t;
    water.material.uniforms.uTime!.value = t;
    if (todT < 1) {
      todT = Math.min(1, todT + dt / 1.2);
      applyLight(smoothstep01(todT));
    }
    moored.forEach((m, i) => {
      m.group.position.y = Math.sin(t * 0.9 + i * 1.7) * 0.06;
      m.group.rotation.x = Math.sin(t * 0.7 + i * 1.7) * 0.015;
    });
    for (const s of sailing) {
      const u = (((s.start + t * s.speed) % 1) + 1) % 1;
      s.lane.getPointAt(u, lanePos);
      s.lane.getTangentAt(u, laneDir).multiplyScalar(Math.sign(s.speed));
      s.ship.group.position.set(lanePos.x, Math.sin(t * 1.1 + s.start * 9) * 0.08, lanePos.z);
      s.ship.group.rotation.set(0.05 + Math.sin(t * 0.8 + s.start * 9) * 0.025, Math.atan2(-laneDir.z, laneDir.x), Math.sin(t * 0.6 + s.start * 5) * 0.02, "YXZ");
    }
    if (game) updateShips(Date.now(), t);
    for (const w of whales) w.update(t);
    for (const pd of pods) pd.update(t);
    for (const f of fishing) {
      f.root.position.y = Math.sin(t * 1.1 + f.phase) * 0.07;
      f.root.rotation.set(Math.sin(t * 0.9 + f.phase) * 0.03, f.ry + Math.sin(t * 0.05 + f.phase) * 0.25, Math.sin(t * 0.7 + f.phase) * 0.02, "YXZ");
      f.flock.update(t);
    }
    crowd.update(dt);
    for (const { agent, p } of walkers) {
      const v = agent.vehicle;
      const x = v.position.x;
      const z = v.position.z;
      p.root.position.set(x, height(x, z), z);
      const speed = v.getSpeed();
      if (speed > 0.05) p.root.rotation.y = Math.atan2(v.velocity.x, v.velocity.z);
      animatePirate(p, t, speed > 0.25 ? "walk" : "idle");
    }
    for (const { p, mode } of pirates) if (mode !== "walk") animatePirate(p, t, mode);
    for (const sc of scaffolds.values()) if (sc.visible) (sc.userData.animate as ((t: number) => void) | undefined)?.(t);
    for (const n of nodes.values()) n.tick?.(t);
    if (t >= nextShot && cannon) {
      const guns = [...nodes.values()].flatMap((n) => n.muzzles ?? []);
      if (guns.length) {
        const gun = guns[shotIndex++ % guns.length]!;
        cannon(gun.at, gun.dir);
        const land = gun.at.clone().add(new THREE.Vector3(gun.dir.x, 0, gun.dir.z).multiplyScalar(20 + (shotIndex % 2) * 3));
        if (height(land.x, land.z) < -0.3) pendingSplash = { at: t + 0.9, go: () => cannonSplash(new THREE.Vector3(land.x, 0.1, land.z)) };
      }
      nextShot = t + 6;
    }
    if (pendingSplash && t >= pendingSplash.at) {
      pendingSplash.go();
      pendingSplash = null;
    }
    vfx.update(dt);
    governor?.tick(dt);
    if (panGoal) {
      const step = panGoal.clone().sub(controls.target).setY(0);
      if (step.length() < 0.05) panGoal = null;
      else {
        step.multiplyScalar(Math.min(1, dt * 3.5));
        controls.target.add(step);
        camera.position.add(step);
      }
    }
    opts.onFrame?.(t, dt);
    if (cine) {
      camera.position.set(...cine.position);
      camera.lookAt(...cine.target);
    } else controls.update();
    water.follow(camera.position.x, camera.position.z);
    // the construction countdown follows its scaffold on screen (hidden when it is off screen or behind the camera)
    if (tag) {
      const sc = activeScaffold;
      let shown = false;
      if (sc?.visible) {
        tagAt.set(0, sc.userData.tagY as number, 0);
        sc.localToWorld(tagAt).project(camera);
        if (tagAt.z < 1 && Math.abs(tagAt.x) < 1.05 && Math.abs(tagAt.y) < 1.05) {
          tag.style.transform = `translate(${(((tagAt.x + 1) / 2) * viewW).toFixed(1)}px, ${(((1 - tagAt.y) / 2) * viewH).toFixed(1)}px) translate(-50%, -100%)`;
          shown = true;
        }
      }
      tag.style.visibility = shown ? "visible" : "hidden";
    }
    frameNo++;
    if (drawEvery <= 1 || frameNo % drawEvery === 0 || !readySent) post.render(dt);
    if (!readySent) {
      readySent = true;
      opts.onReady?.();
    }
  };
  frame();

  return {
    setView,
    setTag: (el) => {
      tag = el;
    },
    setSky: (sky) => {
      if (scene.background instanceof THREE.Texture) scene.background.dispose();
      if (!sky) {
        scene.background = new THREE.Color(LIGHTS[tod].bg);
        return;
      }
      // an equirectangular strip: zenith at the top, the horizon across the middle, so the gradient follows the camera
      const c = document.createElement("canvas");
      c.width = 16;
      c.height = 512;
      const g = c.getContext("2d")!;
      const grad = g.createLinearGradient(0, 0, 0, c.height);
      grad.addColorStop(0, sky.zenith);
      grad.addColorStop(0.3, sky.zenith);
      grad.addColorStop(0.47, sky.glow ?? sky.horizon);
      grad.addColorStop(0.5, sky.horizon);
      grad.addColorStop(0.503, sky.sea ?? sky.horizon);
      grad.addColorStop(1, sky.sea ?? sky.horizon);
      g.fillStyle = grad;
      g.fillRect(0, 0, c.width, c.height);
      const tex = new THREE.CanvasTexture(c);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      scene.background = tex;
    },
    setCamera: (shot) => {
      cine = shot;
      panGoal = null;
      const fov = shot?.fov ?? 30;
      if (camera.fov !== fov) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
      if (!shot) {
        controls.target.copy(target);
        camera.position.copy(target).add(offset);
      }
    },
    setSeaStyle: (style) => {
      water.material.uniforms.uOcean!.value = style === "ocean" ? 1 : 0;
    },
    setViewDistance: (far, haze) => {
      camera.far = far;
      camera.updateProjectionMatrix();
      scene.fog = haze ? new THREE.Fog(haze.color, haze.near, haze.far) : null;
    },
    stage: () => {
      if (!stageRoot) {
        stageRoot = new THREE.Group();
        scene.add(stageRoot);
      }
      const root = stageRoot;
      return {
        root,
        vfx,
        traffic: () =>
          trafficShips.map((b) => {
            b.group.updateWorldMatrix(true, false);
            b.group.matrixWorld.decompose(trafficAt, trafficQuat, trafficScale);
            trafficDir.set(1, 0, 0).applyQuaternion(trafficQuat);
            const len = b.length * trafficScale.x;
            return { x: trafficAt.x, z: trafficAt.z, heading: Math.atan2(-trafficDir.z, trafficDir.x), half: len / 2, beam: len * 0.16 };
          }),
        ship: (look, o = {}) => {
          const l = typeof look === "string" ? SHIP_LOOK[look] : null;
          const spec = l ? { kind: l.kind, paint: l.paint, sail: l.sail, trim: l.trim ?? "#e0b04a", seed: 950 + root.children.length * 7, ghostly: l.ghostly, strakes: l.strakes, dread: l.dread, ensign: l.ensign } : (look as ShipSpec);
          const s = makeShip(spec, { ...o, parent: root });
          if (l) s.group.scale.setScalar(l.scale);
          disposables.push(s);
          return s;
        },
      };
    },
    setDrawEvery: (n) => {
      drawEvery = Math.max(1, Math.round(n));
    },
    setPaused: (p) => {
      if (p === paused) return;
      paused = p;
      if (p) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else {
        // the ambient clock skips the pause (ships at sea carry on from where they were)
        clock.oldTime = performance.now();
        frame();
      }
    },
    zoomStep: (dir) => {
      const d = camera.position.distanceTo(controls.target);
      const next = THREE.MathUtils.clamp(d * (dir > 0 ? 0.78 : 1.28), controls.minDistance, controls.maxDistance);
      camera.position.sub(controls.target).setLength(next).add(controls.target);
      controls.update();
    },
    dispose: () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      controls.dispose();
      for (const ps of playerShips.values()) ps.dispose();
      post.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      // (our own letting go is not a loss to report)
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      // give the GPU its context back now, not when the page is collected: a browser allows only a few live WebGL
      // contexts, and reloads and route changes must not pile them up
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
