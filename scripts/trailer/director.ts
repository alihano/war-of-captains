// The trailer's director. Every video frame: pick the shot,
// set the island's state (buildings, ships, time of day), the camera and the captions for that instant. Time comes
// from Playwright's fake clock, so every frame is exact.
// Three cuts (?cut=…): "battle" (38 s, the default: a sea battle after the fleet sails, see battle.ts), "classic" (the
// original 32 s) and "action": the battle cut's timeline and score, every long
// shot broken into quick ones — each building from its own side, low passes over the water, a flash on every cut.
// Everything from the fleet's departure on comes the battle's length later in the battle and action cuts.
import * as THREE from "three";
import { mountIsland3D } from "../../src/components/game3d/scene";
import { CLASSIC as SITE_OF, classicLayout } from "../../src/components/game3d/island-map";
import { lay } from "../../src/components/game3d/terrain";
import { SEA_HAZE } from "../../src/components/game3d/water";
import { BATTLE_LENGTH, BLAST, stageBattle } from "./battle";

type V3 = [number, number, number];
type Tod = "day" | "sunset" | "night";
type Art = "dinghy" | "sloop" | "brigantine" | "galleon" | "ghost" | "manowar";
interface Cam {
  position: V3;
  target: V3;
  fov?: number;
}
interface ShipSpec {
  art: Art;
  berth: number;
  /** Voyage start / end, in seconds from the shot's first frame. */
  voyage?: [number, number];
}
interface Shot {
  name: string;
  start: number;
  end: number;
  tod: Tod;
  /** A shot of the sea battle (battle time = video time − BATTLE_AT). */
  battle?: boolean;
  /** A sky of its own instead of the time of day's. */
  sky?: (typeof SKY)[Tod];
  /** Real seconds the scene runs before the first frame (lights blend, scaffolds settle). */
  preroll: number;
  island: (local: number) => { levels: Record<string, number>; ports: number; islandLevel: number; building?: string; ships?: ShipSpec[] };
  cam: (u: number, local: number) => Cam;
}

/** Sky gradients and a light colour grade per time of day. */
const SKY: Record<Tod, { zenith: string; horizon: string; glow: string; sea: string }> = {
  // (below the horizon: the far water's haze, so the sea runs on to the horizon)
  day: { zenith: "#2a7fd4", glow: "#e2f5ff", horizon: "#a9dcf5", sea: SEA_HAZE.day },
  sunset: { zenith: "#203f74", glow: "#ffd08f", horizon: "#ff9257", sea: SEA_HAZE.sunset },
  night: { zenith: "#020816", glow: "#21437a", horizon: "#0f2747", sea: SEA_HAZE.night },
};
const GRADE: Record<Tod, string> = {
  day: "saturate(1.12) contrast(1.06) brightness(1.02)",
  sunset: "saturate(1.16) contrast(1.08) brightness(1.04)",
  night: "saturate(1.3) contrast(1.1) brightness(1.6)",
};

const FPS = 30;
const W = 1920;
const H = 1080;
const CUT_PARAM = new URLSearchParams(location.search).get("cut");
const CUT = CUT_PARAM === "classic" ? "classic" : CUT_PARAM === "action" ? "action" : "battle";
/** When the battle starts: as the classic cut leaves the fleet (18 s), whose later shots come `GAP` later. */
const BATTLE_AT = 18;
const GAP = CUT !== "classic" ? BATTLE_LENGTH : 0;
const later = (t: number) => (t >= BATTLE_AT ? t + GAP : t);

// ---------------------------------------------------------------------------------------------- helpers
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const easeInOut = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
const easeOutBack = (t: number) => {
  const x = clamp01(t);
  const c = 1.9;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};
const easeOut = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const v = (x: number, y: number, z: number): V3 => [lay(x), y, lay(z)];
/** A camera move through key poses (Catmull-Rom), eased. */
function move(keys: Cam[], easing: (t: number) => number = easeInOut) {
  const pos = new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(...k.position)), false, "centripetal");
  const tgt = new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(...k.target)), false, "centripetal");
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  return (u: number): Cam => {
    const e = easing(u);
    pos.getPoint(e, p);
    tgt.getPoint(e, t);
    const f = keys.length > 1 ? keys[0]!.fov! + (keys[keys.length - 1]!.fov! - keys[0]!.fov!) * e : keys[0]!.fov;
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fov: f };
  };
}
/** Orbit round a point: angle a (radians, 0 = from the south), radius, height. */
const orbit = (c: V3, a: number, r: number, h: number, fov = 32): Cam => ({ position: [c[0] + Math.sin(a) * r, h, c[2] + Math.cos(a) * r], target: c, fov });

// ---------------------------------------------------------------------------------------------- the island
const FULL = { captains_house: 8, harbor: 3, shipyard: 6, vault: 6, fishery: 5, lumber_camp: 5, training_grounds: 5, marketplace: 1, tavern: 1 };
const full = (ships: ShipSpec[] = []) => ({ levels: FULL, ports: 3, islandLevel: 8, ships });
const DOCKED: ShipSpec[] = [
  { art: "manowar", berth: 0 },
  { art: "galleon", berth: 1 },
  { art: "ghost", berth: 2 },
  { art: "brigantine", berth: 4 },
];
/** The build montage: the island goes up one building at a time. */
const MONTAGE: { levels: Record<string, number>; ports: number; islandLevel: number; building?: string; ships?: ShipSpec[] }[] = [
  { levels: { harbor: 1 }, ports: 1, islandLevel: 0, building: "captains_house" },
  { levels: { harbor: 1, captains_house: 1 }, ports: 1, islandLevel: 1, building: "lumber_camp", ships: [{ art: "sloop", berth: 0 }] },
  { levels: { harbor: 1, captains_house: 1, lumber_camp: 1 }, ports: 1, islandLevel: 1, building: "training_grounds", ships: [{ art: "sloop", berth: 0 }] },
  { levels: { harbor: 1, captains_house: 2, lumber_camp: 1, training_grounds: 1, fishery: 1 }, ports: 1, islandLevel: 2, building: "shipyard", ships: [{ art: "sloop", berth: 0 }] },
  { levels: { harbor: 2, captains_house: 2, lumber_camp: 1, training_grounds: 1, fishery: 1, shipyard: 1, marketplace: 1, tavern: 1 }, ports: 2, islandLevel: 2, building: "vault", ships: [{ art: "sloop", berth: 0 }, { art: "brigantine", berth: 1 }] },
  { ...full([{ art: "galleon", berth: 0 }, { art: "brigantine", berth: 1 }, { art: "sloop", berth: 2 }]) },
];

// ---------------------------------------------------------------------------------------------- the shots
let battle: ReturnType<typeof stageBattle> | null = null;
const CLASSIC: Shot[] = [
  {
    name: "approach",
    start: 0,
    end: 4,
    tod: "sunset",
    preroll: 2,
    island: () => full(DOCKED),
    cam: move([
      { position: v(62, 5, 128), target: v(26, 3, 30), fov: 34 },
      { position: v(40, 12, 92), target: v(14, 4, 12), fov: 32 },
    ]),
  },
  {
    name: "build",
    start: 4,
    end: 10,
    tod: "day",
    preroll: 2,
    island: (local) => MONTAGE[Math.min(MONTAGE.length - 1, Math.floor(local))]!,
    cam: (u) => orbit(v(4, 0, -3), -0.5 + 0.55 * easeInOut(u), lay(64), 46, 32),
  },
  {
    name: "train",
    start: 10,
    end: 12,
    tod: "day",
    preroll: 0.5,
    island: () => full(DOCKED),
    cam: move([
      { position: [lay(28) + 16, 15, lay(10) + 27], target: [lay(28), 1.5, lay(10)], fov: 30 },
      { position: [lay(28) + 11, 10, lay(10) + 19], target: [lay(28), 1.5, lay(10)], fov: 30 },
    ]),
  },
  {
    name: "fleet",
    start: 12,
    end: 18,
    tod: "day",
    preroll: 0.5,
    island: () =>
      full([
        { art: "manowar", berth: 0, voyage: [0.3, 18.3] },
        { art: "galleon", berth: 1, voyage: [0.9, 18.9] },
        { art: "ghost", berth: 2, voyage: [1.5, 19.5] },
        { art: "brigantine", berth: 3, voyage: [2.1, 20.1] },
        { art: "sloop", berth: 4, voyage: [2.7, 20.7] },
        { art: "dinghy", berth: 5, voyage: [3.3, 21.3] },
      ]),
    // from the west of the bay: the ships sail out left to right and away, never across the lens
    cam: move([
      { position: [-60, 11, 86], target: [2, 3, 44], fov: 32 },
      { position: [-62, 22, 104], target: [10, 2, 60], fov: 34 },
      { position: [-52, 38, 130], target: [18, 0, 78], fov: 36 },
    ]),
  },
  {
    name: "loot",
    start: 18,
    end: 22,
    tod: "day",
    preroll: 0.5,
    island: () =>
      full([
        { art: "manowar", berth: 0, voyage: [-15, 3] },
        { art: "galleon", berth: 1 },
      ]),
    // the Man-o'-War glides in from the right and docks; its chest of loot pops up over the deck (on the beat, 21 s)
    cam: move([
      { position: [-28, 10, 68], target: [4, 6, 44], fov: 30 },
      { position: [-21, 9, 60], target: [3, 6.5, 42], fov: 26 },
    ]),
  },
  {
    name: "night",
    start: 22,
    end: 26,
    tod: "night",
    preroll: 2,
    island: () => full(DOCKED),
    // from the bay: lantern-lit ships at the quay, the town's windows glowing behind
    cam: move([
      { position: [-14, 9, 92], target: [8, 5, 17], fov: 36 },
      { position: [20, 11, 90], target: [12, 5, 12], fov: 36 },
    ]),
  },
  {
    name: "finale",
    start: 26,
    end: 32,
    tod: "sunset",
    preroll: 2,
    island: () =>
      full([
        { art: "manowar", berth: 0, voyage: [0.5, 18.5] },
        { art: "galleon", berth: 1 },
        { art: "ghost", berth: 2, voyage: [1.2, 19.2] },
        { art: "brigantine", berth: 4 },
      ]),
    cam: move(
      [
        { position: v(78, 6, 64), target: v(34, 4, 12), fov: 34 },
        { position: v(56, 46, 110), target: v(10, 0, 4), fov: 32 },
        { position: v(30, 96, 150), target: v(4, 0, 0), fov: 32 },
      ],
      (t) => easeInOut(t),
    ),
  },
];
/** The sea battle: the pirate Galleon's broadside seen from astern, then from high up the Man-o'-War sinks the navy ship. */
const OPEN_SEA = { zenith: "#1f6fc8", glow: "#c4e8ff", horizon: "#8ccaf0", sea: SEA_HAZE.day };
const BATTLE: Shot[] = [
  {
    name: "broadside",
    start: BATTLE_AT,
    end: BATTLE_AT + 3,
    tod: "day",
    preroll: 0.5,
    battle: true,
    sky: OPEN_SEA,
    island: () => full(DOCKED),
    // astern, low over the wakes, between the Galleon (right) and the navy ship (left), keeping pace and pushing in
    cam: (u, local) => {
      const c = battle!.centre;
      const x = battle!.navyAt(local).x;
      const e = easeInOut(u);
      return { position: [x - 32 + 8 * e, 8 - 2 * e, c.z + lay(7)], target: [x + 5, 2.5, c.z + lay(6.5)], fov: 38 };
    },
  },
  {
    name: "blast",
    start: BATTLE_AT + 3,
    end: BATTLE_AT + 6,
    tod: "day",
    preroll: 0,
    battle: true,
    sky: OPEN_SEA,
    island: () => full(DOCKED),
    // high from the south-east, the island behind: the Man-o'-War fires over the burning navy ship; the blast shakes the lens
    cam: (u, local) => {
      const bt = 3 + local;
      const n = battle!.navyAt(bt);
      const e = easeInOut(u);
      const a = 0.95 - 0.2 * e;
      const r = 54 - 4 * e;
      const shake = bt > BLAST ? 0.6 * Math.exp(-(bt - BLAST) * 4) : 0;
      return {
        position: [n.x + Math.sin(a) * r + Math.sin(bt * 53) * shake, 28 - 3 * e + Math.sin(bt * 41 + 1) * shake, n.z + Math.cos(a) * r],
        target: [n.x - 2, 3, n.z - lay(3)],
        fov: 34,
      };
    },
  },
];
// ---------------------------------------------------------------------------------------------- the action cut
type CamFn = (u: number, local: number) => Cam;
/** A shot's camera made of quick cuts: [seconds, camera over 0…1] in turn (the island and its ships run on unbroken). */
function cuts(parts: [number, CamFn][]): CamFn {
  return (_u, local) => {
    let at = 0;
    for (let k = 0; k < parts.length; k++) {
      const [d, cam] = parts[k]!;
      if (local < at + d || k === parts.length - 1) return cam(clamp01((local - at) / d), local - at);
      at += d;
    }
    return parts[parts.length - 1]![1](1, local);
  };
}
/** A quick push on a building: from one side, a little closer and lower by the end of the second. */
const onSite =
  (site: { x: number; z: number }, a: number, r: number, h: number): CamFn =>
  (u) => {
    const e = easeOut(u);
    const ang = a + 0.22 * e;
    const rr = r * (1 - 0.2 * e);
    return { position: [site.x + Math.sin(ang) * rr, h - 4 * e, site.z + Math.cos(ang) * rr], target: [site.x, 2.2, site.z], fov: 34 - 3 * e };
  };
const BUILD_ORDER = ["captains_house", "lumber_camp", "training_grounds", "shipyard", "vault"] as const;
const BUILD_ANGLES = [-0.55, 0.75, -0.95, -0.85, -0.2];
const TG = SITE_OF.training_grounds;
const ACTION_SHOTS: Shot[] = CLASSIC.map((s): Shot => {
  switch (s.name) {
    case "approach":
      return {
        ...s,
        cam: cuts([
          // skimming in low over the sunset water, fast
          [2, move([{ position: v(118, 2.6, 178), target: v(26, 4, 26), fov: 42 }, { position: v(70, 3.4, 118), target: v(20, 4, 18), fov: 36 }], easeOut)],
          [2, move([{ position: v(44, 12, 96), target: v(14, 4, 12), fov: 33 }, { position: v(34, 10, 80), target: v(12, 4, 10), fov: 31 }])],
        ]),
      };
    case "build":
      return {
        ...s,
        cam: cuts([
          ...BUILD_ORDER.map((b, k): [number, CamFn] => [1, onSite(SITE_OF[b], BUILD_ANGLES[k]!, lay(26), 22)]),
          [1, (u) => orbit(v(4, 0, -3), -0.15 + 0.45 * easeOut(u), lay(70), 54 - 8 * easeOut(u), 32)],
        ]),
      };
    case "train":
      return {
        ...s,
        cam: cuts([
          [1, move([{ position: [TG.x + 18, 15, TG.z + 26], target: [TG.x, 1.5, TG.z], fov: 30 }, { position: [TG.x + 12, 10, TG.z + 18], target: [TG.x, 1.5, TG.z], fov: 28 }], easeOut)],
          [1, move([{ position: [TG.x - 16, 9, TG.z + 17], target: [TG.x, 1.6, TG.z], fov: 30 }, { position: [TG.x - 10, 6.5, TG.z + 11], target: [TG.x, 1.6, TG.z], fov: 28 }], easeOut)],
        ]),
      };
    case "fleet":
      return {
        ...s,
        cam: cuts([
          // low on the water at the bay's mouth as the first ships come out
          [2, move([{ position: [46, 3.2, 74], target: [6, 4, 50], fov: 34 }, { position: [40, 3.6, 82], target: [10, 4, 60], fov: 32 }], easeOut)],
          [2, move([{ position: [-60, 11, 86], target: [2, 3, 44], fov: 32 }, { position: [-62, 22, 104], target: [10, 2, 60], fov: 34 }])],
          // and up high as the fleet stands out to sea
          [2, move([{ position: [-52, 30, 124], target: [16, 0, 74], fov: 36 }, { position: [-40, 62, 156], target: [20, 0, 92], fov: 38 }], easeOut)],
        ]),
      };
    case "night":
      return {
        ...s,
        cam: cuts([
          [2, move([{ position: [-14, 9, 92], target: [8, 5, 17], fov: 36 }, { position: [4, 10, 90], target: [10, 5, 15], fov: 35 }])],
          // low across the dark water, the lanterns sliding past
          [2, move([{ position: [-26, 5.5, 84], target: [6, 4, 30], fov: 34 }, { position: [14, 6, 82], target: [12, 4, 28], fov: 32 }], easeOut)],
        ]),
      };
    default:
      return s;
  }
});
const ACTION_BATTLE: Shot[] = [
  { ...BATTLE[0]!, end: BATTLE_AT + 1.5 },
  {
    ...BATTLE[0]!,
    name: "pass",
    start: BATTLE_AT + 1.5,
    end: BATTLE_AT + 3,
    preroll: 0,
    // low along the navy ship's side as she takes the Galleon's broadside, sweeping forward
    cam: (u, local) => {
      const n = battle!.navyAt(1.5 + local);
      const e = easeInOut(u);
      return { position: [n.x - 20 + 22 * e, 4.2, n.z - lay(5.5)], target: [n.x + 2, 3, n.z], fov: 40 - 4 * e };
    },
  },
  BATTLE[1]!,
];
/** Every cut of the action cut flashes (all on the beat). */
const ACTION_FLASHES = [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, BATTLE_AT, BATTLE_AT + 1.5, BATTLE_AT + 3, BATTLE_AT + BLAST, later(18), later(21), later(22), later(24), later(26)];

const SHOTS: Shot[] =
  CUT === "action"
    ? [
        ...ACTION_SHOTS.filter((s) => s.start < BATTLE_AT),
        ...ACTION_BATTLE,
        ...ACTION_SHOTS.filter((s) => s.start >= BATTLE_AT).map((s) => ({ ...s, start: later(s.start), end: later(s.end) })),
      ]
    : [
        ...CLASSIC.filter((s) => s.start < BATTLE_AT),
        ...(GAP ? BATTLE : []),
        ...CLASSIC.filter((s) => s.start >= BATTLE_AT).map((s) => ({ ...s, start: later(s.start), end: later(s.end) })),
      ];
export const DURATION = SHOTS[SHOTS.length - 1]!.end;

// ---------------------------------------------------------------------------------------------- captions
interface Caption {
  at: number;
  until: number;
  main: string;
  sub?: string;
}
// each caption has faded out (0.25 s) before the next cut
const CAPTIONS: Caption[] = [
  { at: 4.15, until: 9.7, main: "BUILD YOUR ISLAND" },
  ...(CUT === "action"
    ? [
        // the game: three kinds of pirate, twelve ships, the Sea Battle
        { at: 10.1, until: 11.7, main: "TRAIN YOUR CREW", sub: "Deckhands, Able Seamen and Veterans" },
        { at: 12.6, until: 17.7, main: "COMMAND YOUR FLEET", sub: "Twelve ships, from the Dinghy to the Black Leviathan" },
        { at: BATTLE_AT + 0.15, until: BATTLE_AT + 2.7, main: "RULE THE SEAS" },
      ]
    : [
        { at: 10.1, until: 11.7, main: "TRAIN YOUR CREW" },
        { at: 12.6, until: 17.7, main: "COMMAND YOUR FLEET", sub: "Six ships, from the Dinghy to the Royal Man-o'-War" },
        // in the game, navy patrols are a hazard of the voyages (they cost crew): the caption promises no more than that
        ...(GAP ? [{ at: BATTLE_AT + 0.15, until: BATTLE_AT + 2.7, main: "BRAVE THE NAVY" }] : []),
      ]),
  { at: later(21.0), until: later(21.7), main: "BRING THE LOOT HOME" },
  { at: later(22.25), until: later(23.75), main: "JOIN A CLAN" },
  { at: later(24.05), until: later(25.65), main: "CLIMB THE LEADERBOARD" },
];
/** Cuts get a quick white flash; the montage flashes on every new building; so does the navy ship's blast. */
const FLASHES = CUT === "action" ? ACTION_FLASHES : [...[4, 5, 6, 7, 8, 9, 10, 12, 18, 21, 26].map(later), ...(GAP ? [BATTLE_AT, BATTLE_AT + 3, BATTLE_AT + BLAST] : [])];
const LOGO = { at: 2.0, out: 3.7 };
/** The loot pop: the chest bursts out as the Man-o'-War docks. */
const LOOT = { at: later(21.0), out: later(21.8) };
const COINS = Array.from({ length: 16 }, (_, i) => {
  const a = -Math.PI / 2 + (i / 16 - 0.5) * 2.6 + Math.sin(i * 7.3) * 0.12;
  const sp = 900 + ((i * 37) % 7) * 110;
  return { vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, spin: 6 + (i % 5) * 2.2, size: 0.7 + ((i * 13) % 5) * 0.12, delay: (i % 4) * 0.03 };
});
// (music: 120 bpm — cuts, the logo, the chest and the end card land on beats)
const END = { at: later(28.5) };

const $ = (id: string) => document.getElementById(id)!;

function overlay(t: number) {
  // captions: pop in with an overshoot, settle, fade out
  const cap = CAPTIONS.find((c) => t >= c.at - 0.001 && t < c.until + 0.25);
  const capEl = $("cap");
  if (cap) {
    if (capEl.dataset.main !== cap.main) {
      capEl.dataset.main = cap.main;
      for (const el of capEl.querySelectorAll<HTMLElement>(".main")) el.textContent = cap.main;
      for (const el of capEl.querySelectorAll<HTMLElement>(".sub")) el.textContent = cap.sub ?? "";
    }
    const k = t - cap.at;
    const out = clamp01((t - cap.until) / 0.25);
    const s = (0.55 + 0.45 * easeOutBack(k / 0.32)) * (1 - 0.08 * out) * (1 + 0.012 * k);
    capEl.style.opacity = String(clamp01(k / 0.08) * (1 - out));
    capEl.style.transform = `translate(-50%, -50%) scale(${s.toFixed(4)}) rotate(${(-1.5 + 1.5 * easeOut(k / 0.3)).toFixed(3)}deg)`;
    const sub = capEl.querySelector<HTMLElement>(".subwrap")!;
    sub.style.opacity = String(clamp01((k - 0.25) / 0.25));
    sub.style.transform = `translateY(${(14 * (1 - easeOut((k - 0.25) / 0.35))).toFixed(2)}px)`;
  } else capEl.style.opacity = "0";

  // flash at cuts
  const f = FLASHES.map((x) => t - x).filter((d) => d >= 0 && d < 0.2)[0];
  $("flash").style.opacity = f === undefined ? "0" : String((0.55 * (1 - f / 0.2)).toFixed(3));

  // opening logo
  const lg = $("logo");
  if (t >= LOGO.at && t < LOGO.out + 0.35) {
    const k = t - LOGO.at;
    const out = clamp01((t - LOGO.out) / 0.3);
    lg.style.opacity = String(clamp01(k / 0.06) * (1 - out));
    lg.style.transform = `translate(-50%, -50%) scale(${((0.4 + 0.6 * easeOutBack(k / 0.38)) * (1 + 0.035 * k) * (1 + 0.15 * out)).toFixed(4)})`;
    $("logoShade").style.opacity = String((0.55 * clamp01(k / 0.2) * (1 - out)).toFixed(3));
  } else {
    lg.style.opacity = "0";
    $("logoShade").style.opacity = "0";
  }

  // loot pop
  const lt = $("loot");
  const lk = t - LOOT.at;
  if (lk >= 0 && t < LOOT.out + 0.25) {
    const out = clamp01((t - LOOT.out) / 0.2);
    lt.style.opacity = String(clamp01(lk / 0.05) * (1 - out));
    $("lootChest").style.transform = `scale(${((0.25 + 0.75 * easeOutBack(lk / 0.32)) * (1 - 0.25 * out)).toFixed(4)}) rotate(${(6 * (1 - easeOut(lk / 0.4))).toFixed(2)}deg)`;
    $("lootGlow").style.transform = `scale(${(0.5 + 0.6 * easeOut(lk / 0.4)).toFixed(3)})`;
    $("lootRays").style.transform = `rotate(${(lk * 40).toFixed(2)}deg) scale(${(0.6 + 0.5 * easeOut(lk / 0.4)).toFixed(3)})`;
    const coins = $("coins");
    if (!coins.childElementCount) for (let i = 0; i < COINS.length; i++) coins.appendChild(Object.assign(document.createElement("div"), { className: "coin" }));
    COINS.forEach((c, i) => {
      const k = Math.max(0, lk - c.delay);
      const x = c.vx * k;
      const y = -80 + c.vy * k + 1700 * k * k;
      const el = coins.children[i] as HTMLElement;
      el.style.opacity = k > 0 ? "1" : "0";
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(c.size * Math.abs(Math.cos(c.spin * k)) + 0.08).toFixed(3)}, ${c.size.toFixed(3)})`;
    });
  } else lt.style.opacity = "0";

  // end card
  const e = t - END.at;
  const end = $("end");
  if (e >= 0) {
    end.style.opacity = String(clamp01(e / 0.35));
    const el = $("endLogo");
    el.style.transform = `scale(${((0.6 + 0.4 * easeOutBack((e - 0.2) / 0.45)) * (1 + 0.02 * e)).toFixed(4)})`;
    el.style.opacity = String(clamp01((e - 0.2) / 0.12));
    $("rays").style.transform = `translate(-50%, -50%) rotate(${(e * 9).toFixed(2)}deg)`;
    $("rays").style.opacity = String(clamp01((e - 0.3) / 0.6) * 0.8);
    for (const [id, at] of [["url", 1.15], ["small", 1.45]] as const) {
      const x = $(id);
      x.style.opacity = String(clamp01((e - at) / 0.25));
      x.style.transform = `translateY(${(18 * (1 - easeOut((e - at) / 0.35))).toFixed(2)}px)`;
    }
  } else end.style.opacity = "0";
}

// ---------------------------------------------------------------------------------------------- the loot chest
/** A trailer-only treasure chest in the game's low-poly style: planked body, brass bands, open domed lid, heaped gold. */
function chestModel() {
  const g = new THREE.Group();
  const flat = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.7, ...extra });
  const wood = [flat("#7b4a25"), flat("#6c3f1f"), flat("#86542b")];
  const brass = flat("#e0a93a", { metalness: 0.55, roughness: 0.32 });
  const gold = flat("#ffd34d", { metalness: 0.6, roughness: 0.25, emissive: "#7a4a00", emissiveIntensity: 0.35 });
  const [BW, BH, BD] = [1.0, 0.56, 0.66];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(BW, BH / 3 - 0.012, BD), wood[i % 3]);
    p.position.y = (i + 0.5) * (BH / 3);
    g.add(p);
  }
  const band = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), brass);
    b.position.set(x, y, z);
    g.add(b);
  };
  for (const x of [-BW / 2 + 0.06, BW / 2 - 0.06]) band(0.07, BH + 0.02, BD + 0.03, x, BH / 2, 0);
  for (const x of [-0.22, 0.22]) band(0.06, BH + 0.02, BD + 0.03, x, BH / 2, 0);
  band(BW + 0.03, 0.06, BD + 0.03, 0, BH, 0);
  band(BW + 0.03, 0.05, BD + 0.03, 0, 0.03, 0);
  band(0.14, 0.17, 0.05, 0, BH - 0.1, BD / 2 + 0.02); // lock plate
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 8).rotateX(Math.PI / 2), flat("#2a1608"));
  hole.position.set(0, BH - 0.1, BD / 2 + 0.05);
  g.add(hole);
  // the open domed lid, hinged at the back
  const lid = new THREE.Group();
  lid.position.set(0, BH, -BD / 2);
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(BD / 2, BD / 2, BW, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), flat("#6c3f1f", { side: THREE.DoubleSide }));
  dome.position.set(0, 0, BD / 2);
  lid.add(dome);
  for (const x of [-BW / 2 + 0.06, -0.22, 0.22, BW / 2 - 0.06]) {
    const rb = new THREE.Mesh(new THREE.CylinderGeometry(BD / 2 + 0.012, BD / 2 + 0.012, 0.06, 12, 1, true, 0, Math.PI).rotateZ(Math.PI / 2), flat("#e0a93a", { metalness: 0.55, roughness: 0.32, side: THREE.DoubleSide }));
    rb.position.set(x, 0, BD / 2);
    lid.add(rb);
  }
  lid.rotation.x = -1.75;
  g.add(lid);
  // heaped coins, a few glinting gems, a few coins spilt at the foot
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const coin = new THREE.CylinderGeometry(0.07, 0.07, 0.018, 10);
  for (let i = 0; i < 150; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd());
    const c = new THREE.Mesh(coin, gold);
    c.position.set(Math.cos(a) * r * (BW / 2 - 0.08), BH + 0.01 + 0.2 * (1 - r * r) + rnd() * 0.04, Math.sin(a) * r * (BD / 2 - 0.06));
    c.rotation.set((rnd() - 0.5) * 0.9, rnd() * 3, (rnd() - 0.5) * 0.9);
    g.add(c);
  }
  for (const [x, z, col, sz] of [
    [-0.22, 0.05, "#e8304a", 0.075],
    [0.18, -0.06, "#2fd17a", 0.065],
    [0.02, 0.12, "#3a8cff", 0.06],
    [0.3, 0.1, "#e8304a", 0.05],
  ] as const) {
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(sz, 0), flat(col, { emissive: col, emissiveIntensity: 0.45, roughness: 0.15, metalness: 0.2 }));
    gem.position.set(x, BH + 0.21 - Math.hypot(x / (BW / 2), z / (BD / 2)) * 0.12, z);
    gem.rotation.set(0.4, 0.6, 0.2);
    g.add(gem);
  }
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Mesh(coin, gold);
    c.position.set(-0.35 + rnd() * 0.9, 0.012 + (i % 3) * 0.018, BD / 2 + 0.08 + rnd() * 0.18);
    c.rotation.set(0, rnd() * 3, 0);
    g.add(c);
  }
  const glow = new THREE.PointLight("#ffc94a", 2.4, 2.2);
  glow.position.set(0, BH + 0.35, 0.05);
  g.add(glow);
  return g;
}

/** The chest rendered once, transparent, for the loot pop. */
function renderChest(size = 768) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#fff4dc", "#6a4a2a", 1.6));
  const sun = new THREE.DirectionalLight("#fff0d0", 3.2);
  sun.position.set(-2, 4, 3);
  const rim = new THREE.DirectionalLight("#ffd27a", 1.6);
  rim.position.set(3, 2, -2);
  const m = chestModel();
  m.rotation.y = -0.35;
  scene.add(sun, rim, m);
  const box = new THREE.Box3().setFromObject(m);
  const c = box.getCenter(new THREE.Vector3());
  const r = box.getBoundingSphere(new THREE.Sphere()).radius;
  const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
  cam.position.copy(c).addScaledVector(new THREE.Vector3(0.12, 0.55, 1).normalize(), (r / Math.sin((14 * Math.PI) / 180)) * 1.02);
  cam.lookAt(c);
  renderer.render(scene, cam);
  const url = renderer.domElement.toDataURL("image/png");
  renderer.dispose();
  return url;
}
($("lootChest") as HTMLImageElement).src = renderChest();

// ---------------------------------------------------------------------------------------------- the scene
const host = $("scene");
host.style.width = `${W}px`;
host.style.height = `${H}px`;
let ready = false;
const api = mountIsland3D(host, { mode: "game", onReady: () => (ready = true) });
if (GAP) battle = stageBattle(api.stage());

let current: Shot | null = null;
let clock0 = 0;
let lastKey = "";
const layoutCache = new Map<string, ReturnType<typeof classicLayout>>();
function islandView(shot: Shot, local: number) {
  const isl = shot.island(local);
  const levels = { captains_house: 0, harbor: 0, shipyard: 0, vault: 0, fishery: 0, lumber_camp: 0, training_grounds: 0, marketplace: 0, tavern: 0, ...isl.levels };
  // the building going up stands on the layout as a plot with its scaffold
  const layoutLevels = isl.building ? { ...levels, [isl.building]: 1 } : levels;
  const lkey = JSON.stringify([layoutLevels, isl.ports, isl.islandLevel]);
  if (!layoutCache.has(lkey)) layoutCache.set(lkey, classicLayout(layoutLevels, isl.ports, isl.islandLevel));
  const now = Date.now();
  return {
    now,
    buildings: levels,
    construction: isl.building ? { building: isl.building, toLevel: 1, startedAt: now - 5_000, endsAt: now + 600_000 } : null,
    shipBuild: false,
    ships: (isl.ships ?? []).map((s, i) => ({
      id: `${shot.name}-${s.art}-${i}`,
      art: s.art,
      tier: 1 as const,
      berth: s.berth,
      voyage: s.voyage ? { startedAt: clock0 + s.voyage[0] * 1000, endsAt: clock0 + s.voyage[1] * 1000 } : null,
    })),
    selected: null,
    timeOfDay: shot.tod,
    layout: layoutCache.get(lkey)!,
    placing: null,
  };
}

const shotAt = (t: number) => SHOTS.find((s) => t >= s.start && t < s.end) ?? SHOTS[SHOTS.length - 1]!;

/** Before frame i: a new shot sets its island and first camera; returns how long the scene should run unseen. */
function prepare(i: number) {
  const t = i / FPS;
  const shot = shotAt(t);
  if (shot === current) return 0;
  current = shot;
  battle?.show(!!shot.battle);
  clock0 = Date.now() + shot.preroll * 1000;
  lastKey = "";
  api.setView(islandView(shot, 0) as never);
  api.setCamera(shot.cam(0, 0));
  api.setSky(shot.sky ?? SKY[shot.tod]);
  (host.querySelector("canvas") as HTMLCanvasElement).style.filter = GRADE[shot.tod];
  return shot.preroll * 1000;
}

/** Frame i: the island, the camera and the captions for that instant. */
function frame(i: number) {
  const t = i / FPS;
  const shot = current!;
  const local = t - shot.start;
  const u = (t - shot.start) / (shot.end - shot.start);
  const view = islandView(shot, local);
  // the view only changes when the montage moves on (ships keep their timestamps)
  const key = JSON.stringify([view.buildings, view.layout.length, view.construction?.building, view.ships.map((s) => s.id)]);
  if (key !== lastKey) {
    lastKey = key;
    api.setView(view as never);
  }
  if (shot.battle) battle!.update(t - BATTLE_AT);
  api.setCamera(shot.cam(u, local));
  overlay(t);
}

/** The battle's sounds in video time, panned by where they are on screen in their shot (music.py mixes them in). */
function cues() {
  if (!battle) return [];
  const up = new THREE.Vector3(0, 1, 0);
  return battle.cues.map((c) => {
    const t = BATTLE_AT + c.t;
    const shot = shotAt(t);
    const cam = shot.cam((t - shot.start) / (shot.end - shot.start), t - shot.start);
    const eye = new THREE.Vector3(...cam.position);
    const look = new THREE.Vector3(...cam.target);
    const right = look.clone().sub(eye).cross(up).normalize();
    const pan = Math.max(-0.8, Math.min(0.8, c.at.clone().sub(look).dot(right) / 22));
    return { t: Number(t.toFixed(4)), kind: c.kind, pan: Number(pan.toFixed(3)), dist: Number(c.at.distanceTo(eye).toFixed(1)) };
  });
}

(window as unknown as Record<string, unknown>).__trailer = {
  get ready() {
    return ready;
  },
  duration: DURATION,
  fps: FPS,
  cut: CUT,
  cues,
  prepare,
  frame,
  shots: SHOTS.map((s) => ({ name: s.name, start: s.start, end: s.end })),
};
