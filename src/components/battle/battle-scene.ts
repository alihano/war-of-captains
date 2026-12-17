/**
 * Sea Battle scene: the 3D island (sea, sky, light, effects) and the
 * islands of the Corsair Sea round it (`@/game/battle/sea-map`), the captain's ship sailing free among navy patrols and
 * mission ships (`@/game/battle/world`). The rules live in `@/game/battle/rules`; this file sails every ship, flies
 * round, chain and grape shot, drops mines and throws fire barrels, plays the effects and sounds, stages a ship's
 * sinking, floats the surprise chests and drives the camera. Ships far from the captain sail on unseen; their 3D models
 * are built when he comes near and reused.
 */
import * as THREE from "three";
import { mountIsland3D, SHIP_LOOK, type Island3DApi } from "@/components/game3d/scene";
import type { BuiltShip } from "@/components/game3d/ships3d";
import { drawBreach, drawBurn, PLANE_H, PLANE_W, type BreachArt } from "@/components/battle/hull-damage-art";
import { makeWakes, type Wake } from "@/components/battle/wake";
import { height, lay, PIER_X } from "@/components/game3d/terrain";
import { broadleaf, bush as bushModel, Kit, mat, palm as palmModel, rockGeometry } from "@/components/game3d/models";
import { bastion, breachedWall, curtainWall, fortKeep, house, marketplace, tavern, tower, well, type HouseSpec } from "@/components/game3d/buildings3d";
import { ALL_ISLES, CHART_H, CHART_W, coastPoint, greatLandHeight, ISLE_SHAPES, isleHeight, ISLET_TOP, LAND_FIELDS, regionAt, SEA, SEA_STACKS, seaHeight, toWorld } from "@/game/battle/sea-map";
import { LAIR_LOOP, lairOf, companyDecide, lordById, lordDecide, lordStats, nextLord, type LordDef, type LordId } from "@/game/battle/lords";
import { fightDecide, fleeDecide, MISSION_RESPAWN, MISSIONS, MISSION_KINDS, NPCS, npcStats, PATROL_RESPAWN, patrolPoint, patrolSkill, planMission, sightRange, steerFor, strikesNow, type MissionKind, type MissionPlan, type NpcType } from "@/game/battle/world";
import type { ShipSpec } from "@/components/game3d/ships3d";
import { accrueTribute, DEFEND_XP, FORT_GUNS, FORT_WALL_H, groundOf, harbourSites, heldStatus, inFort, loadHeld, nextAttack, RAID_SHIPS, saveHeld, settleHeld, SITE_BROADSIDES, SITE_CHEST, SITE_XP, siteOfIsle, siteOfTown, stoneHit, type HarbourSite, type HeldMap, type SiteKind } from "@/game/battle/sites";
import {
  AMMO,
  ammoRange,
  angleDiff,
  applyFire,
  applyHit,
  applyMine,
  BATTLE_CLASSES,
  BOOST,
  ENCOUNTERS,
  bearing,
  CHEST,
  FIRE,
  fireSide,
  FIRING_ARC,
  forward,
  hullOverlap,
  MINE,
  newShip,
  reloadSeconds,
  selectAmmo,
  sideNormal,
  sideToward,
  startBoost,
  stepShip,
  takeStore,
  type Ammo,
  type AiSkill,
  type ChestRoll,
  type ClassStats,
  type SailLevel,
  type ShipState,
  type Side,
  type World,
  withCrew,
} from "@/game/battle/rules";
import type { ShipClassId } from "@/game/config/types";
import { SHIP_ART, type IslandView, type ShipArt } from "@/game/island-view";

const ART: Record<ShipClassId, ShipArt> = { dinghy: "dinghy", xebec: "xebec", sloop: "sloop", war_galley: "galley", brigantine: "brigantine", junk: "junk", galleon: "galleon", corsair_schooner: "corsair", ghost_vessel: "ghost", war_galleon: "wargalleon", man_o_war: "manowar", black_leviathan: "leviathan" };
/** Where the captain sets sail: off the mouth of Port Haven's harbour, heading out to sea. */
const HARBOUR_MOUTH = { x: PIER_X, z: lay(21.5) + 52, heading: -Math.PI / 2 } as const;
/** Half a ship's length a merchantman looks ahead by when sailing for port, at least (big islands need seeing coming). */
const AUTOPILOT_LOOK = 14;
/**
 * The spyglass: the view from the masthead through a glass, ×3 to ×10 (field of view 14° … 4°
 * against the chase camera's 42°), turned by dragging; ships are drawn out to this far while it is up.
 */
const SPY = { fovMax: 14, fovMin: 4.2, fov: 8.5, drawRange: 1150 } as const;
/** How far off a mission's ship fast travel puts the captain: out of her sight, so he can choose how to come at her. */
const TRAVEL_OFF_MISSION = 420;
/** Ships run aground where the seabed is shallower than this: Port Haven's own shores or any island of the sea. */
const aground = (x: number, z: number) => height(x, z) > -1.3 || seaHeight(x, z) > -1.3;
/** Ships nearer the captain than this are drawn (and built); further off they sail on unseen. */
const DRAW_RANGE = 820;
/** A sunk ship's camera is watched this long (s) before the chase camera comes back (the sea goes on). */
const WATCH_SINKING = 6;
const GRAVITY = 14;
/** Muzzle speed: flatter, quicker shots. */
const BALL_SPEED = 54;
/** How far off the battle camera stands, on top of its fit to the ship. */
const CAMERA_FAR = 1.2;
/** Battle ships' size against their island scale. */
const BATTLE_SHIP_SCALE = 1;
/** Every kind of shot is drawn at this size; hits are tested on its centre, so play is the same. */
const SHOT_SCALE = 0.8;
/** World units a second → knots on the dial. */
const KNOTS = 1.25;
/**
 * Hands shown aboard in battle, in proportion to the ship: no more
 * than the class's crew, and fewer on the small hulls.
 */
const HANDS: Record<ShipClassId, number> = { dinghy: 5, xebec: 6, sloop: 7, war_galley: 8, brigantine: 10, junk: 12, galleon: 14, corsair_schooner: 14, ghost_vessel: 14, war_galleon: 16, man_o_war: 18, black_leviathan: 20 };
const CREW_SHOWN = (cls: ShipClassId) => Math.min(HANDS[cls], BATTLE_CLASSES[cls].crew);
/** How a ship goes down. */
type Fate = "breakup" | "capsize" | "founder";
/** A ship broken in two: the stern half is a copy of her model; each half is cut at the break by a clipping plane. */
interface BreakUp {
  other: THREE.Group;
  /** The break, in the model's x (along the hull), and the sinking time it happened at. */
  cut: number;
  at: number;
  planeA: THREE.Plane;
  planeB: THREE.Plane;
  /** The splintered ends at the break (one in each half), the materials made for the halves, the originals to restore. */
  caps: THREE.Object3D[];
  made: { dispose(): void }[];
  restore: Map<THREE.Object3D, THREE.Material | THREE.Material[]>;
}

/** The result shows once the sinking has been watched this long (seconds). */
const RESULT_AFTER = 12;
/** A sunk ship is gone below after this long. */
const GONE_AFTER = 15;

export interface ShipView {
  name: string;
  /** Hull damage of the last volley(s), in % of the hull, and seconds since the last hit (for the HUD's number). */
  hurt: number;
  hurtAge: number;
  hull: number;
  sails: number;
  crew: number;
  crewMax: number;
  knots: number;
  burning: boolean;
  /** What she is: the captain's, a navy ship or a mission ship; and whether she has struck her colours. */
  type: "player" | NpcType;
  struck: boolean;
}

/** A ship on the chart and the minimap. */
export interface SeaMark {
  id: number;
  x: number;
  z: number;
  heading: number;
  type: NpcType;
  /** Coming for the captain (or running from him). */
  engaged: boolean;
  struck: boolean;
  sinking: boolean;
  /** The mission she sails for, if any. */
  mission: MissionKind | null;
  /** A lord of the Black Tide (or her company), if she is one. */
  lord?: LordId;
}

export interface MissionView {
  id: number;
  kind: MissionKind;
  /** Where her ship is now (null once it is over), how far and which way from the captain's bow. */
  x: number;
  z: number;
  distance: number;
  bearing: number;
  /** Her port (the treasure galleon runs for it). */
  to: { x: number; z: number; name: string };
  status: "open" | "struck" | "done" | "failed";
  /** Seconds until the next of its kind is posted (after it ended). */
  next: number;
}

/** Something that happened at sea, for the captain's log and the record (XP, wins, chests). */
export type SeaEvent =
  | { kind: "navy-sunk"; region: keyof typeof ENCOUNTERS; xp: number }
  | { kind: "mission"; mission: MissionKind; result: "done" | "failed"; xp: number; why: string }
  | { kind: "struck"; mission: MissionKind | null; name: string }
  | { kind: "chest"; roll: ChestRoll; diamonds: number }
  | { kind: "posted"; mission: MissionKind }
  /** A lord of the Black Tide beaten: her seal is the captain's. */
  | { kind: "lord"; lord: LordId; xp: number }
  /** A chest drawn but never taken (it sank, or the captain went down first). */
  | { kind: "chest-lost"; count: number }
  /** Fast travel: arrived somewhere, or refused (a ship is coming for the captain). */
  | { kind: "travel"; text: string; tone: "good" | "bad" | "info" }
  /** A harbour fought for: its guns and guards turn out, its fort falls, it is taken. */
  | { kind: "harbour"; name: string; site: SiteKind; result: "alert" | "fallen" | "taken" | "attacked" | "defended" | "lost"; guards: number; xp: number };

/** The voyage, when the captain's ship goes down. */
export interface VoyageTally {
  seconds: number;
  shots: number;
  hits: number;
  sunk: number;
  missions: number;
  /** Diamonds of the chests taken on this voyage. */
  diamonds: number;
}

export interface BattleSnapshot {
  phase: "ready" | "fight" | "over";
  player: ShipView;
  /** The ship nearest the captain within reach (his guns lay for her), or null on an empty sea. */
  enemy: ShipView | null;
  /** Where the wind blows to, and the captain's heading (heading frame, for the compass). */
  wind: number;
  heading: number;
  sail: SailLevel;
  /** To the nearest ship (0 when none). */
  distance: number;
  /** The captain is at the edge of the open sea. */
  outside: boolean;
  aground: boolean;
  /** Each broadside's load, 0 … 1 (1 = ready to fire), and the shot it holds. */
  load: { [K in Side]: number };
  loaded: { [K in Side]: Ammo };
  /** The shot chosen for the next loads. */
  ammo: Ammo;
  /** The side whose guns bear on the nearest ship within its shot's range, if any. */
  bears: Side | null;
  /** Where the nearest ship lies from the bow (radians; positive = to port). */
  enemyBearing: number;
  /** Mines and fire barrels left (and aboard at the start); whether one can go over the side now. */
  mines: number;
  barrels: number;
  minesMax: number;
  barrelsMax: number;
  dropReady: boolean;
  /** Speed boost: seconds of it left, and how far the crew is from the next one (1 = ready). */
  boost: number;
  boostReady: number;
  /** The nearest ship's marker on screen (CSS px); `on` false = off screen, then `angle` points towards it. */
  marker: { x: number; y: number; on: boolean; angle: number };
  /**
   * A treasure chest while it floats (`left` seconds before it sinks) and for a moment after it is taken (`taken`), with
   * its Diamonds and its marker; null otherwise.
   */
  chest: { diamonds: number; tier: ChestRoll["tier"]; left: number; taken: boolean; distance: number; bearing: number; marker: { x: number; y: number; on: boolean; angle: number } } | null;
  /** The captain's place in the sea, the waters he is in, the ships about and the missions on the board. */
  at: { x: number; z: number };
  region: keyof typeof ENCOUNTERS;
  ships: SeaMark[];
  missions: MissionView[];
  /** The lord of the Black Tide out now (null: none — all ten beaten, or between two). */
  lord: { id: LordId; x: number; z: number; engaged: boolean; hull: number } | null;
  /** A struck ship alongside: how far the boarding has got (0 … 1), or null. */
  boarding: { progress: number; name: string; near: boolean } | null;
  seconds: number;
  /** Fast travel is open (no ship is coming for the captain, he is afloat). */
  canTravel: boolean;
  /** The rudder as it stands, −1 port … 1 starboard (the wheel on the HUD turns with it). */
  rudder: number;
  /**
   * The spyglass, when up: its magnification, where it looks (heading frame), and what is in the middle of the glass — a
   * ship (what she is, how far, coming for him or not) or else an island.
   */
  spy: { power: number; look: number; ship: { name: string; type: NpcType; distance: number; engaged: boolean; struck: boolean; hull: number } | null; isle: { name: string; distance: number } | null } | null;
}

export interface BattleApi {
  /** Shows the class off Port Haven's harbour (the start screen). */
  preview(cls: ShipClassId): void;
  /** Sets sail in that class into the open sea: navy patrols in their waters, three missions on the board. */
  /** `crew`: how seasoned the captain's crew is, 0 (Deckhands) … 1. */
  /** `hull`: what is left of her hull from earlier battles, 0 … 1. */
  start(cls: ShipClassId, crew?: number, hull?: number): void;
  setWheel(v: number): void;
  setSail(level: SailLevel): void;
  /**
   * Fast travel: the captain's ship is
   * at that point at once, heading `heading` (or out to sea), unless a ship is coming for him. Returns whether it went.
   */
  travelTo(x: number, z: number, label: string, heading?: number): boolean;
  /** Fast travel to a mission: off her ship, out of her sight, heading for her. */
  travelToMission(mission: MissionKind): boolean;
  setAmmo(ammo: Ammo): void;
  fire(side: Side): void;
  /** A mine astern, or a fire barrel thrown towards the nearest ship's side. */
  drop(kind: "mine" | "barrel"): void;
  /** A burst of speed for a while (then it takes time to come round again). */
  boost(): void;
  /** Orbits the chase camera (radians) and zooms it (factor), e.g. from a drag or the wheel; with the spyglass up, turns and focuses the glass. */
  look(dYaw: number, zoom?: number, dPitch?: number): void;
  /** Raises or lowers the spyglass. */
  setSpyglass(on: boolean): void;
  /** The sea's look: the realistic open ocean or the stylised sea. */
  setSeaStyle(style: "classic" | "ocean"): void;
  /** Fast travel to the lord out now (astern of her, out of her sight); false if none or a ship is coming for him. */
  travelToLord(): boolean;
  /** Fast travel to a harbour (by its site id): out in its roads beyond its guard, facing the fort. */
  travelToHarbour(id: string): boolean;
  /** The chart is open over the sea: the world sails on, the 3D view behind it is drawn only now and then. */
  setChartOpen(open: boolean): void;
  resetLook(): void;
  setMuted(m: boolean): void;
  /** Must run inside a user gesture (browsers start audio only then). */
  unlockAudio(): void;
  snapshot(): BattleSnapshot;
  dispose(): void;
  /** Dev only (automated art checks): marks a ship with n breaches (or burns) as if hit, without damage; "tear" rips its sails. */
  debugWound?(role: "player" | "enemy", n: number, kind?: "breach" | "burn" | "tear", y?: number): void;
  /** Dev only (art checks): holds the start screen's camera at an angle round the ship (radians) and distance factor; null lets it turn again. */
  debugCam?(angle: number | null, zoom?: number, aimY?: number): void;
  /** Dev only (tests): holes a ship below the waterline, so she sinks. */
  debugSink?(role: "player" | "enemy"): void;
  /** Dev only (tests, art checks): puts the captain's ship at a point (or near a mission's ship), heading that way. */
  debugGoto?(x: number | MissionKind, z?: number, heading?: number): void;
  /** Dev only (tests): leaves the nearest ship this share of her hull. */
  debugHurt?(share: number): void;
  /** Dev only: lands this many hits (each this share of her hull) on the nearest ship, holes and all. */
  debugBatter?(hits: number, share?: number, side?: 1 | -1, own?: boolean): void;
  /** Dev only: sinks the nearest ship now, by this fate (or as her damage decides). */
  debugFate?(fate?: "breakup" | "capsize" | "founder"): void;
}

/** The sea's own sounds under the battle: kept low, so the guns and the captain's ears come first. */
const SEA_VOLUME = 0.05;

/** Little synthesised sounds: cannon, hits, splashes, blasts, a sinking hull's groan, a barrel catching — and, all the
 * while at sea, the waves, the wind in the rigging and now and then the gulls. */
class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private sea: { master: GainNode; buf: AudioBuffer; waves: GainNode; waveTone: BiquadFilterNode; wind: GainNode; windTone: BiquadFilterNode } | null = null;
  private seaAt = 0;
  private nextWave = 0;
  private nextGull = 0;
  private quiet = false;
  private onVisibility = () => {
    if (!this.ctx) return;
    if (document.hidden) void this.ctx.suspend();
    else void this.ctx.resume();
  };
  get muted() {
    return this.quiet;
  }
  set muted(m: boolean) {
    this.quiet = m;
    if (this.ctx && this.sea) this.sea.master.gain.setTargetAtTime(m ? 0 : SEA_VOLUME, this.ctx.currentTime, 0.25);
  }
  unlock() {
    if (this.ctx) return void this.ctx.resume();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startSea();
    document.addEventListener("visibilitychange", this.onVisibility);
  }
  /** Soft pink noise, six seconds long, its end faded into its start so the loop has no seam. */
  private seaNoise(ctx: AudioContext) {
    const len = ctx.sampleRate * 6;
    const fade = Math.floor(ctx.sampleRate * 0.25);
    const raw = new Float32Array(len + fade);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = buf.getChannelData(0);
    for (let i = 0; i < len; i++) out[i] = i < fade ? raw[i]! * (i / fade) + raw[len + i]! * (1 - i / fade) : raw[i]!;
    return buf;
  }
  /** The waves and the wind start quietly and fade in; `tendSea` moves them with the ship. */
  private startSea() {
    const ctx = this.ctx!;
    const buf = this.seaNoise(ctx);
    const master = ctx.createGain();
    master.gain.value = 0;
    master.gain.setTargetAtTime(this.quiet ? 0 : SEA_VOLUME, ctx.currentTime, 1.5);
    master.connect(ctx.destination);
    const layer = (type: BiquadFilterType, freq: number, rate: number) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rate;
      const tone = ctx.createBiquadFilter();
      tone.type = type;
      tone.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(tone).connect(g).connect(master);
      src.start(0, Math.random() * 5);
      return { tone, g };
    };
    // the low murmur of the open sea, under the waves themselves
    const waves = layer("lowpass", 420, 0.8);
    const wind = layer("bandpass", 900, 1.1);
    this.sea = { master, buf, waves: waves.g, waveTone: waves.tone, wind: wind.g, windTone: wind.tone };
    this.nextWave = ctx.currentTime + 1;
    this.nextGull = ctx.currentTime + 3 + Math.random() * 5;
  }
  /** One wave: it gathers for a second or two, breaks with a rush of foam and draws back hissing. */
  private wave(way: number) {
    const ctx = this.ctx!;
    const sea = this.sea!;
    const t = ctx.currentTime + 0.05;
    const rise = 1.1 + Math.random() * 0.9;
    const fall = 2.2 + Math.random() * 1.6;
    const src = ctx.createBufferSource();
    src.buffer = sea.buf;
    src.loop = true;
    src.playbackRate.value = 0.85 + Math.random() * 0.25;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.Q.value = 0.8;
    const top = (1300 + Math.random() * 900) * (0.85 + 0.3 * way);
    tone.frequency.setValueAtTime(220, t);
    tone.frequency.exponentialRampToValueAtTime(top, t + rise);
    tone.frequency.exponentialRampToValueAtTime(320, t + rise + fall);
    const g = ctx.createGain();
    const peak = (1.4 + Math.random() * 0.6) * (0.8 + 0.3 * way);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + rise);
    g.gain.exponentialRampToValueAtTime(0.0001, t + rise + fall);
    const pan = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    if (pan) {
      pan.pan.value = (Math.random() * 2 - 1) * 0.5;
      src.connect(tone).connect(g).connect(pan).connect(sea.master);
    } else src.connect(tone).connect(g).connect(sea.master);
    src.start(t, Math.random() * 5);
    src.stop(t + rise + fall + 0.1);
  }
  /** Each frame at sea: the swell rises and falls, the wind freshens with the ship's way on, gulls cry now and then. */
  tendSea(speed: number) {
    const ctx = this.ctx;
    const sea = this.sea;
    if (!ctx || !sea || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (now - this.seaAt < 0.1) return;
    this.seaAt = now;
    const way = Math.max(0, Math.min(1, speed));
    // two slow swells against each other: never quite the same wave twice
    const swell = 0.5 + 0.3 * Math.sin(now * 0.8) + 0.2 * Math.sin(now * 0.31 + 1.7);
    sea.waves.gain.setTargetAtTime((0.2 + 0.15 * swell) * (0.8 + 0.3 * way), now, 0.3);
    sea.waveTone.frequency.setTargetAtTime(320 + 200 * swell + 120 * way, now, 0.3);
    // a wave every few seconds, closer together with way on; one can still be breaking as the next gathers
    if (now >= this.nextWave) {
      this.nextWave = now + (3.5 + Math.random() * 4) * (1.15 - 0.3 * way);
      this.wave(way);
    }
    const gust = Math.max(0, Math.sin(now * 0.23) * Math.sin(now * 0.57 + 0.4));
    sea.wind.gain.setTargetAtTime(0.25 + 0.45 * way + 0.3 * gust, now, 0.4);
    sea.windTone.frequency.setTargetAtTime(650 + 500 * way + 400 * gust, now, 0.5);
    if (now >= this.nextGull) {
      this.nextGull = now + 7 + Math.random() * 13;
      if (!this.quiet) this.gulls();
    }
  }
  /** Two to four gull cries from one side: a quick rise and a long fall, a little rough in the throat. */
  private gulls() {
    const ctx = this.ctx!;
    const out = ctx.createGain();
    out.gain.value = 0.036 + Math.random() * 0.02;
    const pan = typeof ctx.createStereoPanner === "function" ? ctx.createStereoPanner() : null;
    if (pan) {
      pan.pan.value = (Math.random() * 2 - 1) * 0.8;
      out.connect(pan).connect(ctx.destination);
    } else out.connect(ctx.destination);
    const pitch = 0.85 + Math.random() * 0.3;
    const cries = 2 + Math.floor(Math.random() * 3);
    let t = ctx.currentTime + 0.05;
    for (let i = 0; i < cries; i++) {
      const len = 0.28 + Math.random() * 0.14;
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(1250 * pitch, t);
      o.frequency.linearRampToValueAtTime(2100 * pitch, t + 0.05);
      o.frequency.exponentialRampToValueAtTime(1150 * pitch, t + len);
      const rasp = ctx.createOscillator();
      rasp.frequency.value = 32 + Math.random() * 10;
      const raspDepth = ctx.createGain();
      raspDepth.gain.value = 60 * pitch;
      rasp.connect(raspDepth).connect(o.frequency);
      const tone = ctx.createBiquadFilter();
      tone.type = "bandpass";
      tone.frequency.value = 1700 * pitch;
      tone.Q.value = 2.5;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1, t + 0.025);
      g.gain.setValueAtTime(1, t + len * 0.55);
      g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(tone).connect(g).connect(out);
      o.start(t);
      rasp.start(t);
      o.stop(t + len + 0.02);
      rasp.stop(t + len + 0.02);
      t += len + 0.08 + Math.random() * 0.25;
    }
  }
  private burst(vol: number, filter: BiquadFilterType, freq: number, decay: number, delay = 0, rate = 1) {
    if (!this.ctx || !this.noise || this.muted || vol < 0.01) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = decay > 0.9;
    src.playbackRate.value = rate * (0.7 + Math.random() * 0.5);
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.3, decay * 0.1));
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    src.connect(f).connect(g).connect(this.ctx.destination);
    src.start(t, Math.random() * 0.5);
    src.stop(t + decay + 0.05);
  }
  boom(vol: number) {
    this.burst(vol * 0.5, "lowpass", 260, 0.9);
    this.burst(vol * 0.25, "lowpass", 1200, 0.18);
  }
  hit(vol: number) {
    this.burst(vol * 0.45, "bandpass", 1500, 0.25);
    this.burst(vol * 0.35, "lowpass", 400, 0.5);
  }
  rip(vol: number) {
    this.burst(vol * 0.3, "highpass", 2400, 0.3);
  }
  splash(vol: number) {
    this.burst(vol * 0.18, "highpass", 900, 0.45);
  }
  blast(vol: number) {
    this.burst(vol * 0.9, "lowpass", 180, 2.2);
    this.burst(vol * 0.4, "lowpass", 900, 0.6, 0.05);
  }
  groan(vol: number) {
    this.burst(vol * 0.5, "lowpass", 110, 4.5, 0, 0.5);
    this.burst(vol * 0.25, "bandpass", 300, 3, 0.4, 0.4);
  }
  whoosh(vol: number) {
    this.burst(vol * 0.35, "bandpass", 700, 1.2);
  }
  private ping(vol: number, freq: number, delay: number) {
    if (!this.ctx || this.muted || vol < 0.01) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(freq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.ctx.destination);
    o.start(t);
    o.stop(t + 0.32);
  }
  /** A chest taken aboard: a chink of coins. */
  coins(vol: number) {
    for (let i = 0; i < 7; i++) this.ping(vol * (0.16 - i * 0.012), 1700 + Math.random() * 1700, i * 0.055 + Math.random() * 0.03);
    this.burst(vol * 0.12, "highpass", 5000, 0.35, 0.02);
  }
  dispose() {
    document.removeEventListener("visibilitychange", this.onVisibility);
    void this.ctx?.close();
  }
}

type Toggle = { emitter: THREE.Object3D; play(): void; pause(): void };

interface Fire {
  local: THREE.Vector3;
  emitters: Toggle[];
  on: boolean;
}

interface Vessel {
  role: "player" | "enemy";
  /** Its look (built once, reused by any ship of that look) and the ship sailing it now (null: the captain's). */
  key: string;
  npc: Npc | null;
  cls: ShipClassId;
  stats: ClassStats;
  built: BuiltShip;
  state: ShipState;
  /** World units: half the hull's length, the hull's half beam, its deck height and its masthead height. */
  half: number;
  beam: number;
  deck: number;
  tall: number;
  /** Hull box in the model's own units (for the shot that hits it). */
  halfBeam: number;
  top: number;
  spray: Toggle;
  /** Deck fires: [0] lit below 55 % hull, [1] below 30 %, [2] while the ship burns from oil; all when it sinks. */
  fires: Fire[];
  /** The foam ring that spreads where the ship went down. */
  ring: THREE.Mesh;
  /** Her wake: the foam trail along her track and her bow wave. */
  wake: Wake;
  recoil: number;
  phase: number;
  /** How it sinks: the side it lists to, and the end that goes first (1 bow, −1 stern). */
  sinkSide: 1 | -1;
  sinkEnd: 1 | -1;
  sinkFx: { blast: boolean; blast2: boolean; debris: boolean; groan: boolean; nextSplash: number };
  /** This ship's own copies of the shared ship materials (so damage can scorch it, dirty its sails and flash). */
  mats: { hull: THREE.MeshStandardMaterial[]; sail: THREE.MeshStandardMaterial[] };
  /** Shot holes left in the hull (reused oldest first). */
  holes: Breach[];
  /** Burn marks left by fire shot, and small fires burning where it struck (reused oldest first). */
  burns: Breach[];
  nextBurn: number;
  hullFires: { local: THREE.Vector3; emitters: Toggle[]; left: number }[];
  nextHullFire: number;
  /** The sails as torn: the mesh, its untorn positions, each triangle's centre, which are torn and how many. */
  /**
   * The sails as torn and as set: the mesh, its untorn positions, each triangle's centre, which are torn and how many; where
   * each point goes when the sail is taken in (`reef`), how far in they are now (0 set … 1 in) and how far they were
   * last drawn (with the tear count then).
   */
  sail: { mesh: THREE.Mesh; rest: Float32Array; centres: Float32Array; torn: Uint8Array; count: number; reef: Float32Array | null; reefNow: number; reefDrawn: number; countDrawn: number } | null;
  nextHole: number;
  /**
   * How she goes down: `breakup` blown in two (a mine, fire, a crushing last
   * blow), `capsize` rolled over (holed down one side), `founder` settling and slipping under. Chosen as she starts to
   * sink; `forceFate` (dev) overrides it.
   */
  fate: Fate | null;
  forceFate: Fate | null;
  /** Her hull a frame ago (the size of the blow that sank her), and when a mine last went off under her. */
  prevHull: number;
  lastMineAt: number;
  /** Broken in two: the second half's copy, where the break is, and how to put her back together for reuse. */
  broken: BreakUp | null;
  /** Which side took more hits (−1 … 1): the ship lists towards it as she fills. */
  listBias: number;
  /** The red flash of a hit, 1 … 0. */
  flash: number;
  /** Smoke from below decks once she is badly hit. */
  smoke: Toggle;
  /** The hull mesh (shot holes are placed on it) and the crewmen aboard (fewer show as the crew falls). */
  hullMesh: THREE.Mesh;
  crewRoots: THREE.Object3D[];
  /** Recent hull damage (% of the hull) and seconds since the last hit. */
  hurt: { amount: number; age: number };
}

/** A mission's run: its ships, how it stands and when the next of its kind is posted. */
interface MissionRun {
  id: number;
  kind: MissionKind;
  plan: MissionPlan;
  target: Npc;
  escorts: Npc[];
  status: "open" | "struck" | "done" | "failed";
  /** When it ended (clock seconds; the next of its kind is posted MISSION_RESPAWN later). */
  ended: number;
}

/** A ship of the open sea other than the captain's: its rules state, what it is doing, and its 3D model while near. */
interface Npc {
  id: number;
  type: NpcType;
  stats: ClassStats;
  state: ShipState;
  skill: AiSkill;
  /** A navy patrol's waters (null for a mission's ships). */
  region: keyof typeof ENCOUNTERS | null;
  mission: MissionRun | null;
  /** The ship an escort keeps company with. */
  charge: Npc | null;
  /** Coming for the captain (or running from him), once he is in sight or has fired on her. */
  engaged: boolean;
  /** Struck her colours: she lies to, waiting to be boarded; then boarded. */
  struck: boolean;
  boarded: boolean;
  /** Seconds the captain has lain alongside her (boarding takes BOARD_SECONDS). */
  boarding: number;
  vessel: Vessel | null;
  /** Gone from the sea (sunk and under, or sailed away). */
  gone: boolean;
  /** Her chest is settled (drawn and floated, or none). */
  chestDone: boolean;
  /** A lord of the Black Tide, her twin or an escort of hers. */
  lord: { id: LordId; role: "lord" | "twin" | "escort" } | null;
  /** A ship guarding a harbour (she answers whoever attacks it), and her place in its line. */
  guard: SiteRun | null;
  station?: number;
  /** One of the crown's squadron come to take back a port the captain holds. */
  raid?: SiteRun | null;
}

/** A harbour as fought over this voyage: its fort's strength left, its state, its guards. */
interface SiteRun {
  site: HarbourSite;
  /** The fort's strength, in broadsides of the captain's class. */
  hp: number;
  max: number;
  /** "calm" until attacked; "alert" while fighting; "taken" once the captain has it. */
  state: "calm" | "alert" | "taken";
  /** The crown's squadron come to take it back (while it is under attack), and whether the captain was told. */
  raiders: Npc[];
  raidOut: boolean;
  raidTold: boolean;
  guards: Npc[];
  spawned: boolean;
  /** When an alert harbour left behind calms down (clock), and when its guns fire next. */
  calmAt: number;
  nextVolley: number;
  fallen: boolean;
}

/** Seconds alongside a struck ship to board her, and how close (m, beyond the two hulls) and slow (m/s) to lie. */
const BOARD_SECONDS = 3;
const BOARD_REACH = 9;
const BOARD_SPEED = 3.2;

/**
 * How the mission ships look (none can be bought): the plate-fleet galleon in purple and gold, the passenger packet with
 * a white-painted hull and green bands, the king's ship of the line in royal blue and gold.
 */
const NPC_LOOK: Record<Exclude<NpcType, "navy" | "lord">, { spec: Omit<ShipSpec, "seed">; scale: number; hands: number }> = {
  treasure: {
    spec: { kind: "galleon", paint: "#24163a", sail: "#efe3c2", trim: "#e8c25a", strakes: { top: "#e0b04a", upper: "#3a2560", wale: "#e0b04a", lower: "#1a1028" } },
    scale: 1.0,
    hands: 14,
  },
  packet: {
    spec: { kind: "brigantine", paint: "#e6dcc6", sail: "#fbf7ec", trim: "#2f6b4a", strakes: { top: "#2f6b4a", upper: "#e6dcc6", wale: "#2f6b4a", lower: "#3a2a1c" } },
    scale: 0.82,
    hands: 10,
  },
  royal: {
    spec: { kind: "manowar", paint: "#14306e", sail: "#ffffff", trim: "#e8c25a", strakes: { top: "#e8c25a", upper: "#1f4596", wale: "#e8c25a", lower: "#0e1f45" } },
    scale: 1.0,
    hands: 18,
  },
};

/** A breach in the hull where a ball went in: the mark (shaped to the hull), its splinters and the embers glowing in it. */
interface Breach {
  group: THREE.Group;
  decal: THREE.Mesh;
  glow: THREE.Mesh;
  shards: THREE.Mesh[];
  ember: THREE.MeshBasicMaterial;
  age: number;
}

interface Ball {
  mesh: THREE.Object3D;
  kind: Ammo;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  owner: Vessel | null;
  /** Its part of the whole broadside (1 / (guns × pellets)). */
  share: number;
  age: number;
}

interface Bit {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
}

interface Floater {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  vx: number;
  vz: number;
  spin: number;
  phase: number;
  age: number;
  life: number;
}

interface Mine {
  group: THREE.Group;
  light: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  age: number;
  live: boolean;
}

interface Barrel {
  mesh: THREE.Group;
  flame: Toggle;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  live: boolean;
}

interface Patch {
  /** A dark slick of oil with the burning sheet on it. */
  disc: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  oil: THREE.MeshBasicMaterial;
  emitters: Toggle[];
  x: number;
  z: number;
  age: number;
  live: boolean;
}

const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));
const easeIn = (t: number) => Math.pow(Math.min(1, Math.max(0, t)), 2);

export interface BattleHooks {
  onReady: () => void;
  /** The captain's ship has gone down: the voyage is over. */
  onEnd: (t: VoyageTally) => void;
  onEvent: (e: SeaEvent) => void;
  /** Draws a surprise chest with these odds within the day's chests (null: today's are taken). */
  drawChest: (odds: readonly [number, number, number, number, number]) => ChestRoll | null;
  /** The Black Tide's seals the captain has taken (the next lord to come out is the first not among them). */
  lordsTaken?: () => readonly LordId[];
  /** The captain's own island as they built it; none: the sample town. */
  home?: IslandView | null;
}

export function mountBattle(host: HTMLElement, o: BattleHooks): BattleApi {
  let phase: BattleSnapshot["phase"] = "ready";
  let player: Vessel | null = null;
  /** The ship nearest the captain within reach: his guns lay for her, the HUD shows her. */
  let enemy: Vessel | null = null;
  const world: World = { wind: 0, land: aground, center: { x: SEA.x, z: SEA.z }, radius: SEA.r };
  const input = { wheel: 0, sail: 2 as SailLevel };
  const tally: VoyageTally = { shots: 0, hits: 0, seconds: 0, sunk: 0, missions: 0, diamonds: 0 };
  let endSent = false;
  const sfx = new Sfx();
  const rnd = Math.random;
  /** How seasoned the captain's crew is (0 … 1), from the island's Able Seamen and Veterans. */
  let crewQuality = 0;

  /** The captain's own look (drag, wheel) plus the combat camera's turn towards the enemy when it is near. */
  /** `pitch`: 0 the high chase camera … 1 down by the water, looking out at the horizon. */
  const look = { yaw: 0, zoom: 1, auto: 0, orbit: 0, pitch: 0.35 };
  const cam = { pos: new THREE.Vector3(HARBOUR_MOUTH.x, 30, HARBOUR_MOUTH.z + 60), target: new THREE.Vector3(HARBOUR_MOUTH.x, 0, HARBOUR_MOUTH.z), snap: true };
  const mirror = new THREE.PerspectiveCamera(42, 1, 0.5, 1200);
  let ambient = 0;
  let clock = 0;
  const pending: { at: number; run: () => void }[] = [];

  // (the scene draws its first frame, and says it is ready, before mountIsland3D returns: tell the caller afterwards)
  const api: Island3DApi = mountIsland3D(host, { mode: o.home ? "game" : "demo", interactive: false, onReady: () => void Promise.resolve().then(o.onReady), onFrame: (t, dt) => frame(t, dt) });
  if (o.home) api.setView(o.home);
  const stage = api.stage();
  const { vfx, root } = stage;
  /** The ships' wakes: a foam trail along each one's track and her bow wave. */
  const wakes = makeWakes(root);
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  /** A texture drawn once on a canvas (smoke puffs, hull damage, burning oil). */
  const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    draw(c.getContext("2d")!);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return keep(t);
  };

  // ---- muzzle fire: a tongue of flame out of each gun and a flash at its
  // mouth, for a fifth of a second. Meshes, not particles, so every quality tier shows it in full.
  const flameGeo = keep(new THREE.ConeGeometry(0.42, 1.8, 12, 1, true).rotateZ(Math.PI / 2).translate(0.9, 0, 0));
  const flashGeo = keep(new THREE.SphereGeometry(0.5, 12, 8));
  const glowMat = (color: string) => keep(new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const flames = Array.from({ length: 64 }, () => {
    const outer = glowMat("#ff6a14");
    const inner = glowMat("#ffd98a");
    const flash = glowMat("#fff1c2");
    const group = new THREE.Group();
    const o1 = new THREE.Mesh(flameGeo, outer);
    const i1 = new THREE.Mesh(flameGeo, inner);
    i1.scale.set(0.7, 0.55, 0.55);
    const f1 = new THREE.Mesh(flashGeo, flash);
    for (const m of [o1, i1, f1]) m.renderOrder = 5;
    group.add(o1, i1, f1);
    group.visible = false;
    root.add(group);
    return { group, outer, inner, flash, flameMesh: o1, flashMesh: f1, age: 9, life: 0.2, size: 1 };
  });
  let nextFlame = 0;
  const xAxis = new THREE.Vector3(1, 0, 0);
  const muzzleFire = (at: THREE.Vector3, dir: THREE.Vector3, size: number) => {
    const f = flames[nextFlame++ % flames.length]!;
    f.age = 0;
    f.life = 0.18 + Math.random() * 0.08;
    f.size = size * (0.85 + Math.random() * 0.4);
    f.group.position.copy(at);
    f.group.quaternion.setFromUnitVectors(xAxis, dir.clone().normalize());
    f.group.rotateX(Math.random() * Math.PI * 2);
    f.group.visible = true;
  };
  const tendFlames = (dt: number) => {
    for (const f of flames) {
      if (f.age >= f.life) continue;
      f.age += dt;
      const t = Math.min(1, f.age / f.life);
      if (t >= 1) {
        f.group.visible = false;
        continue;
      }
      // it shoots out at once, swells a little and burns away
      const out = 1 - Math.pow(1 - Math.min(1, t * 4), 3);
      f.flameMesh.scale.set(f.size * (0.35 + 1.1 * out), f.size * (0.7 + 0.6 * t), f.size * (0.7 + 0.6 * t));
      f.flashMesh.scale.setScalar(f.size * (1.25 - 0.6 * t));
      const fade = Math.pow(1 - t, 1.5);
      f.outer.opacity = 0.85 * fade;
      f.inner.opacity = fade;
      f.flash.opacity = Math.pow(1 - t, 2.5);
    }
  };

  // effects (pools fire anywhere)
  const gunfire = vfx.muzzlePool(48, 1.15);
  /** A shot striking a hull: wood dust, chips, a spark, smoke from the hole (and flame for fire shot). */
  const hitWood = vfx.hitPool(16, 1.2);
  const hitWoodSmall = vfx.hitPool(16, 0.6);
  const splash = vfx.burstPool("splash", 40, 1.7);
  const spout = vfx.burstPool("spout", 10, 2.4);
  const blast = vfx.blastPool(4, 2.3);
  const below = new THREE.Vector3(HARBOUR_MOUTH.x, -40, HARBOUR_MOUTH.z);

  // ---- the shot: round, chain (two balls on a chain, spinning) and grape -------------------------------------------
  const iron = keep(new THREE.MeshStandardMaterial({ color: "#1b1b1d", roughness: 0.35, metalness: 0.6 }));
  const roundGeo = keep(new THREE.SphereGeometry(0.22, 10, 8));
  const grapeGeo = keep(new THREE.SphereGeometry(0.1, 6, 5));
  const chainBall = keep(new THREE.SphereGeometry(0.16, 8, 6));
  const chainLink = keep(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 5).rotateZ(Math.PI / 2));
  // fire shot: a black iron ball wrapped in flickering
  // tongues of flame that stream back off it, and a trail of smoke behind. Normal blending (additive washed out to white
  // over the bright sea); the flames' colours are bright enough to bloom.
  const flameOuter = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color("#ff5a0a").multiplyScalar(1.5), transparent: true, opacity: 0.85, depthWrite: false }));
  const flameInner = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffc65a").multiplyScalar(2), transparent: true, opacity: 0.95, depthWrite: false }));
  /** A flame: wide at its root (z = 0, round the back of the ball), narrowing to a tip trailing back along −z. */
  const tongueGeo = keep(new THREE.ConeGeometry(1, 1, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5));
  // soft smoke: a round puff with a feathered edge, on sprites that always face the camera
  const puffTex = canvasTex(64, 64, (g) => {
    const p = g.createRadialGradient(32, 32, 2, 32, 32, 31);
    p.addColorStop(0, "rgba(255,255,255,0.9)");
    p.addColorStop(0.5, "rgba(255,255,255,0.45)");
    p.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = p;
    g.fillRect(0, 0, 64, 64);
  });
  const SMOKE = 7;
  const smokeMats = Array.from({ length: SMOKE }, (_, k) => {
    const u = k / (SMOKE - 1);
    return keep(new THREE.SpriteMaterial({ map: puffTex, color: new THREE.Color("#3a3531").lerp(new THREE.Color("#9a958f"), u), transparent: true, opacity: 0.75 * (1 - u * 0.75), depthWrite: false }));
  });
  /**
   * One flaming ball: the black iron in front, wrapped from behind in a teardrop of flame (a long orange flame, a short
   * yellow core and three wisps that flicker on their own, kept in userData.flames), and soft smoke trailing after.
   */
  const makeFireShot = () => {
    const g = new THREE.Group();
    const core = new THREE.Mesh(roundGeo, iron);
    core.scale.setScalar(1.15);
    g.add(core);
    const flames: { mesh: THREE.Mesh; r: number; len: number; seed: number }[] = [];
    const flame = (mat: THREE.Material, r: number, len: number, x: number, y: number, order: number) => {
      const m = new THREE.Mesh(tongueGeo, mat);
      m.position.set(x, y, -0.13);
      m.scale.set(r, r, len);
      m.renderOrder = order;
      g.add(m);
      flames.push({ mesh: m, r, len, seed: Math.random() * 10 });
    };
    flame(flameOuter, 0.27, 1.6, 0, 0, 5);
    flame(flameInner, 0.18, 0.8, 0, 0, 6);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      flame(flameOuter, 0.12, 0.9, Math.cos(a) * 0.14, Math.sin(a) * 0.14, 5);
    }
    for (let k = 0; k < SMOKE; k++) {
      const puff = new THREE.Sprite(smokeMats[k]!);
      puff.position.set((Math.random() - 0.5) * 0.08 * k, (Math.random() - 0.3) * 0.08 * k, -(1.5 + k * 0.6));
      puff.scale.setScalar(0.55 + k * 0.22);
      puff.renderOrder = 4;
      g.add(puff);
    }
    g.userData.flames = flames;
    return g;
  };
  const makeChain = () => {
    const g = new THREE.Group();
    const a = new THREE.Mesh(chainBall, iron);
    a.position.x = -0.45;
    const b = new THREE.Mesh(chainBall, iron);
    b.position.x = 0.45;
    g.add(a, b, new THREE.Mesh(chainLink, iron));
    return g;
  };
  const pool = (kind: Ammo, count: number, make: () => THREE.Object3D): Ball[] =>
    Array.from({ length: count }, () => {
      const mesh = make();
      mesh.scale.multiplyScalar(SHOT_SCALE);
      mesh.visible = false;
      root.add(mesh);
      return { mesh, kind, pos: new THREE.Vector3(), vel: new THREE.Vector3(), owner: null, share: 1, age: 0 };
    });
  const balls: Record<Ammo, Ball[]> = {
    round: pool("round", 70, () => new THREE.Mesh(roundGeo, iron)),
    chain: pool("chain", 50, makeChain),
    grape: pool("grape", 160, () => new THREE.Mesh(grapeGeo, iron)),
    // fire shot: turned to face its flight each frame, so the flames and smoke stream back off it
    fire: pool("fire", 60, makeFireShot),
  };
  const allBalls = [...balls.round, ...balls.chain, ...balls.grape, ...balls.fire];

  // ---- splinters, sailcloth scraps and floating wreckage ---------------------------------------------------------------
  const wood = keep(new THREE.MeshStandardMaterial({ color: "#7c4b29", roughness: 0.8, flatShading: true }));
  const cloth = keep(new THREE.MeshStandardMaterial({ color: "#efe6d2", roughness: 0.9, side: THREE.DoubleSide }));
  const splinterGeo = keep(new THREE.BoxGeometry(0.42, 0.09, 0.14));
  const scrapGeo = keep(new THREE.PlaneGeometry(0.5, 0.35));
  const bits = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number): Bit[] =>
    Array.from({ length: n }, () => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      root.add(mesh);
      return { mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), age: 9 };
    });
  const splinters = bits(splinterGeo, wood, 60);
  const scraps = bits(scrapGeo, cloth, 30);
  let nextSplinter = 0;
  let nextScrap = 0;
  const plankGeo = keep(new THREE.BoxGeometry(1.6, 0.14, 0.32));
  const crateGeo = keep(new THREE.BoxGeometry(0.7, 0.55, 0.7));
  const caskGeo = keep(new THREE.CylinderGeometry(0.32, 0.32, 0.8, 9));
  const floaters: Floater[] = Array.from({ length: 36 }, (_, i) => {
    const mesh = new THREE.Mesh(i % 3 === 0 ? caskGeo : i % 3 === 1 ? plankGeo : crateGeo, wood);
    mesh.visible = false;
    mesh.castShadow = true;
    root.add(mesh);
    return { mesh, x: 0, z: 0, vx: 0, vz: 0, spin: 0, phase: 0, age: 99, life: 0 };
  });
  let nextFloater = 0;

  // ---- mines: a spiked iron sphere with a blinking light; fire barrels and the burning oil they leave ----------------
  const mineMat = keep(new THREE.MeshStandardMaterial({ color: "#2a2d30", roughness: 0.5, metalness: 0.7 }));
  const mineGeo = keep(new THREE.SphereGeometry(0.55, 12, 9));
  const spikeGeo = keep(new THREE.ConeGeometry(0.08, 0.36, 6));
  const lampGeo = keep(new THREE.SphereGeometry(0.1, 8, 6));
  const mines: Mine[] = Array.from({ length: 10 }, () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(mineGeo, mineMat));
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7]] as const;
    for (const [x, y, z] of dirs) {
      const s = new THREE.Mesh(spikeGeo, mineMat);
      const d = new THREE.Vector3(x, y, z).normalize();
      s.position.copy(d).multiplyScalar(0.6);
      s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
      group.add(s);
    }
    const light = keep(new THREE.MeshBasicMaterial({ color: "#ff3b2f" }));
    const lamp = new THREE.Mesh(lampGeo, light);
    lamp.position.y = 0.62;
    group.add(lamp);
    group.visible = false;
    root.add(group);
    return { group, light, x: 0, z: 0, age: 0, live: false };
  });

  const staveMat = keep(new THREE.MeshStandardMaterial({ color: "#6b4426", roughness: 0.85 }));
  const hoopMat = keep(new THREE.MeshStandardMaterial({ color: "#2b2622", roughness: 0.6, metalness: 0.5 }));
  const barrelGeo = keep(new THREE.CylinderGeometry(0.42, 0.42, 1, 12));
  const hoopGeo = keep(new THREE.CylinderGeometry(0.45, 0.45, 0.08, 12));
  const barrels: Barrel[] = Array.from({ length: 6 }, () => {
    const mesh = new THREE.Group();
    mesh.add(new THREE.Mesh(barrelGeo, staveMat));
    for (const y of [-0.32, 0.32]) {
      const h = new THREE.Mesh(hoopGeo, hoopMat);
      h.position.y = y;
      mesh.add(h);
    }
    mesh.visible = false;
    root.add(mesh);
    const [flame, smoke] = vfx.fire(below, 0.9);
    const f = vfx.toggle(flame);
    f.pause();
    vfx.toggle(smoke).pause();
    return { mesh, flame: f, from: new THREE.Vector3(), to: new THREE.Vector3(), t: 0, live: false };
  });
  const patchGeo = keep(new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2));
  /** Burning oil, drawn once: a dark slick with tongues of yellow-orange fire on it (opaque enough to beat the blue). */
  const fireTex = keep(
    (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 256;
      const g = c.getContext("2d")!;
      const oil = g.createRadialGradient(128, 128, 30, 128, 128, 128);
      oil.addColorStop(0, "rgba(34,22,12,0.8)");
      oil.addColorStop(0.82, "rgba(34,22,12,0.6)");
      oil.addColorStop(1, "rgba(34,22,12,0)");
      g.fillStyle = oil;
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 80; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.pow(Math.random(), 0.7) * 92;
        const x = 128 + Math.cos(a) * r;
        const y = 128 + Math.sin(a) * r;
        const size = 9 + Math.random() * 24;
        const b = g.createRadialGradient(x, y, 0, x, y, size);
        b.addColorStop(0, "rgba(255,230,130,0.95)");
        b.addColorStop(0.45, "rgba(255,124,24,0.85)");
        b.addColorStop(1, "rgba(190,40,0,0)");
        g.fillStyle = b;
        g.beginPath();
        g.arc(x, y, size, 0, Math.PI * 2);
        g.fill();
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })(),
  );
  const patches: Patch[] = Array.from({ length: 4 }, () => {
    // (normal blending: added onto the blue sea, orange turned pink)
    // two layers of the same burning slick, turning against each other, so the fire seems to move
    const mat = keep(new THREE.MeshBasicMaterial({ map: fireTex, transparent: true, opacity: 0, depthWrite: false }));
    const oil = keep(new THREE.MeshBasicMaterial({ map: fireTex, transparent: true, opacity: 0, depthWrite: false }));
    const disc = new THREE.Group();
    const slick = new THREE.Mesh(patchGeo, mat);
    slick.renderOrder = 3;
    const sheet = new THREE.Mesh(patchGeo, oil);
    sheet.position.y = 0.02;
    sheet.scale.setScalar(0.86);
    sheet.rotation.y = 1.7;
    sheet.renderOrder = 4;
    disc.add(slick, sheet);
    disc.visible = false;
    root.add(disc);
    const emitters: Toggle[] = [];
    for (let i = 0; i < 4; i++) {
      const [flame, smoke] = vfx.fire(below, i === 0 ? 3.4 : 2.8);
      const f = vfx.toggle(flame);
      const s = vfx.toggle(smoke);
      f.pause();
      s.pause();
      emitters.push(f, s);
    }
    return { disc, mat, oil, emitters, x: 0, z: 0, age: 0, live: false };
  });
  let nextPatch = 0;
  const ringGeo = keep(new THREE.RingGeometry(0.82, 1, 56).rotateX(-Math.PI / 2));

  // ---- battle damage on the hull: planks snapped at their own
  // points along the grain, splintered ends of fresh wood, flaked paint, sprung seams and splits, a frame showing in the
  // dark inside; grapeshot's small punctures; fire shot's charred, cracked planks. Drawn in hull-damage-art.ts, each with
  // a height map so the light picks out the splinters and the char's scales.
  const artTex = (cv: HTMLCanvasElement, colour: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return keep(t);
  };
  const decalMat = (art: { color: HTMLCanvasElement; bump: HTMLCanvasElement }, bumpScale: number) =>
    keep(new THREE.MeshStandardMaterial({ map: artTex(art.color, true), bumpMap: artTex(art.bump, false), bumpScale, transparent: true, depthWrite: false, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  const breachArt: BreachArt[] = [11, 23, 37].map((seed) => drawBreach(seed));
  const pockArt = drawBreach(53, "pock");
  const burnArt = [71, 89].map((seed) => drawBurn(seed));
  const breachMats = breachArt.map((a) => decalMat(a, 2.4));
  const pockMat = decalMat(pockArt, 2);
  const burnMats = burnArt.map((a) => decalMat(a, 1.8));
  const burnGlow = burnArt.map((a) => artTex(a.glow, true));
  // a mine's blast leaves the wood smouldering in the breach for a few seconds (a round shot doesn't: cold iron); drawn
  // over the whole mark, glowing only in its middle
  const emberTex = canvasTex(128, 96, (g) => {
    g.translate(64, 50);
    g.scale(1, 0.62);
    const e = g.createRadialGradient(0, 0, 2, 0, 0, 34);
    e.addColorStop(0, "rgba(255,200,110,0.9)");
    e.addColorStop(0.4, "rgba(255,110,30,0.6)");
    e.addColorStop(1, "rgba(255,60,0,0)");
    g.fillStyle = e;
    g.fillRect(-64, -80, 128, 160);
  });
  /** Until it is first placed, a mark has no shape. */
  const noShape = keep(new THREE.BufferGeometry());
  /** The shapes of the marks now on the hulls (each made for its hit), let go when the scene goes. */
  const markShapes = new Set<THREE.BufferGeometry>();
  keep({ dispose: () => markShapes.forEach((m) => m.dispose()) });

  /** A hull's triangles in the ship's own frame, flattened once per hull model (marks are projected onto them). */
  const hullTris = new Map<THREE.BufferGeometry, Float32Array>();
  const trianglesOf = (geo: THREE.BufferGeometry) => {
    let t = hullTris.get(geo);
    if (t) return t;
    const pos = geo.getAttribute("position") as THREE.BufferAttribute;
    const idx = geo.index;
    const count = idx ? idx.count : pos.count;
    t = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const j = idx ? idx.getX(i) : i;
      t[i * 3] = pos.getX(j);
      t[i * 3 + 1] = pos.getY(j);
      t[i * 3 + 2] = pos.getZ(j);
    }
    hullTris.set(geo, t);
    return t;
  };
  /** Keeps the part of a polygon (x, y, z triples in the mark's frame) on the inside of one edge of the mark. */
  const clipPoly = (src: Float32Array, count: number, axis: 0 | 1, sign: 1 | -1, limit: number, dst: Float32Array) => {
    let m = 0;
    for (let a = 0; a < count; a++) {
      const b = (a + 1) % count;
      const da = sign * src[a * 3 + axis]! - limit;
      const db = sign * src[b * 3 + axis]! - limit;
      if (da <= 0) {
        dst[m * 3] = src[a * 3]!;
        dst[m * 3 + 1] = src[a * 3 + 1]!;
        dst[m * 3 + 2] = src[a * 3 + 2]!;
        m++;
      }
      if (da <= 0 !== db <= 0) {
        const t = da / (da - db);
        for (let q = 0; q < 3; q++) dst[m * 3 + q] = src[a * 3 + q]! + (src[b * 3 + q]! - src[a * 3 + q]!) * t;
        m++;
      }
    }
    return m;
  };
  const polyA = new Float32Array(36);
  const polyB = new Float32Array(36);
  /**
   * A mark laid onto the hull itself: the
   * hull's triangles that face it, cut to its rectangle (half sizes hw × hh round c, in the frame xA, yA, n), carry its
   * texture. So it follows the hull's curve and ends where the hull ends. `probes` (points in the mark's frame) come back
   * true where they lie on the hull. All in the ship's own frame.
   */
  const projectMark = (tris: Float32Array, c: THREE.Vector3, xA: THREE.Vector3, yA: THREE.Vector3, n: THREE.Vector3, hw: number, hh: number, depth: number, probes: { x: number; y: number }[]) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const onHull = probes.map(() => false);
    for (let i = 0; i < tris.length; i += 9) {
      let out = 0;
      for (let k = 0; k < 3; k++) {
        const px = tris[i + k * 3]! - c.x;
        const py = tris[i + k * 3 + 1]! - c.y;
        const pz = tris[i + k * 3 + 2]! - c.z;
        polyA[k * 3] = px * xA.x + py * xA.y + pz * xA.z;
        polyA[k * 3 + 1] = px * yA.x + py * yA.y + pz * yA.z;
        polyA[k * 3 + 2] = px * n.x + py * n.y + pz * n.z;
      }
      // off the mark altogether, too deep (another surface), or not facing it (the far side, the inside of a rail)
      for (const [axis, lim] of [
        [0, hw],
        [1, hh],
        [2, depth],
      ] as const) {
        if (polyA[axis]! > lim && polyA[3 + axis]! > lim && polyA[6 + axis]! > lim) out = 1;
        if (polyA[axis]! < -lim && polyA[3 + axis]! < -lim && polyA[6 + axis]! < -lim) out = 1;
      }
      if (out) continue;
      const e1x = polyA[3]! - polyA[0]!;
      const e1y = polyA[4]! - polyA[1]!;
      const e1z = polyA[5]! - polyA[2]!;
      const e2x = polyA[6]! - polyA[0]!;
      const e2y = polyA[7]! - polyA[1]!;
      const e2z = polyA[8]! - polyA[2]!;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      if (nz < 0.3 * Math.hypot(nx, ny, nz)) continue;
      // the splinters' roots: on this triangle?
      probes.forEach((p, j) => {
        if (onHull[j]) return;
        const d1 = (p.x - polyA[0]!) * e1y - (p.y - polyA[1]!) * e1x;
        const d2 = (p.x - polyA[3]!) * (polyA[7]! - polyA[4]!) - (p.y - polyA[4]!) * (polyA[6]! - polyA[3]!);
        const d3 = (p.x - polyA[6]!) * -e2y - (p.y - polyA[7]!) * -e2x;
        onHull[j] = (d1 <= 0 && d2 <= 0 && d3 <= 0) || (d1 >= 0 && d2 >= 0 && d3 >= 0);
      });
      let m = clipPoly(polyA, 3, 0, 1, hw, polyB);
      m = clipPoly(polyB, m, 0, -1, hw, polyA);
      m = clipPoly(polyA, m, 1, 1, hh, polyB);
      m = clipPoly(polyB, m, 1, -1, hh, polyA);
      for (let j = 1; j + 1 < m; j++) {
        for (const q of [0, j, j + 1]) {
          const lx = polyA[q * 3]!;
          const ly = polyA[q * 3 + 1]!;
          const lz = polyA[q * 3 + 2]! + 0.004;
          pos.push(c.x + lx * xA.x + ly * yA.x + lz * n.x, c.y + lx * xA.y + ly * yA.y + lz * n.y, c.z + lx * xA.z + ly * yA.z + lz * n.z);
          uv.push(lx / (2 * hw) + 0.5, ly / (2 * hh) + 0.5);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return { geo, onHull };
  };
  /**
   * A splinter: a flat sliver of plank with a torn point, lying along +x from its foot at the origin (unit length and
   * width, unit thickness along z; each one is scaled to its size).
   */
  const shardGeo = keep(
    (() => {
      const sh = new THREE.Shape();
      sh.moveTo(0, -0.5);
      sh.lineTo(0.62, -0.5);
      sh.lineTo(1, -0.08);
      sh.lineTo(0.8, 0.12);
      sh.lineTo(0.7, 0.5);
      sh.lineTo(0, 0.5);
      sh.closePath();
      return new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
    })(),
  );
  const shardMat = keep(new THREE.MeshStandardMaterial({ color: "#7a5a38", roughness: 0.92, flatShading: true }));
  /**
   * A mark on the hull: a breach (with splinters and embers) or, `burn`, fire shot's charred patch with glowing cracks.
   * The mark and its glow are shaped to the hull where it strikes (in the ship's frame); the splinters stand in `group`,
   * placed at the hit.
   */
  const makeBreach = (parent: THREE.Object3D, burn = false): Breach => {
    const group = new THREE.Group();
    const decal = new THREE.Mesh(noShape, burn ? burnMats[0]! : breachMats[0]!);
    // drawn before every other see-through thing: the sea (which writes no depth) then covers the part of a mark below
    // the waterline as it covers the hull, and smoke drifting in front of a mark stays in front (the
    // marks looked as if they lay on the sea)
    decal.renderOrder = -2;
    const ember = keep(new THREE.MeshBasicMaterial({ map: burn ? burnGlow[0]! : emberTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    const glow = new THREE.Mesh(noShape, ember);
    glow.renderOrder = -1;
    const shards = burn ? [] : Array.from({ length: 4 }, () => new THREE.Mesh(shardGeo, shardMat));
    if (shards.length) group.add(...shards);
    for (const o of [group, decal, glow]) {
      o.visible = false;
      parent.add(o);
    }
    return { group, decal, glow, shards, ember, age: 99 };
  };

  // ---- the treasure chest a sunk navy ship leaves: a banded sea chest with a gold lock, bobbing
  // where she went down, with a golden glow and a beam of light so it is seen from afar
  const chestWood = keep(new THREE.MeshStandardMaterial({ color: "#6e4524", roughness: 0.85, flatShading: true }));
  const chestIron = keep(new THREE.MeshStandardMaterial({ color: "#2f2b27", roughness: 0.45, metalness: 0.6, flatShading: true }));
  const chestGold = keep(new THREE.MeshStandardMaterial({ color: "#f2c44c", emissive: "#5a3c08", roughness: 0.3, metalness: 0.85, flatShading: true }));
  const glowTex = canvasTex(64, 64, (g) => {
    const e = g.createRadialGradient(32, 32, 1, 32, 32, 31);
    e.addColorStop(0, "rgba(255,236,160,1)");
    e.addColorStop(0.35, "rgba(255,196,70,0.55)");
    e.addColorStop(1, "rgba(255,170,40,0)");
    g.fillStyle = e;
    g.fillRect(0, 0, 64, 64);
  });
  const beamTex = canvasTex(8, 128, (g) => {
    const e = g.createLinearGradient(0, 128, 0, 0);
    e.addColorStop(0, "rgba(255,214,110,0.75)");
    e.addColorStop(0.5, "rgba(255,200,90,0.22)");
    e.addColorStop(1, "rgba(255,200,90,0)");
    g.fillStyle = e;
    g.fillRect(0, 0, 8, 128);
  });
  const treasure = (() => {
    const group = new THREE.Group();
    const box = new THREE.Group();
    const W = 1.5;
    const D = 1;
    const H = 0.78;
    const body = new THREE.Mesh(keep(new THREE.BoxGeometry(W, H, D)), chestWood);
    body.position.y = H / 2;
    // the lid: half a log along the chest
    const lid = new THREE.Mesh(keep(new THREE.CylinderGeometry(D / 2, D / 2, W, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2)), chestWood);
    lid.position.y = H;
    box.add(body, lid);
    // iron bands over the body and the lid, and iron corners
    const bandGeo = keep(new THREE.BoxGeometry(0.09, H + 0.02, D + 0.04));
    const archGeo = keep(new THREE.TorusGeometry(D / 2 + 0.015, 0.045, 4, 14, Math.PI).rotateY(Math.PI / 2));
    for (const x of [-W * 0.33, W * 0.33]) {
      const band = new THREE.Mesh(bandGeo, chestIron);
      band.position.set(x, H / 2, 0);
      const arch = new THREE.Mesh(archGeo, chestIron);
      arch.position.set(x, H, 0);
      box.add(band, arch);
    }
    const rimGeo = keep(new THREE.BoxGeometry(W + 0.04, 0.07, D + 0.04));
    const rim = new THREE.Mesh(rimGeo, chestIron);
    rim.position.y = H - 0.02;
    box.add(rim);
    // the lock
    const lock = new THREE.Mesh(keep(new THREE.BoxGeometry(0.22, 0.26, 0.08)), chestGold);
    lock.position.set(0, H - 0.08, D / 2 + 0.04);
    const hasp = new THREE.Mesh(keep(new THREE.TorusGeometry(0.07, 0.02, 4, 10)), chestGold);
    hasp.position.set(0, H + 0.08, D / 2 + 0.05);
    box.add(lock, hasp);
    box.scale.setScalar(1.6);
    // the glow round it and the beam above
    const halo = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 })));
    halo.scale.setScalar(6.5);
    halo.position.y = 0.5;
    const beamMat = keep(new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0.85 }));
    const beam = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.55, 1.1, 16, 16, 1, true)), beamMat);
    beam.position.y = 9.4;
    // drawn after the sea (which writes no depth and would paint over them)
    halo.renderOrder = 6;
    beam.renderOrder = 6;
    group.add(box, halo, beam);
    group.visible = false;
    root.add(group);
    return { group, box, halo, beam, beamMat };
  })();

  const SCORCH = new THREE.Color(0.42, 0.34, 0.28);
  const GRIME = new THREE.Color(0.55, 0.5, 0.44);
  const WHITE = new THREE.Color(1, 1, 1);
  const HIT_GLOW = new THREE.Color(1, 0.32, 0.08);

  /**
   * The ship's own copies of its materials: the shared ones serve every ship on the island, so a battle ship takes
   * clones (keeping their shader hooks: flutter, window glow) that damage can darken and flash.
   */
  const ownMaterials = (group: THREE.Object3D) => {
    const copies = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    const mats = { hull: [] as THREE.MeshStandardMaterial[], sail: [] as THREE.MeshStandardMaterial[] };
    // only the ship's own meshes (hull, sails), not the crew standing on it, who share the hull's material
    group.children.forEach((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !(mesh.material instanceof THREE.MeshStandardMaterial) || !mesh.material.vertexColors) return;
      const orig = mesh.material;
      let copy = copies.get(orig);
      if (!copy) {
        copy = keep(orig.clone());
        copy.onBeforeCompile = orig.onBeforeCompile;
        copy.customProgramCacheKey = orig.customProgramCacheKey;
        copies.set(orig, copy);
        // sails: matt, two-sided, smooth-shaded; the rest (hull, castles, spars) takes the scorch
        if (orig.side === THREE.DoubleSide && !orig.flatShading && orig.roughness > 0.9) mats.sail.push(copy);
        else mats.hull.push(copy);
      }
      mesh.material = copy;
    });
    return mats;
  };

  // ---- ships: a model per look, built when first needed and reused by any ship of that look --------------------------
  const free = new Map<string, Vessel[]>();
  const lookKey = (type: NpcType | null, cls: ShipClassId, lord?: LordId) => (type === null ? `player:${cls}` : type === "navy" ? `navy:${cls}` : type === "lord" ? `lord:${lord}` : type);
  const makeVessel = (key: string, cls: ShipClassId, type: NpcType | null, lord?: LordId): Vessel => {
    const role: Vessel["role"] = type === null ? "player" : "enemy";
    const art = SHIP_LOOK[ART[cls]];
    // a lord's ship: her own look, under the Jolly Roger
    const lordLook = type === "lord" && lord ? lordById(lord).look : null;
    const npcLook = lordLook
      ? { spec: { kind: lordLook.kind, paint: lordLook.paint, sail: lordLook.sail, trim: lordLook.trim, strakes: lordLook.strakes, ghostly: lordLook.ghostly, dread: lordLook.dread }, scale: lordLook.scale, hands: lordLook.hands }
      : type && type !== "navy" && type !== "lord"
        ? NPC_LOOK[type]
        : null;
    /** The ship's size in battle: its island scale, a mission ship's own. */
    const size = (npcLook ? npcLook.scale : art.scale) * BATTLE_SHIP_SCALE;
    const built =
      type === null
        ? stage.ship(ART[cls], { wake: false, crew: CREW_SHOWN(cls), armed: true })
        : npcLook
          ? stage.ship({ ...npcLook.spec, seed: 911 + key.length * 37 }, { wake: false, crew: npcLook.hands, jolly: type === "lord", blue: type === "royal", armed: true })
          : // the king's navy hunts you: royal-blue sides, white sails, blue pennants, no Jolly Roger
            stage.ship({ kind: art.kind, paint: "#2f5fa8", sail: "#f7f3ea", trim: "#e8c25a", seed: 977, ghostly: art.ghostly }, { wake: false, crew: CREW_SHOWN(cls), jolly: false, blue: true, armed: true });
    built.group.scale.setScalar(size);
    const halfBeam = Math.max(...built.guns.map((g) => Math.abs(g.at.z)), built.length * 0.12) + 0.35;
    const top = Math.max(...built.guns.map((g) => g.at.y), 1.2) + 2.2;
    const spray = vfx.toggle(vfx.bowSpray(built.group, new THREE.Vector3(built.length / 2 + 0.6, 0.25, 0)));
    const spots = built.crew.length ? built.crew : [new THREE.Vector3(0, 1.5, 0)];
    const fireAt = [spots[Math.min(1, spots.length - 1)]!, spots[Math.max(0, spots.length - 2)]!, new THREE.Vector3(built.length * 0.05, top - 1.6, 0)];
    const fires: Fire[] = fireAt.map((spot, i) => {
      const [flame, smoke] = vfx.fire(below, (i === 1 ? 2.6 : 3.2) * size);
      const f = vfx.toggle(flame);
      const s = vfx.toggle(smoke);
      f.pause();
      s.pause();
      return { local: spot.clone().setY(spot.y + 0.2), emitters: [f, s], on: false };
    });
    const mats = ownMaterials(built.group);
    // the hull flattened for marks now, not at the first hit
    trianglesOf((built.group.children[0] as THREE.Mesh).geometry);
    const holes = Array.from({ length: 24 }, () => makeBreach(built.group));
    const burns = Array.from({ length: 10 }, () => makeBreach(built.group, true));
    const hullFires = Array.from({ length: 3 }, () => {
      const [flame, smokeS] = vfx.fire(below, 1.7 * size);
      const fl = vfx.toggle(flame);
      const sm = vfx.toggle(smokeS);
      fl.pause();
      sm.pause();
      return { local: new THREE.Vector3(), emitters: [fl, sm], left: 0 };
    });
    // the sails' own record for tearing: every triangle's centre, and the untorn positions to mend them between battles
    const sailMesh = built.group.children.find((c) => (c as THREE.Mesh).isMesh && mats.sail.includes((c as THREE.Mesh).material as THREE.MeshStandardMaterial)) as THREE.Mesh | undefined;
    let sail: Vessel["sail"] = null;
    if (sailMesh) {
      const pos = sailMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const n = Math.floor(pos.count / 3);
      const centres = new Float32Array(n * 3);
      for (let i = 0; i < n; i++)
        for (let a = 0; a < 3; a++) centres[i * 3 + a] = (pos.array[(i * 3) * 3 + a]! + pos.array[(i * 3 + 1) * 3 + a]! + pos.array[(i * 3 + 2) * 3 + a]!) / 3;
      const reefAttr = sailMesh.geometry.getAttribute("aReef") as THREE.BufferAttribute | undefined;
      sail = { mesh: sailMesh, rest: (pos.array as Float32Array).slice(), centres, torn: new Uint8Array(n), count: 0, reef: reefAttr ? (reefAttr.array as Float32Array) : null, reefNow: 0.32, reefDrawn: -1, countDrawn: -1 };
    }
    const [unusedFlame, smokeSys] = vfx.fire(below, 2.6 * size);
    vfx.toggle(unusedFlame).pause();
    const smoke = vfx.toggle(smokeSys);
    smoke.pause();
    const ringMat = keep(new THREE.MeshBasicMaterial({ color: "#f4fbff", transparent: true, opacity: 0, depthWrite: false }));
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.renderOrder = 3;
    ring.visible = false;
    root.add(ring);
    const v: Vessel = {
      role,
      key,
      npc: null,
      cls,
      stats: BATTLE_CLASSES[cls],
      built,
      state: newShip(BATTLE_CLASSES[cls], HARBOUR_MOUTH.x, HARBOUR_MOUTH.z, HARBOUR_MOUTH.heading),
      half: (built.length / 2) * size,
      beam: halfBeam * size,
      deck: top * size,
      tall: Math.max(top, ...built.flags.map((fl) => fl.pos.y)) * size,
      halfBeam,
      top,
      spray,
      fires,
      ring,
      wake: wakes.create(),
      recoil: 0,
      phase: role === "player" ? 0.3 : 1.9 + rnd() * 3,
      sinkSide: 1,
      sinkEnd: 1,
      sinkFx: { blast: false, blast2: false, debris: false, groan: false, nextSplash: 0 },
      mats,
      holes,
      nextHole: 0,
      listBias: 0,
      fate: null,
      forceFate: null,
      prevHull: BATTLE_CLASSES[cls].hull,
      lastMineAt: -99,
      broken: null,
      flash: 0,
      smoke,
      hurt: { amount: 0, age: 99 },
      hullMesh: built.group.children[0] as THREE.Mesh,
      burns,
      nextBurn: 0,
      hullFires,
      nextHullFire: 0,
      sail,
      crewRoots: (built.group.userData.crew as THREE.Object3D[] | undefined) ?? [],
    };
    built.group.visible = false;
    spray.pause();
    return v;
  };

  const douse = (v: Vessel) => {
    for (const f of v.fires) {
      f.on = false;
      for (const e of f.emitters) e.pause();
    }
  };

  /** A steamship's funnels smoke while she is out, and stop when she is put away. */
  const stackSmoke = (v: Vessel, on: boolean) => ((v.built.group.userData.stackSmoke ?? []) as { play(): void; pause(): void }[]).forEach((t) => (on ? t.play() : t.pause()));

  /** A model put away: hidden, its fires out. */
  const stow = (v: Vessel) => {
    mend(v);
    stackSmoke(v, false);
    wakes.reset(v.wake);
    v.built.group.visible = false;
    v.spray.pause();
    v.ring.visible = false;
    v.smoke.pause();
    douse(v);
    for (const hf of v.hullFires) {
      hf.left = 0;
      for (const e of hf.emitters) e.pause();
    }
  };

  /** A model made good as new for a ship going out: no holes, burns or tears, her colours clean. */
  const freshen = (v: Vessel) => {
    for (const h of [...v.holes, ...v.burns]) {
      h.group.visible = false;
      h.decal.visible = false;
      h.glow.visible = false;
      h.age = 99;
    }
    v.nextBurn = 0;
    for (const hf of v.hullFires) {
      hf.left = 0;
      for (const e of hf.emitters) e.pause();
    }
    if (v.sail) {
      const pos = v.sail.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      (pos.array as Float32Array).set(v.sail.rest);
      pos.needsUpdate = true;
      v.sail.torn.fill(0);
      v.sail.count = 0;
      v.sail.reefDrawn = -1;
    }
    v.nextHole = 0;
    v.listBias = 0;
    mend(v);
    v.fate = null;
    v.forceFate = null;
    v.prevHull = v.stats.hull;
    v.lastMineAt = -99;
    v.flash = 0;
    v.hurt = { amount: 0, age: 99 };
    v.smoke.pause();
    v.ring.visible = false;
    douse(v);
    for (const m of v.mats.hull) m.emissive.setRGB(0, 0, 0);
    v.built.group.visible = true;
    v.spray.play();
    v.recoil = 0;
    v.sinkSide = rnd() < 0.5 ? 1 : -1;
    v.sinkEnd = rnd() < 0.5 ? 1 : -1;
    v.sinkFx = { blast: false, blast2: false, debris: false, groan: false, nextSplash: 0 };
    stackSmoke(v, true);
  };

  /** A model for a ship coming into view (reused if one of that look is put away), made fresh. */
  const takeOut = (cls: ShipClassId, type: NpcType | null, lord?: LordId) => {
    const key = lookKey(type, cls, lord);
    const v = free.get(key)?.pop() ?? makeVessel(key, cls, type, lord);
    freshen(v);
    return v;
  };
  const putAway = (v: Vessel) => {
    stow(v);
    if (v.npc) v.npc.vessel = null;
    v.npc = null;
    const list = free.get(v.key) ?? [];
    list.push(v);
    free.set(v.key, list);
  };

  const clearSea = () => {
    for (const b of allBalls) {
      b.owner = null;
      b.mesh.visible = false;
    }
    for (const m of mines) {
      m.live = false;
      m.group.visible = false;
    }
    for (const b of barrels) {
      b.live = false;
      b.mesh.visible = false;
      b.flame.pause();
    }
    for (const p of patches) {
      p.live = false;
      p.disc.visible = false;
      for (const e of p.emitters) e.pause();
    }
    for (const f of floaters) {
      f.age = 99;
      f.mesh.visible = false;
    }
  };

  /**
   * The chest afloat: what it holds (drawn when its ship went down or was boarded), whether it is up and floating, done
   * (taken or sunk), the Diamonds taken, where it floats, and how long it has floated (`age`) or since it went (`gone`). Chests
   * waiting their turn (two ships down at once) float up one after another.
   */
  const loot = { roll: null as ChestRoll | null, live: false, done: true, taken: 0, x: 0, z: 0, age: 0, gone: 99 };
  const chestQueue: { roll: ChestRoll; x: number; z: number; at: number }[] = [];
  const hideChest = () => {
    loot.roll = null;
    loot.live = false;
    loot.done = true;
    loot.taken = 0;
    loot.gone = 99;
    chestQueue.length = 0;
    treasure.group.visible = false;
  };

  // ---- the open sea's ships: navy patrols in their waters, the missions' ships, and the board of missions -------------
  let playerCls: ShipClassId = "galleon";
  let nextId = 1;
  const npcs: Npc[] = [];
  const runs: MissionRun[] = [];
  const timers: { at: number; run: () => void }[] = [];
  const later = (seconds: number, run: () => void) => timers.push({ at: clock + seconds, run });
  /** No fast travel with a ship coming for the captain (nor once he is going down). */
  const travelOpen = () => !!player && phase === "fight" && player.state.sinking === null && !npcs.some((n) => n.engaged && !n.struck && n.state.sinking === null && n.type !== "packet" && n.type !== "treasure");
  /** Puts the captain's ship at a point at once: under battle sails, the shot in the air gone, the camera there with her. */
  const jump = (x: number, z: number, heading: number, label: string) => {
    if (!player || !travelOpen()) {
      o.onEvent({ kind: "travel", text: "A ship is coming for you: no travel until you are clear.", tone: "bad" });
      return false;
    }
    const p = player.state;
    resortLands();
    p.x = x;
    p.z = z;
    p.heading = heading;
    // she arrives lying still, sails furled: the captain makes sail
    p.speed = 0;
    p.rudder = 0;
    p.aground = false;
    input.wheel = 0;
    input.sail = 0;
    for (const b of allBalls) {
      b.owner = null;
      b.mesh.visible = false;
    }
    look.yaw = 0;
    look.auto = 0;
    cam.snap = true;
    o.onEvent({ kind: "travel", text: `Arrived: ${label}`, tone: "good" });
    return true;
  };
  /** Half a ship's length before her model is built (it is then measured). */
  const halfOf = (n: Npc) => n.vessel?.half ?? 2 + n.stats.hull / 45;

  const makeNpc = (type: NpcType, x: number, z: number, heading: number, extra: Partial<Npc>): Npc => {
    const base = BATTLE_CLASSES[playerCls];
    const lordDef = extra.lord ? lordById(extra.lord.id) : null;
    const stats = lordDef && extra.lord ? lordStats(lordDef, base, extra.lord.role) : type === "navy" ? base : npcStats(type, base);
    const n: Npc = {
      id: nextId++,
      type,
      stats,
      state: newShip(stats, x, z, heading),
      skill: lordDef ? lordDef.skill : NPCS[type].skill,
      lord: null,
      region: null,
      mission: null,
      charge: null,
      engaged: false,
      struck: false,
      boarded: false,
      boarding: 0,
      vessel: null,
      gone: false,
      chestDone: false,
      guard: null,
      ...extra,
    };
    npcs.push(n);
    return n;
  };

  const spawnPatrol = (region: keyof typeof ENCOUNTERS) => {
    // a little way along her loop, so she is under way
    const p = patrolPoint(region, clock);
    const q = patrolPoint(region, clock + 4);
    makeNpc("navy", p.x, p.z, bearing(p.x, p.z, q.x, q.z), { region, skill: patrolSkill(region) });
  };

  // ---- the harbours: every town and fort can be taken. 1–3 ships guard each; they and the fort's guns
  // answer whoever attacks it; whoever beats the guards and brings the fort down takes the town. Taken, it stays the
  // captain's a while (TAKEN_MS), then the crown takes it back. -------------------------------------------------------------
  let held: HeldMap = loadHeld();
  const siteRuns: SiteRun[] = harbourSites().map((site) => ({ site, hp: SITE_BROADSIDES[site.kind], max: SITE_BROADSIDES[site.kind], state: held[site.id] ? "taken" : "calm", guards: [], spawned: false, calmAt: 0, nextVolley: 0, fallen: !!held[site.id], raiders: [], raidOut: false, raidTold: false }));
  // development aid: the harbours as fought, for the console and the tests
  if (process.env.NODE_ENV !== "production") (globalThis as unknown as { __harbours?: SiteRun[] }).__harbours = siteRuns;
  /** The forts as drawn (set by buildIsles): restored whole, or shown in ruins. */
  let drawFort: (run: SiteRun, live?: boolean) => void = () => {};
  let showBar: (run: SiteRun, on: boolean) => void = () => {};
  let showAlarm: (run: SiteRun, on: boolean) => void = () => {};
  /**
   * A port the captain holds: when its time comes the crown attacks it — he is told, a mark goes up over it — and its
   * squadron lies off the fort; beat it and the port is his until the next attack; leave it and at the end of the attack
   * the crown has it back (walls rebuilt, guards back).
   */
  const tendHeld = (run: SiteRun, d: number, now: number, alive: boolean) => {
    const h = held[run.site.id];
    const status = h ? heldStatus(h, now) : "lost";
    if (status === "held") return;
    if (status === "lost") {
      for (const r of run.raiders) if (!r.gone && r.state.sinking === null) removeNpc(r);
      run.raiders = [];
      run.raidOut = false;
      run.raidTold = false;
      const { held: left } = settleHeld(now);
      held = left;
      delete held[run.site.id];
      run.state = "calm";
      run.hp = run.max;
      run.fallen = false;
      drawFort(run, false);
      o.onEvent({ kind: "harbour", name: run.site.name, site: run.site.kind, result: "lost", guards: 0, xp: 0 });
      return;
    }
    // under attack
    if (!run.raidTold) {
      run.raidTold = true;
      o.onEvent({ kind: "harbour", name: run.site.name, site: run.site.kind, result: "attacked", guards: RAID_SHIPS[run.site.kind], xp: 0 });
    }
    if (!run.raidOut && d < 1500 && alive) {
      run.raidOut = true;
      run.raiders = [];
      const n = RAID_SHIPS[run.site.kind];
      for (let i = 0; i < n; i++) {
        const c = stationOf(run.site, i, n);
        if (aground(c.x, c.z)) continue;
        const r = makeNpc("navy", c.x, c.z, Math.atan2(run.site.ox, -run.site.oz), { raid: run, station: i, skill: ENCOUNTERS.privateer_hunter.ai });
        run.raiders.push(r);
      }
    }
    if (run.raidOut && d > 2600 && run.raiders.every((r) => !r.engaged)) {
      for (const r of run.raiders) if (!r.gone && r.state.sinking === null) removeNpc(r);
      run.raiders = [];
      run.raidOut = false;
    }
    // beaten off: the port stays his, the crown comes again later
    if (run.raidOut && run.raiders.length && run.raiders.every((r) => r.gone || r.struck || r.state.sinking !== null)) {
      // (the tribute stopped when the squadron came; it runs again from now)
      held = { ...accrueTribute(loadHeld(), now), [run.site.id]: { since: h!.since, attackAt: nextAttack(now), paidTo: now } };
      saveHeld(held);
      run.raiders = [];
      run.raidOut = false;
      run.raidTold = false;
      o.onEvent({ kind: "harbour", name: run.site.name, site: run.site.kind, result: "defended", guards: 0, xp: DEFEND_XP[run.site.kind] });
    }
  };
  /** A stand-in owner for the forts' shot (it can only hit the captain). */
  const fortGun = { role: "enemy", npc: null } as unknown as Vessel;
  const guardsLeft = (run: SiteRun) => run.guards.filter((g) => !g.gone && !g.struck && g.state.sinking === null);
  const alertSite = (run: SiteRun) => {
    if (run.state !== "calm") {
      run.calmAt = 0;
      return;
    }
    run.state = "alert";
    run.calmAt = 0;
    run.nextVolley = clock + 1.5;
    for (const g of guardsLeft(run)) g.engaged = true;
    o.onEvent({ kind: "harbour", name: run.site.name, site: run.site.kind, result: "alert", guards: guardsLeft(run).length, xp: 0 });
  };
  /**
   * Where a harbour's guards keep station ("the guard ships should be lying in front of the fort when I
   * first get there"): in a line abreast just off the fort's sea face, 45 m apart — out in clear water if it is shoal there.
   */
  const GUARD_OFF = 55;
  const stationOf = (site: HarbourSite, i: number, n: number) => {
    const tx = -site.oz;
    const tz = site.ox;
    const along = (i - (n - 1) / 2) * 45;
    for (let out = site.half + GUARD_OFF; out < site.half + GUARD_OFF + 200; out += 15) {
      const x = site.fx + site.ox * out + tx * along;
      const z = site.fz + site.oz * out + tz * along;
      if (!aground(x, z) && !aground(x + site.ox * 12, z + site.oz * 12)) return { x, z };
    }
    return { x: site.fx + site.ox * (site.half + GUARD_OFF + 200) + tx * along, z: site.fz + site.oz * (site.half + GUARD_OFF + 200) + tz * along };
  };
  /** Where a captain travelling to a harbour arrives: out in its roads, some 170 m beyond its guard's line, facing the fort. */
  const harbourArrival = (st: HarbourSite) => {
    for (let out = st.half + GUARD_OFF + 170; out < st.half + GUARD_OFF + 520; out += 25) {
      const ax = st.fx + st.ox * out;
      const az = st.fz + st.oz * out;
      let clear = !aground(ax, az);
      for (let k = 0; k < 6 && clear; k++) clear = !aground(ax + Math.cos(k) * 30, az + Math.sin(k) * 30);
      if (clear) return { x: ax, z: az, h: bearing(ax, az, st.fx, st.fz) };
    }
    return null;
  };
  const spawnGuards = (run: SiteRun) => {
    run.spawned = true;
    run.guards = [];
    const n = run.site.guards;
    for (let i = 0; i < n; i++) {
      const c = stationOf(run.site, i, n);
      if (aground(c.x, c.z)) continue;
      // broadside on to the sea, guns towards whoever comes
      const g = makeNpc("navy", c.x, c.z, Math.atan2(run.site.ox, -run.site.oz), { guard: run, skill: ENCOUNTERS.privateer_hunter.ai });
      g.station = i;
      run.guards.push(g);
    }
  };
  const takeSite = (run: SiteRun) => {
    run.state = "taken";
    const now = Date.now();
    held = { ...loadHeld(), [run.site.id]: { since: now, attackAt: nextAttack(now) } };
    saveHeld(held);
    drawFort(run);
    const c = { x: run.site.sx + run.site.ox * 40, z: run.site.sz + run.site.oz * 40 };
    offerChest(SITE_CHEST[run.site.kind], c.x, c.z, CHEST.risesAfter);
    tally.missions++;
    o.onEvent({ kind: "harbour", name: run.site.name, site: run.site.kind, result: "taken", guards: 0, xp: SITE_XP[run.site.kind] });
  };
  /** A harbour's guns fire a volley at the captain: from the fort's walls, led onto where she will be. */
  const fortVolley = (run: SiteRun) => {
    if (!player) return;
    const g = FORT_GUNS[run.site.kind];
    const p = player.state;
    const ground = groundOf(run.site);
    const f = forward(p.heading);
    for (let i = 0; i < g.balls; i++) {
      const b = balls.round.find((x) => !x.owner);
      if (!b) return;
      const u = (i / Math.max(1, g.balls - 1) - 0.5) * run.site.half * 1.6;
      const mx = run.site.fx + run.site.ox * run.site.half - run.site.oz * u;
      const mz = run.site.fz + run.site.oz * run.site.half + run.site.ox * u;
      const muzzle = new THREE.Vector3(mx, ground(mx, mz) + FORT_WALL_H - 0.5, mz);
      let px = p.x;
      let pz = p.z;
      let d = 0;
      for (let k = 0; k < 3; k++) {
        d = Math.hypot(px - mx, pz - mz);
        const T = d / BALL_SPEED;
        px = p.x + f.x * p.speed * T;
        pz = p.z + f.z * p.speed * T;
      }
      const a = Math.atan2(pz - mz, px - mx) + (rnd() - 0.5) * 0.08;
      const dist = d * (1 + (rnd() - 0.5) * 0.16);
      const T = dist / BALL_SPEED;
      const vy = (player.deck * 0.6 - muzzle.y + 0.5 * GRAVITY * T * T) / T;
      b.owner = fortGun;
      b.share = g.share;
      b.age = 0;
      b.pos.copy(muzzle);
      b.vel.set(Math.cos(a) * BALL_SPEED, vy, Math.sin(a) * BALL_SPEED);
      b.mesh.visible = true;
      const dir = new THREE.Vector3(Math.cos(a), 0.05, Math.sin(a));
      pending.push({
        at: clock + i * 0.12,
        run: () => {
          gunfire(muzzle, dir);
          muzzleFire(muzzle, dir, 1.3);
          sfx.boom(earVol(muzzle) * 0.6);
        },
      });
    }
  };
  /** The harbours this step: guards out when the captain comes near (home when he is far), alerts calming, guns, the taking. */
  const tendSites = () => {
    if (!player) return;
    const p = player.state;
    const alive = phase === "fight" && p.sinking === null;
    const now = Date.now();
    for (const run of siteRuns) {
      const d = Math.hypot(p.x - run.site.fx, p.z - run.site.fz);
      if (run.state === "taken") tendHeld(run, d, now, alive);
      showAlarm(run, run.state === "taken" && !!held[run.site.id] && heldStatus(held[run.site.id]!, now) === "attacked");
      showBar(run, d < 900 && run.state !== "taken" && (run.state === "alert" || run.hp < run.max));
      if (run.state !== "taken" && !run.spawned && d < 1500 && alive) spawnGuards(run);
      if (run.spawned && run.state === "calm" && d > 2600) {
        for (const g of run.guards) if (!g.gone && g.state.sinking === null) removeNpc(g);
        run.guards = [];
        run.spawned = false;
      }
      if (run.state === "alert") {
        // left behind (or the captain is down): it calms, its walls are mended, its guards go back to their station
        if (d > 1800 || !alive) {
          if (!run.calmAt) run.calmAt = clock + 25;
          if (clock >= run.calmAt) {
            run.state = "calm";
            run.hp = run.max;
            run.fallen = false;
            drawFort(run, false);
            for (const g of run.guards) g.engaged = false;
          }
        } else run.calmAt = 0;
        if (alive && !run.fallen && d - run.site.half < ammoRange(player.stats, "round") * FORT_GUNS[run.site.kind].reach && clock >= run.nextVolley) {
          run.nextVolley = clock + FORT_GUNS[run.site.kind].every;
          fortVolley(run);
        }
        if (alive && run.fallen && guardsLeft(run).length === 0) takeSite(run);
      }
    }
  };
  /** The captain's ball reaching a fort: it strikes the walls (true), wearing the fort down; it falls at nothing left. */
  const hitFort = (b: { pos: THREE.Vector3; kind: Ammo; share: number }) => {
    for (const run of siteRuns) {
      if (run.state === "taken" || run.fallen) continue;
      if (Math.abs(b.pos.x - run.site.fx) > 60 || Math.abs(b.pos.z - run.site.fz) > 60) continue;
      if (!inFort(run.site, b.pos.x, b.pos.z)) continue;
      const foot = groundOf(run.site)(b.pos.x, b.pos.z);
      if (b.pos.y > foot + FORT_WALL_H + 3) continue;
      alertSite(run);
      run.hp -= stoneHit(b.kind as "round", b.share);
      hitWood(b.pos.clone(), new THREE.Vector3(run.site.ox, 0.6, run.site.oz));
      sfx.hit(earVol(b.pos) * 0.8);
      tally.hits++;
      if (run.hp > 1e-6) drawFort(run);
      if (run.hp <= 1e-6) {
        run.hp = 0;
        run.fallen = true;
        drawFort(run);
        const at = new THREE.Vector3(run.site.fx, foot + 3, run.site.fz);
        blast(at);
        sfx.blast(earVol(at));
        o.onEvent({ kind: "harbour", name: run.site.name, site: run.site.kind, result: "fallen", guards: guardsLeft(run).length, xp: 0 });
        if (guardsLeft(run).length === 0) takeSite(run);
      }
      return true;
    }
    return false;
  };
  /** The nearest standing fort in a broadside's arc and reach, for the captain's gun captains to lay on. */
  const fortInArc = (mx: number, mz: number, beam: number, range: number) => {
    let best: { d: number; a: number; y: number } | null = null;
    for (const run of siteRuns) {
      if (run.state === "taken" || run.fallen) continue;
      // aim at the near face of the walls
      const fx = run.site.fx + run.site.ox * run.site.half * 0.7;
      const fz = run.site.fz + run.site.oz * run.site.half * 0.7;
      const d = Math.hypot(fx - mx, fz - mz);
      if (d > range) continue;
      const a = Math.atan2(fz - mz, fx - mx);
      if (Math.abs(angleDiff(a, beam)) > FIRING_ARC) continue;
      if (!best || d < best.d) best = { d, a, y: groundOf(run.site)(fx, fz) + FORT_WALL_H * 0.55 };
    }
    return best;
  };

  const postMission = (kind: MissionKind) => {
    const def = MISSIONS[kind];
    const from = player ? { x: player.state.x, z: player.state.z } : HARBOUR_MOUTH;
    const plan = planMission(kind, from, aground, rnd);
    const run: MissionRun = { id: nextId++, kind, plan, target: null as unknown as Npc, escorts: [], status: "open", ended: 0 };
    run.target = makeNpc(def.target, plan.x, plan.z, plan.heading, { mission: run });
    const f = forward(plan.heading);
    for (let i = 0; i < def.escorts; i++) {
      const side = i % 2 ? 1 : -1;
      const ex = plan.x - f.x * 34 - f.z * side * 28;
      const ez = plan.z - f.z * 34 + f.x * side * 28;
      // the king's ship sails with a veteran escort, the treasure galleon with a crack crew
      run.escorts.push(makeNpc("navy", ex, ez, plan.heading, { mission: run, charge: run.target, skill: ENCOUNTERS[kind === "royal" ? "storm_blockade" : "privateer_hunter"].ai }));
    }
    const at = runs.findIndex((r) => r.kind === kind);
    if (at >= 0) runs[at] = run;
    else runs.push(run);
    if (phase === "fight") o.onEvent({ kind: "posted", mission: kind });
  };

  /** The lord of the Black Tide out now and her company; the seals taken this voyage (on top of the captain's record). */
  let lordOut: { def: LordDef; ships: Npc[]; done: boolean } | null = null;
  const sealsThisVoyage: LordId[] = [];
  /** The next lord comes out in her waters: cruising round her lair, her twin beside her, her escorts on her quarters. */
  const postLord = () => {
    const def = nextLord([...(o.lordsTaken?.() ?? []), ...sealsThisVoyage]);
    if (!def) {
      lordOut = null;
      return;
    }
    const c = lairOf(def);
    const h = rnd() * Math.PI * 2;
    const f = forward(h);
    const lord = makeNpc("lord", c.x + Math.cos(h) * LAIR_LOOP, c.z + Math.sin(h) * LAIR_LOOP, h + Math.PI / 2, { lord: { id: def.id, role: "lord" } });
    const ships = [lord];
    if (def.company.twin) ships.push(makeNpc("lord", lord.state.x - f.x * 40, lord.state.z - f.z * 40, lord.state.heading, { lord: { id: def.id, role: "twin" } }));
    for (let i = 0; i < def.company.escorts; i++) {
      const side = i % 2 ? 1 : -1;
      ships.push(makeNpc("lord", lord.state.x - f.x * 34 - f.z * side * 28, lord.state.z - f.z * 34 + f.x * side * 28, lord.state.heading, { lord: { id: def.id, role: "escort" }, charge: lord }));
    }
    lordOut = { def, ships, done: false };
  };

  /** A mission ends: done or failed; its escorts go back to patrolling the waters they are in; the next is posted later. */
  const endMission = (run: MissionRun, result: "done" | "failed", why: string) => {
    if (run.status === "done" || run.status === "failed") return;
    run.status = result;
    run.ended = clock;
    for (const e of run.escorts) {
      e.mission = null;
      e.charge = null;
      e.region = regionAt(e.state.x, e.state.z);
    }
    if (result === "done") tally.missions++;
    o.onEvent({ kind: "mission", mission: run.kind, result, xp: result === "done" ? MISSIONS[run.kind].xp : 0, why });
    later(MISSION_RESPAWN, () => phase === "fight" && postMission(run.kind));
  };

  /** A chest for a sunk or boarded ship, drawn now within the day's chests (null: none left today), floated at (x, z). */
  const offerChest = (odds: readonly [number, number, number, number, number], x: number, z: number, delay: number) => {
    const roll = o.drawChest(odds);
    if (roll) chestQueue.push({ roll, x, z, at: clock + delay });
  };

  const removeNpc = (n: Npc) => {
    n.gone = true;
    if (n.vessel) putAway(n.vessel);
    const i = npcs.indexOf(n);
    if (i >= 0) npcs.splice(i, 1);
  };

  /**
   * The home island's harbour without the ship the captain is sailing ("it's silly to see my own ship
   * in the harbour — I'm sailing her"): one ship of that class leaves her berth.
   */
  const showHome = (cls: ShipClassId) => {
    if (!o.home) return;
    const art = SHIP_ART[cls];
    const i = o.home.ships.findIndex((s) => s.art === art);
    api.setView({ ...o.home, ships: i < 0 ? o.home.ships : o.home.ships.filter((_, k) => k !== i) });
  };
  const placeAtStart = (cls: ShipClassId) => {
    showHome(cls);
    hideChest();
    for (const n of [...npcs]) removeNpc(n);
    runs.length = 0;
    timers.length = 0;
    lordOut = null;
    sealsThisVoyage.length = 0;
    const settled = settleHeld(Date.now());
    held = settled.held;
    for (const id of settled.lost) {
      const site = siteRuns.find((r) => r.site.id === id)?.site;
      if (site) later(1, () => o.onEvent({ kind: "harbour", name: site.name, site: site.kind, result: "lost", guards: 0, xp: 0 }));
    }
    for (const run of siteRuns) {
      run.guards = [];
      run.spawned = false;
      run.calmAt = 0;
      run.raiders = [];
      run.raidOut = false;
      run.raidTold = false;
      run.hp = run.max;
      run.state = held[run.site.id] ? "taken" : "calm";
      run.fallen = run.state === "taken";
      drawFort(run, false);
    }
    if (player) putAway(player);
    clearSea();
    playerCls = cls;
    player = takeOut(cls, null);
    player.stats = withCrew(BATTLE_CLASSES[cls], crewQuality);
    // off the mouth of the harbour, heading out to sea; the wind from a random quarter
    player.state = newShip(player.stats, HARBOUR_MOUTH.x, HARBOUR_MOUTH.z, HARBOUR_MOUTH.heading);
    enemy = null;
    spy.on = false;
    world.wind = rnd() * Math.PI * 2;
    input.wheel = 0;
    input.sail = 2;
    look.yaw = 0;
    look.auto = 0;
    cam.snap = true;
  };

  // ---- gunnery -------------------------------------------------------------------------------------------------------
  const earVol = (p: THREE.Vector3) => (player ? 1 / (1 + Math.hypot(p.x - player.state.x, p.z - player.state.z) / 35) : 0.5);
  const other = (v: Vessel) => (v === player ? enemy : player);
  /** The ships drawn now (near the captain), the captain's first. */
  const drawn = (): Vessel[] => {
    const out: Vessel[] = player ? [player] : [];
    for (const n of npcs) if (n.vessel) out.push(n.vessel);
    return out;
  };

  const broadside = (v: Vessel, side: Side) => {
    // the captain can fire whenever he likes, with no ship near: the guns go off square off the beam
    const foe = other(v);
    const guns = v.built.guns.filter((g) => g.side === side);
    if (!guns.length || (!foe && v !== player)) return false;
    // the AI captain reloads a little slower and aims a little worse than you (practice, not a duel of robots)
    const skill = v.npc?.skill ?? null;
    const shot = fireSide(v.state, v.stats, side, skill ? skill.reload : 1);
    if (!shot) return false;
    const def = AMMO[shot];
    const range = ammoRange(v.stats, shot);
    const spread = (skill ? skill.spread : 0.05) + def.spread;
    const rangeError = skill ? skill.rangeError : 0.06;
    v.recoil += -side * 0.06;
    guns.forEach((g, i) => {
      pending.push({
        at: clock + i * 0.07 + rnd() * 0.05,
        run: () => {
          if (v.state.sinking !== null) return;
          v.built.group.updateMatrixWorld(true);
          const muzzle = v.built.group.localToWorld(g.at.clone());
          const n = sideNormal(v.state.heading, side);
          const beam = Math.atan2(n.z, n.x);
          // the gun captains train on where the target will be when the ball arrives (both ships move), within the
          // broadside's arc; out of the arc or out of range the guns fire square off the beam at full range
          const f = forward(v.state.heading);
          let d = range;
          let toward = beam;
          let onTarget = false;
          if (foe) {
            const tf = forward(foe.state.heading);
            let px = foe.state.x;
            let pz = foe.state.z;
            for (let k = 0; k < 3; k++) {
              d = Math.hypot(px - muzzle.x, pz - muzzle.z);
              const T = d / BALL_SPEED;
              px = foe.state.x + (tf.x * foe.state.speed - f.x * v.state.speed) * T;
              pz = foe.state.z + (tf.z * foe.state.speed - f.z * v.state.speed) * T;
            }
            toward = Math.atan2(pz - muzzle.z, px - muzzle.x);
            onTarget = foe.state.sinking === null && Math.abs(angleDiff(toward, beam)) <= FIRING_ARC && d < range;
          }
          // no ship in the arc: the captain's guns lay on a fort in it
          let fortY: number | null = null;
          if (v === player && !onTarget) {
            const ft = fortInArc(muzzle.x, muzzle.z, beam, range);
            if (ft) {
              d = ft.d;
              toward = ft.a;
              onTarget = true;
              fortY = ft.y;
            }
          }
          gunfire(muzzle, new THREE.Vector3(n.x, 0.05, n.z));
          const laid = onTarget ? toward : beam;
          muzzleFire(muzzle, new THREE.Vector3(Math.cos(laid), 0.04, Math.sin(laid)), v.built.group.scale.x * (shot === "grape" ? 1.15 : shot === "fire" ? 1.6 : 1));
          sfx.boom(earVol(muzzle) * (shot === "grape" ? 0.45 : 0.55));
          // chain shot is laid high, into the rigging; round and grape come down onto the hull
          const aimY = fortY !== null ? fortY : shot === "chain" ? (foe ? foe.deck : 6) + 3.2 : 0;
          for (let p = 0; p < def.pellets; p++) {
            const b = balls[shot].find((x) => !x.owner);
            if (!b) return;
            const a = (onTarget ? toward : beam) + (rnd() - 0.5) * 2 * spread;
            const dist = (onTarget ? d : range) * (1 + (rnd() - 0.5) * 2 * rangeError);
            const T = dist / BALL_SPEED;
            const vy = (aimY - muzzle.y + 0.5 * GRAVITY * T * T) / T;
            b.owner = v;
            b.share = 1 / (guns.length * def.pellets);
            b.age = 0;
            b.pos.copy(muzzle);
            b.vel.set(Math.cos(a) * BALL_SPEED + f.x * v.state.speed, vy, Math.sin(a) * BALL_SPEED + f.z * v.state.speed);
            b.mesh.visible = true;
            b.mesh.rotation.set(rnd() * 6, rnd() * 6, 0);
            if (v === player) tally.shots++;
          }
        },
      });
    });
    return true;
  };

  const throwBits = (list: Bit[], next: number, at: THREE.Vector3, out: THREE.Vector3, count: number, power = 1) => {
    for (let i = 0; i < count; i++) {
      const s = list[(next + i) % list.length]!;
      s.age = 0;
      s.mesh.position.copy(at);
      s.mesh.visible = true;
      s.mesh.scale.setScalar(0.6 + rnd() * 0.9);
      s.vel.copy(out).multiplyScalar((2.5 + rnd() * 4) * power).add(new THREE.Vector3((rnd() - 0.5) * 4 * power, (3 + rnd() * 5) * power, (rnd() - 0.5) * 3));
      s.spin.set(rnd() * 14 - 7, rnd() * 14 - 7, rnd() * 14 - 7);
    }
    return next + count;
  };
  const throwSplinters = (at: THREE.Vector3, out: THREE.Vector3, count: number, power = 1) => (nextSplinter = throwBits(splinters, nextSplinter, at, out, count, power));
  const throwScraps = (at: THREE.Vector3, out: THREE.Vector3, count: number) => (nextScrap = throwBits(scraps, nextScrap, at, out, count, 0.6));

  /** Wreckage that floats: planks, crates and casks drifting out from where a ship broke up. */
  const wreckage = (x: number, z: number, spread: number, count: number, life = 30) => {
    for (let i = 0; i < count; i++) {
      const f = floaters[nextFloater++ % floaters.length]!;
      const a = rnd() * Math.PI * 2;
      const r = rnd() * spread;
      f.x = x + Math.cos(a) * r;
      f.z = z + Math.sin(a) * r;
      const out = 0.4 + rnd() * 1.2;
      f.vx = Math.cos(a) * out;
      f.vz = Math.sin(a) * out;
      f.spin = (rnd() - 0.5) * 0.8;
      f.phase = rnd() * 6;
      f.age = 0;
      f.life = life * (0.8 + rnd() * 0.4);
      f.mesh.rotation.set(0, rnd() * 6, 0);
      f.mesh.visible = true;
    }
  };

  const light = (v: Vessel, i: number, on = true) => {
    const f = v.fires[i];
    if (!f || f.on === on) return;
    f.on = on;
    for (const e of f.emitters) {
      if (on) e.play();
      else e.pause();
    }
  };

  /** Tears the sail triangle i out (all three corners to its centre: gone, and its shadow with it). */
  const tearOne = (v: Vessel, i: number) => {
    const sl = v.sail!;
    const a = sl.mesh.geometry.getAttribute("position").array as Float32Array;
    for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) a[(i * 3 + c) * 3 + k] = sl.centres[i * 3 + k]!;
    sl.torn[i] = 1;
    sl.count++;
  };
  /** Tears the n untorn triangles nearest to a point (model units) out of the sails, as far as `reach`. */
  const tearNear = (v: Vessel, x: number, y: number, z: number, n: number, reach = 2.4) => {
    const sl = v.sail;
    if (!sl) return;
    for (let c = 0; c < n; c++) {
      let best = -1;
      let bd = reach * reach;
      for (let i = 0; i < sl.torn.length; i++) {
        if (sl.torn[i]) continue;
        const dx = sl.centres[i * 3]! - x;
        const dy = sl.centres[i * 3 + 1]! - y;
        const dz = sl.centres[i * 3 + 2]! - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      if (best < 0) break;
      tearOne(v, best);
    }
    sl.mesh.geometry.getAttribute("position").needsUpdate = true;
  };
  /**
   * Keeps the sails as torn as they are damaged: up to 45 % of the canvas
   * gone at none left. Holes grow from the ones there are, so the sails look shot through, not moth-eaten.
   */
  const tearToDamage = (v: Vessel) => {
    const sl = v.sail;
    if (!sl) return;
    const want = Math.floor(sl.torn.length * 0.45 * (1 - v.state.sails / v.stats.sails));
    for (let k = 0; k < 6 && sl.count < want; k++) {
      let i = Math.floor(rnd() * sl.torn.length);
      if (sl.count > 0 && rnd() < 0.65) {
        // next to an old hole
        let j = Math.floor(rnd() * sl.torn.length);
        for (let tries = 0; tries < 40 && !sl.torn[j]; tries++) j = Math.floor(rnd() * sl.torn.length);
        if (sl.torn[j]) {
          tearNear(v, sl.centres[j * 3]!, sl.centres[j * 3 + 1]!, sl.centres[j * 3 + 2]!, 1, 1.6);
          continue;
        }
      }
      for (let tries = 0; tries < 40 && sl.torn[i]; tries++) i = Math.floor(rnd() * sl.torn.length);
      if (!sl.torn[i]) {
        tearOne(v, i);
        sl.mesh.geometry.getAttribute("position").needsUpdate = true;
      }
    }
  };

  let shake = 0;
  const hullRay = new THREE.Raycaster();
  /**
   * What a hit leaves to see: the hull flashes, the damage number counts up, the ship leans towards the side that takes
   * the hits, a hole stays in the hull where the ball went in (`hole` size in model units, 0 = none), and your own
   * ship's hits shake the camera.
   */
  const wound = (v: Vessel, hullDamage: number, at: THREE.Vector3 | null, side: 1 | -1, hole: number, burn = false) => {
    // a brief reddening, not a coat of paint: many small hits (grapeshot) must not stack up into a glowing orange ship
    v.flash = Math.min(0.55, v.flash + 0.12 + (hullDamage / v.stats.hull) * 3);
    if (v.hurt.age > 1.4) v.hurt.amount = 0;
    v.hurt.amount += (hullDamage / v.stats.hull) * 100;
    v.hurt.age = 0;
    v.listBias = Math.max(-1, Math.min(1, v.listBias + side * (hullDamage / v.stats.hull) * 3));
    if (v === player) shake = Math.min(1, shake + 0.25 + hullDamage / v.stats.hull * 4);
    if (!at || hole <= 0) return;
    // the hole goes where a ray from outside, at the ball's height, first meets the hull: it follows the curve and the
    // tumblehome of the side
    const g = v.built.group;
    g.updateMatrixWorld(true);
    const x = Math.max(-0.4, Math.min(0.4, at.x / v.built.length)) * v.built.length;
    const y = Math.max(0.3, Math.min(v.top - 0.6, at.y));
    const from = g.localToWorld(new THREE.Vector3(x, y, side * (v.halfBeam + 4)));
    const to = g.localToWorld(new THREE.Vector3(x, y, 0));
    hullRay.set(from, to.sub(from).normalize());
    hullRay.far = from.distanceTo(g.localToWorld(new THREE.Vector3(x, y, 0))) + 1;
    const hit = hullRay.intersectObject(v.hullMesh, false)[0];
    if (!hit?.face) return;
    // the hull mesh sits in the ship group untransformed: its face normals are in the group's (model) frame
    const p = g.worldToLocal(hit.point.clone());
    const n = hit.face.normal.clone();
    if (n.z * side < 0) n.negate();
    const h = burn ? v.burns[v.nextBurn++ % v.burns.length]! : v.holes[v.nextHole++ % v.holes.length]!;
    if (burn) {
      // fire takes hold where the shot struck, and burns there a while
      const hf = v.hullFires[v.nextHullFire++ % v.hullFires.length]!;
      hf.local.copy(p).addScaledVector(n, 0.25);
      hf.left = 7;
      for (const e of hf.emitters) e.play();
    }
    // the mark's frame on the hull: its long side along the planks (fore and aft), its top up, only a touch askew (the
    // planks run level along the hull)
    const xA = new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize();
    let yA = new THREE.Vector3().crossVectors(n, xA);
    if (yA.y < 0) {
      xA.negate();
      yA = new THREE.Vector3().crossVectors(n, xA);
    }
    const askew = (Math.random() - 0.5) * 0.08;
    xA.applyAxisAngle(n, askew);
    yA.applyAxisAngle(n, askew);
    // grapeshot's small punctures (a patch of them), a round shot's or a mine's breach, or fire shot's char
    const small = !burn && hole < 0.6;
    const pick = Math.floor(Math.random() * 3);
    const art = burn ? null : small ? pockArt : breachArt[pick % breachArt.length]!;
    h.decal.material = burn ? burnMats[pick % burnMats.length]! : small ? pockMat : breachMats[pick % breachMats.length]!;
    if (burn) h.ember.map = burnGlow[pick % burnGlow.length]!;
    const size = (small ? 0.72 : hole) * (0.85 + Math.random() * 0.35);
    // splinters spring out of a breach's broken plank ends (not out of grapeshot's punctures), where those are on the hull
    const roots = art && !small ? h.shards.map(() => art.rims[Math.floor(Math.random() * art.rims.length)]!) : [];
    // the mark laid onto the hull where it struck
    const shaped = projectMark(trianglesOf(v.hullMesh.geometry), p, xA, yA, n, (PLANE_W / 2) * size, (PLANE_H / 2) * size, 0.4 * size, roots.map((r) => ({ x: r.x * size, y: r.y * size })));
    if (h.decal.geometry !== noShape) {
      markShapes.delete(h.decal.geometry);
      h.decal.geometry.dispose();
    }
    markShapes.add(shaped.geo);
    h.decal.geometry = shaped.geo;
    h.glow.geometry = shaped.geo;
    h.decal.visible = true;
    h.glow.visible = true;
    h.group.position.copy(p).addScaledVector(n, 0.02);
    h.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, n));
    h.group.scale.setScalar(size);
    h.group.visible = true;
    // only a burn's cracks and a mine's blast glow; a round shot's breach is cold
    // (a mine's breach is the only one this big: round shot 1.4, fire shot 1.5, a mine 2.2)
    const glows = burn || hole >= 2;
    h.age = burn ? -4 : glows ? 0 : 99;
    if (!glows) h.ember.opacity = 0;
    // the splinters: flat slivers along the grain, pointing into the hole and lifted a little off the side
    h.shards.forEach((sh, i) => {
      const rim = roots[i];
      sh.visible = !!rim && shaped.onHull[i]!;
      if (!rim || !sh.visible) return;
      sh.position.set(rim.x - rim.dir * 0.01, rim.y + (Math.random() - 0.5) * 0.07, 0.01);
      const lift = 0.12 + Math.random() * 0.4;
      sh.rotation.set((Math.random() - 0.5) * 0.6, rim.dir > 0 ? -lift : Math.PI + lift, (Math.random() - 0.5) * 0.35, "YZX");
      sh.scale.set(0.07 + Math.random() * 0.13, 0.02 + Math.random() * 0.025, 0.012);
    });
  };

  /** The ball in a ship's own frame (model units), from its sailing state (its mesh is only posed once a frame). */
  const local = new THREE.Vector3();
  const toLocal = (v: Vessel, x: number, y: number, z: number) => {
    const st = v.state;
    const k = v.built.group.scale.x;
    const fw = forward(st.heading);
    const sn = sideNormal(st.heading, 1);
    const dx = x - st.x;
    const dz = z - st.z;
    return local.set((dx * fw.x + dz * fw.z) / k, y / k, (dx * sn.x + dz * sn.z) / k);
  };

  const flyBalls = (dt: number) => {
    for (const b of allBalls) {
      if (!b.owner) continue;
      b.age += dt;
      b.vel.y -= GRAVITY * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      if (b.kind === "chain") {
        b.mesh.rotation.y += dt * 16;
        b.mesh.rotation.x += dt * 3;
      } else if (b.kind === "fire") {
        b.mesh.lookAt(b.pos.x + b.vel.x, b.pos.y + b.vel.y, b.pos.z + b.vel.z);
        // the flames flicker: each tongue lengthens, shrinks and sways on its own
        const t = clock * 18;
        for (const fl of b.mesh.userData.flames as { mesh: THREE.Mesh; r: number; len: number; seed: number }[]) {
          const n = Math.sin(t + fl.seed) * 0.5 + Math.sin(t * 1.7 + fl.seed * 2.3) * 0.3;
          fl.mesh.scale.z = fl.len * (1 + 0.3 * n);
          fl.mesh.scale.x = fl.mesh.scale.y = fl.r * (0.92 + 0.1 * Math.sin(t * 2.3 + fl.seed));
        }
      }
      // the captain's shot can hit any ship near; a ship of the sea's shot only the captain
      let landed = false;
      for (const target of b.owner === player ? drawn().slice(1) : player ? [player] : []) {
        if (target.state.sinking !== null) continue;
        const l = toLocal(target, b.pos.x, b.pos.y, b.pos.z);
        const chain = b.kind === "chain";
        const inLength = Math.abs(l.x) < target.built.length * 0.46;
        const inBeam = Math.abs(l.z) < target.halfBeam + (chain ? 1.4 : 0);
        const inHeight = chain ? l.y > target.top - 1 && l.y < target.top + 10 : l.y > -0.6 && l.y < target.top;
        if (inLength && inBeam && inHeight) {
          const shooter = b.owner;
          const hitAt = l.clone();
          const dealt = applyHit(target.state, target.stats, b.kind, b.share, rnd);
          const hitSide: 1 | -1 = l.z >= 0 ? 1 : -1;
          wound(target, dealt.hull, hitAt, hitSide, b.kind === "round" ? 1.4 : b.kind === "fire" ? 1.5 : b.kind === "grape" && rnd() < 0.35 ? 0.4 : 0, b.kind === "fire");
          if (b.kind === "chain") tearNear(target, hitAt.x, hitAt.y, hitAt.z, 2 + Math.floor(rnd() * 2));
          // a heavy hit knocks planks and splinters into the sea beside her
          if ((b.kind === "round" || b.kind === "fire") && dealt.hull > target.stats.hull * 0.018) wreckage(b.pos.x, b.pos.z, 1.5, 1 + (rnd() < 0.5 ? 1 : 0), 16);
          const n = sideNormal(target.state.heading, hitSide);
          const out = new THREE.Vector3(n.x, 0.2, n.z);
          // she heels away from the blow
          target.recoil -= hitSide * Math.min(0.06, (dealt.hull / target.stats.hull) * 1.2);
          if (b.kind === "round") {
            hitWood(b.pos.clone(), out);
            throwSplinters(b.pos, out, 7, 1.2);
            sfx.hit(earVol(b.pos));
          } else if (b.kind === "chain") {
            hitWoodSmall(b.pos.clone(), out);
            throwScraps(b.pos, out, 3);
            sfx.rip(earVol(b.pos));
          } else if (b.kind === "fire") {
            hitWood(b.pos.clone(), out, true);
            throwSplinters(b.pos, out, 3);
            sfx.whoosh(earVol(b.pos));
            sfx.hit(earVol(b.pos) * 0.6);
          } else {
            hitWoodSmall(b.pos.clone(), out);
            if (rnd() < 0.3) throwSplinters(b.pos, out, 1, 0.6);
            sfx.hit(earVol(b.pos) * 0.35);
          }
          if (shooter === player) tally.hits++;
          if (shooter === player && target.npc) engage(target.npc);
          const left = target.state.hull / target.stats.hull;
          if (left < 0.55) light(target, 0);
          if (left < 0.3) light(target, 1);
          b.owner = null;
          b.mesh.visible = false;
          landed = true;
          break;
        }
      }
      if (landed) continue;
      if (b.owner === player && hitFort(b)) {
        b.owner = null;
        b.mesh.visible = false;
        continue;
      }
      if (b.pos.y < 0.05 || b.age > 6) {
        if (b.pos.y < 0.3 && !aground(b.pos.x, b.pos.z)) {
          if (b.kind !== "grape" || rnd() < 0.35) splash(new THREE.Vector3(b.pos.x, 0.1, b.pos.z));
          if (b.kind !== "grape") sfx.splash(earVol(b.pos));
        }
        b.owner = null;
        b.mesh.visible = false;
      }
    }
    for (const list of [splinters, scraps]) {
      for (const s of list) {
        if (s.age > 1.8) continue;
        s.age += dt;
        s.vel.y -= (list === scraps ? 4 : 9) * dt;
        if (list === scraps) s.vel.multiplyScalar(Math.max(0, 1 - dt * 1.5));
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.spin.x * dt;
        s.mesh.rotation.y += s.spin.y * dt;
        s.mesh.rotation.z += s.spin.z * dt;
        if (s.age > 1.8 || s.mesh.position.y < -0.3) {
          s.age = 9;
          s.mesh.visible = false;
        }
      }
    }
  };

  // ---- mines and fire barrels ------------------------------------------------------------------------------------------
  const dropStore = (v: Vessel, kind: "mine" | "barrel") => {
    const foe = other(v);
    if (!takeStore(v.state, kind)) return false;
    const s = v.state;
    const f = forward(s.heading);
    if (kind === "mine") {
      const m = mines.find((x) => !x.live) ?? mines[0]!;
      m.live = true;
      m.age = 0;
      m.x = s.x - f.x * (v.half + 1.8);
      m.z = s.z - f.z * (v.half + 1.8);
      m.group.visible = true;
      splash(new THREE.Vector3(m.x, 0.1, m.z));
      sfx.splash(earVol(m.group.position) * 1.4);
    } else {
      // thrown to the side the enemy is on, a little ahead, so it burns across their course
      const side = foe ? sideToward(s, foe.state.x, foe.state.z).side : 1;
      const n = sideNormal(s.heading, side);
      const b = barrels.find((x) => !x.live) ?? barrels[0]!;
      b.live = true;
      b.t = 0;
      b.from.set(s.x + n.x * v.beam, v.deck, s.z + n.z * v.beam);
      b.to.set(s.x + n.x * FIRE.throw + f.x * 3, 0.1, s.z + n.z * FIRE.throw + f.z * 3);
      b.mesh.visible = true;
      b.flame.play();
      sfx.whoosh(earVol(b.from));
    }
    return true;
  };

  const startPatch = (x: number, z: number) => {
    const p = patches.find((q) => !q.live) ?? patches[nextPatch++ % patches.length]!;
    p.live = true;
    p.age = 0;
    p.x = x;
    p.z = z;
    p.disc.position.set(x, 0.06, z);
    p.disc.visible = true;
    // one fire in the middle and three round it
    p.emitters.forEach((e, i) => {
      const spot = Math.floor(i / 2);
      const a = (spot / 3) * Math.PI * 2 + 0.4;
      const r = spot === 0 ? 0 : FIRE.radius * 0.5;
      e.emitter.position.set(x + Math.cos(a) * r, i % 2 ? 1.8 : 0.15, z + Math.sin(a) * r);
      e.play();
    });
    splash(new THREE.Vector3(x, 0.1, z));
    sfx.whoosh(earVol(p.disc.position) * 1.3);
  };

  /** Points along a ship's keel (bow, middle, stern), for the oil and mines it sails over. */
  const keelHits = (v: Vessel, x: number, z: number, r: number) => {
    const s = v.state;
    const f = forward(s.heading);
    for (const k of [-0.8, 0, 0.8]) {
      if (Math.hypot(s.x + f.x * v.half * k - x, s.z + f.z * v.half * k - z) < r + v.beam) return true;
    }
    return false;
  };

  /** The chests: each floats up in its turn where its ship went down (or was boarded), taken when the captain's keel passes over it, gone after a while. */
  const tendChest = (dt: number) => {
    if (!player) return;
    if (!loot.live && loot.gone > 1.2 && chestQueue.length && chestQueue[0]!.at <= clock) {
      if (player.state.sinking !== null) {
        o.onEvent({ kind: "chest-lost", count: chestQueue.length });
        chestQueue.length = 0;
        return;
      }
      const c = chestQueue.shift()!;
      loot.roll = c.roll;
      loot.x = c.x;
      loot.z = c.z;
      loot.done = false;
      loot.taken = 0;
      loot.gone = 99;
      loot.live = true;
      loot.age = 0;
      treasure.group.visible = true;
      treasure.group.scale.setScalar(1);
      const at = new THREE.Vector3(loot.x, 0.1, loot.z);
      splash(at);
      sfx.splash(earVol(at) * 1.5);
    }
    if (loot.live) {
      loot.age += dt;
      if (player.state.sinking !== null || loot.age > CHEST.floatSeconds) {
        // it fills and goes down
        loot.live = false;
        loot.done = true;
        loot.gone = 0;
        o.onEvent({ kind: "chest-lost", count: 1 });
      } else if (loot.age > 0.8 && keelHits(player, loot.x, loot.z, CHEST.reach)) {
        loot.live = false;
        loot.done = true;
        // its Diamonds, for the weekly race
        loot.taken = loot.roll?.diamonds ?? 0;
        loot.gone = 0;
        tally.diamonds += loot.taken;
        if (loot.roll) o.onEvent({ kind: "chest", roll: loot.roll, diamonds: loot.taken });
        sfx.coins(1);
      }
    } else if (loot.gone < 99) loot.gone += dt;
    // its look: it pops up out of the sea, bobs and rolls on the swell; taken, it rises and shrinks away in a flash of
    // gold; lost, it settles under
    if (!treasure.group.visible) return;
    const t = clock;
    let y = 0.1 + Math.sin(t * 1.8) * 0.14;
    let k = 1;
    let glow = 0.75 + 0.25 * Math.sin(t * 3.1);
    if (loot.live && loot.age < 0.8) y = -2 + (y + 2) * (1 - (1 - loot.age / 0.8) ** 3);
    if (!loot.live && loot.taken) {
      const g = Math.min(1, loot.gone / 0.7);
      y += g * 2.5;
      k = 1 - g;
      glow = 1.4 * (1 - g);
    } else if (!loot.live) {
      const g = Math.min(1, loot.gone / 2);
      y -= g * 2.4;
      glow *= 1 - g;
    }
    if (!loot.live && loot.gone > 2.2) treasure.group.visible = false;
    treasure.group.position.set(loot.x, y, loot.z);
    treasure.box.rotation.set(Math.sin(t * 1.1 + 1) * 0.07, t * 0.25, Math.sin(t * 1.3) * 0.09);
    treasure.box.scale.setScalar(1.6 * Math.max(0.001, k));
    (treasure.halo.material as THREE.SpriteMaterial).opacity = Math.max(0, glow) * 0.5;
    treasure.halo.scale.setScalar(6.5 * (1 + (loot.taken ? (1 - k) * 0.8 : 0)));
    treasure.beamMat.opacity = Math.max(0, glow) * 0.85 * (loot.live ? 1 : k);
  };

  const tendStores = (dt: number) => {
    for (const m of mines) {
      if (!m.live) continue;
      m.age += dt;
      const armed = m.age > MINE.arm;
      m.light.color.set(armed && Math.sin(m.age * 9) > 0 ? "#ff3b2f" : armed ? "#5a1410" : "#ffb347");
      m.group.position.set(m.x, 0.08 + Math.sin(m.age * 1.7) * 0.07, m.z);
      m.group.rotation.set(Math.sin(m.age * 1.3) * 0.1, m.age * 0.2, Math.cos(m.age * 1.1) * 0.1);
      if (m.age > MINE.life) {
        m.live = false;
        m.group.visible = false;
        continue;
      }
      if (!armed) continue;
      for (const v of drawn()) {
        if (v.state.sinking !== null || !keelHits(v, m.x, m.z, MINE.radius)) continue;
        m.live = false;
        m.group.visible = false;
        const at = new THREE.Vector3(m.x, 0.4, m.z);
        blast(at);
        spout(new THREE.Vector3(m.x, 0.1, m.z));
        splash(new THREE.Vector3(m.x + 1, 0.1, m.z - 1));
        sfx.blast(earVol(at));
        throwSplinters(at.clone().setY(1), new THREE.Vector3(0, 1, 0), 10, 1.2);
        wreckage(m.x, m.z, 2.5, 4, 18);
        v.lastMineAt = clock;
        const hurt = applyMine(v.state, v.stats);
        if (v.npc) engage(v.npc);
        const ml = toLocal(v, m.x, 0.4, m.z).clone();
        wound(v, hurt.hull, ml, ml.z >= 0 ? 1 : -1, 2.2);
        light(v, 0);
        break;
      }
    }
    for (const b of barrels) {
      if (!b.live) continue;
      b.t += dt / 0.95;
      const t = Math.min(1, b.t);
      b.mesh.position.lerpVectors(b.from, b.to, t).y += 5 * t * (1 - t);
      b.mesh.rotation.set(t * 7, 0, t * 4);
      b.flame.emitter.position.copy(b.mesh.position).y += 0.4;
      if (t >= 1) {
        b.live = false;
        b.mesh.visible = false;
        b.flame.pause();
        startPatch(b.to.x, b.to.z);
      }
    }
    for (const p of patches) {
      if (!p.live) continue;
      p.age += dt;
      const grow = Math.min(1, p.age / 1.2);
      const fade = 1 - Math.max(0, (p.age - (FIRE.life - 3)) / 3);
      p.disc.scale.setScalar(FIRE.radius * (0.4 + 0.6 * grow));
      p.mat.opacity = Math.max(0, (0.88 + 0.08 * Math.sin(p.age * 9)) * fade);
      p.oil.opacity = Math.max(0, (0.5 + 0.18 * Math.sin(p.age * 13) + 0.1 * Math.sin(p.age * 29)) * fade);
      p.disc.children[0]!.rotation.y += dt * 0.12;
      p.disc.children[1]!.rotation.y -= dt * 0.22;
      if (p.age > FIRE.life) {
        p.live = false;
        p.disc.visible = false;
        for (const e of p.emitters) e.pause();
        continue;
      }
      if (p.age > FIRE.life - 2.5) for (const e of p.emitters) e.pause();
      for (const v of drawn()) {
        if (v.state.sinking === null && keelHits(v, p.x, p.z, FIRE.radius * grow * 0.85)) applyFire(v.state, v.stats, dt);
      }
    }
    for (const v of drawn()) if (v.state.sinking === null) light(v, 2, v.state.burning > 0);
  };

  const tendWreckage = (dt: number) => {
    for (const f of floaters) {
      if (f.age > f.life) continue;
      f.age += dt;
      const drag = Math.max(0, 1 - dt * 0.25);
      f.vx *= drag;
      f.vz *= drag;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      const sinkAway = Math.max(0, f.age - (f.life - 4)) * 0.25;
      f.mesh.position.set(f.x, 0.06 + Math.sin(ambient * 1.6 + f.phase) * 0.06 - sinkAway, f.z);
      f.mesh.rotation.y += f.spin * dt;
      f.mesh.rotation.x = Math.sin(ambient * 1.3 + f.phase) * 0.12;
      f.mesh.rotation.z = Math.cos(ambient * 1.1 + f.phase) * 0.12;
      if (f.age > f.life) f.mesh.visible = false;
    }
  };

  // ---- ships on the water, and the sinking ---------------------------------------------------------------------------
  /** How she goes down, by how she was beaten. */
  const fateOf = (v: Vessel): Fate => {
    const lastBlow = Math.max(0, v.prevHull) / v.stats.hull;
    if (clock - v.lastMineAt < 2 || v.state.burning > 0 || lastBlow > 0.13) return "breakup";
    if (Math.abs(v.listBias) > 0.75) return "capsize";
    return "founder";
  };
  /** Which model a point of the ship (its model x) is drawn by: the stern half's copy once she has broken in two. */
  const partOf = (v: Vessel, x: number) => (v.broken && x < v.broken.cut ? v.broken.other : v.built.group);
  const charMat = keep(new THREE.MeshStandardMaterial({ color: "#2b1b10", roughness: 1, side: THREE.DoubleSide }));
  const plankMat = keep(new THREE.MeshStandardMaterial({ color: "#6b4a2e", roughness: 0.95 }));
  /** The splintered end of a half at the break: a charred, jagged section of the hull and planks sticking out of it. */
  const breakEnd = (v: Vessel, x: number, out: 1 | -1) => {
    const g = new THREE.Group();
    const box = v.hullMesh.geometry.boundingBox ?? (v.hullMesh.geometry.computeBoundingBox(), v.hullMesh.geometry.boundingBox!);
    const w = Math.max(0.5, v.halfBeam - 0.45);
    const yTop = Math.max(box.min.y + 1, v.top - 2.1);
    const yBot = box.min.y * 0.92;
    const yc = (yTop + yBot) / 2;
    const ry = (yTop - yBot) / 2;
    const shape = new THREE.Shape();
    const n = 26;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      // fuller at the top (the deck), narrowing to the keel, ragged all round
      const zz = w * Math.sign(c) * Math.pow(Math.abs(c), sn > 0 ? 0.35 : 0.8) * (0.85 + 0.25 * rnd());
      const yy = yc + ry * sn * (0.9 + 0.2 * rnd());
      if (i === 0) shape.moveTo(zz, yy);
      else shape.lineTo(zz, yy);
    }
    const geo = new THREE.ShapeGeometry(shape).rotateY(Math.PI / 2);
    const cap = new THREE.Mesh(geo, charMat);
    cap.position.x = x + out * 0.04;
    g.add(cap);
    const plank = new THREE.BoxGeometry(1, 0.07, 0.16);
    for (let i = 0; i < 16; i++) {
      const a = rnd() * Math.PI * 2;
      const l = 0.4 + rnd() * 1.3;
      const p = new THREE.Mesh(plank, plankMat);
      p.scale.x = l;
      p.position.set(x + out * l * 0.42, yc + ry * 0.92 * Math.sin(a), w * 0.92 * Math.cos(a));
      p.rotation.set(rnd() * 0.6, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.7);
      g.add(p);
    }
    return { g, dispose: () => [geo, plank].forEach((d) => d.dispose()) };
  };
  /** She breaks in two at a point amidships: the model is copied, each copy cut at the break, the ends splintered. */
  const breakApart = (v: Vessel, k: number) => {
    const g = v.built.group;
    const cut = (rnd() - 0.5) * 0.3 * v.built.length;
    const planeA = new THREE.Plane();
    const planeB = new THREE.Plane();
    const restore = new Map<THREE.Object3D, THREE.Material | THREE.Material[]>();
    const made: { dispose(): void }[] = [];
    const halfMat = (m: THREE.Material, plane: THREE.Plane) => {
      const c = m.clone();
      c.onBeforeCompile = m.onBeforeCompile;
      c.customProgramCacheKey = m.customProgramCacheKey;
      c.clippingPlanes = [plane];
      // her inside shows at the break
      if ((c as THREE.MeshStandardMaterial).isMeshStandardMaterial) c.side = THREE.DoubleSide;
      made.push(c);
      return c;
    };
    const other = g.clone(true);
    const dress = (root: THREE.Object3D, plane: THREE.Plane, keepOld: boolean) =>
      root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        if (keepOld) restore.set(o, m);
        (o as THREE.Mesh).material = Array.isArray(m) ? m.map((x) => halfMat(x, plane)) : halfMat(m, plane);
      });
    dress(g, planeA, true);
    dress(other, planeB, false);
    const a = breakEnd(v, cut, 1);
    const b = breakEnd(v, cut, -1);
    g.add(a.g);
    other.add(b.g);
    made.push(a, b);
    root.add(other);
    v.broken = { other, cut, at: k, planeA, planeB, caps: [a.g, b.g], made, restore };
    // the blast that broke her, at the break
    g.updateMatrixWorld(true);
    const at = g.localToWorld(new THREE.Vector3(cut, v.top * 0.45, 0));
    blast(at);
    sfx.blast(earVol(at));
    throwSplinters(at, new THREE.Vector3(0, 0.8, 0), 18, 1.7);
    for (let i = 0; i < v.fires.length; i++) light(v, i);
    shake = v === player ? 1 : shake;
  };
  /** Puts a broken ship back together (for the model's next use). */
  const mend = (v: Vessel) => {
    const b = v.broken;
    if (!b) return;
    for (const [o, m] of b.restore) (o as THREE.Mesh).material = m;
    v.built.group.remove(b.caps[0]!);
    root.remove(b.other);
    for (const d of b.made) d.dispose();
    v.broken = null;
  };
  const halfQ = new THREE.Quaternion();
  const halfOff = new THREE.Vector3();
  const halfN = new THREE.Vector3();
  const halfP = new THREE.Vector3();
  /**
   * The two halves going down: they drift a little apart, each tips up with its broken end going down
   * first — bow and stern rising out of the sea in a V — then both slide under.
   */
  const poseHalves = (v: Vessel, k: number, t: number) => {
    const b = v.broken!;
    const s = v.state;
    const kk = k - b.at;
    const A = 0.14 * ease(kk / 1.2) + 0.8 * ease((kk - 1) / 5);
    const sep = v.half * 0.2 * ease(kk / 2.5);
    const sink = v.deck * 0.5 * ease(kk / 2) + (v.half * 1.05 + v.deck) * easeIn((kk - 4) / 7.5);
    const size = v.built.group.scale.x;
    const f = forward(s.heading);
    for (const [grp, sgn, plane] of [[v.built.group, 1, b.planeA], [b.other, -1, b.planeB]] as const) {
      euler.set(sgn * v.sinkSide * 0.16 * ease(kk / 3) + 0.02 * Math.sin(t * 0.9 + sgn), s.heading, sgn * A, "YXZ");
      halfQ.setFromEuler(euler);
      halfOff.set(b.cut * size, 0, 0).applyQuaternion(halfQ);
      const along = b.cut * size + sgn * sep;
      grp.position.set(s.x + f.x * along - halfOff.x, -sink - halfOff.y, s.z + f.z * along - halfOff.z);
      grp.quaternion.copy(halfQ);
      grp.scale.setScalar(size);
      grp.updateMatrixWorld(true);
      halfN.set(sgn, 0, 0).transformDirection(grp.matrixWorld);
      halfP.set(b.cut, 0, 0).applyMatrix4(grp.matrixWorld);
      plane.setFromNormalAndCoplanarPoint(halfN, halfP);
    }
  };
  const euler = new THREE.Euler();
  const along = new THREE.Vector3();
  const pose = (v: Vessel, t: number, dt: number) => {
    const s = v.state;
    v.recoil *= Math.exp(-dt * 2.2);
    const speedFrac = Math.min(1, s.speed / v.stats.maxSpeed);
    let y = Math.sin(t * 1.1 + v.phase) * 0.08;
    // the more she is holed, the lower she sits and the harder she lists towards the side that took the hits
    const holed = 1 - s.hull / v.stats.hull;
    // the hands you see aboard thin out as the crew falls (grapeshot); a sinking ship keeps who is left
    if (s.sinking === null) {
      const aboard = Math.ceil((v.crewRoots.length * s.crew) / v.stats.crew - 1e-6);
      v.crewRoots.forEach((c, i) => (c.visible = i < aboard));
      // the gun crews work in step with their broadside: 0 just fired … 1 loaded and waiting
      const full = reloadSeconds(v.stats, s);
      for (const c of v.crewRoots) {
        const side = c.userData.side as Side | undefined;
        if (side) c.userData.cycle = s.reload[side] > 0 ? Math.min(0.999, 1 - s.reload[side] / full) : 1;
      }
    }
    y -= v.deck * 0.2 * holed;
    if (s.sinking === null) v.prevHull = s.hull;
    let roll = 0.025 * Math.sin(t * 0.8 + v.phase) - s.rudder * speedFrac * 0.07 + v.recoil + v.listBias * 0.12 * holed;
    v.flash = Math.max(0, v.flash - dt * 3.5);
    for (const h of v.holes) {
      if (h.age > 5) continue;
      h.age += dt;
      h.ember.opacity = Math.max(0, 1 - h.age / 5) * (0.75 + 0.25 * Math.sin(h.age * 17 + h.group.id));
    }
    // a burn's cracks glow on for a while after the fire there dies (they start at −4: four seconds at full glow)
    for (const h of v.burns) {
      if (h.age > 9) continue;
      h.age += dt;
      h.ember.opacity = Math.max(0, Math.min(1, 1 - h.age / 9)) * (0.7 + 0.3 * Math.sin(h.age * 11 + h.group.id));
    }
    for (const hf of v.hullFires) {
      if (hf.left <= 0) continue;
      hf.left -= dt;
      const w = partOf(v, hf.local.x).localToWorld(hf.local.clone());
      if (hf.left <= 0 || w.y < 0.05) {
        hf.left = 0;
        for (const e of hf.emitters) e.pause();
        continue;
      }
      hf.emitters[0]!.emitter.position.copy(w);
      hf.emitters[1]!.emitter.position.copy(w).y += 1.2;
    }
    if (s.sinking === null) tearToDamage(v);
    v.hurt.age += dt;
    for (const m of v.mats.hull) {
      m.color.copy(WHITE).lerp(SCORCH, Math.min(0.5, holed * 0.65));
      m.emissive.copy(HIT_GLOW).multiplyScalar(v.flash * 0.06);
    }
    const torn = 1 - s.sails / v.stats.sails;
    for (const m of v.mats.sail) m.color.copy(WHITE).lerp(GRIME, Math.min(1, torn * 1.2 + holed * 0.3));
    if (holed > 0.25 && s.sinking === null) {
      v.smoke.play();
      const w = v.built.group.localToWorld(new THREE.Vector3(-v.built.length * 0.18, v.top - 0.8, 0));
      v.smoke.emitter.position.copy(w);
    } else v.smoke.pause();
    let pitch = 0.02 * Math.sin(t * 0.6 + v.phase);
    if (s.sinking !== null) {
      // the sinking: the magazine goes up and fire spreads; she lists hard
      // and settles by one end; then she rears and slides under, leaving foam, bubbling spouts and drifting wreckage
      const k = s.sinking;
      const len = v.half * 2;
      if (!v.fate) v.fate = v.forceFate ?? fateOf(v);
      const bob = Math.sin(t * 1.1 + v.phase) * 0.05 * (1 - ease(k / 4));
      const fx = v.sinkFx;
      if (v.fate === "capsize") {
        // holed down one side: she heels over that way, the masts slap into the sea, she lies on her beam ends and goes
        const dir = v.listBias !== 0 ? Math.sign(v.listBias) : v.sinkSide;
        roll = dir * (0.14 * ease(k / 0.8) + 1.76 * ease((k - 1) / 4.2)) + 0.02 * Math.sin(t * 0.8 + v.phase);
        pitch = -v.sinkEnd * 0.24 * ease((k - 7) / 6);
        y = -v.deck * 0.4 * ease((k - 1) / 4) - (v.beam * 2.6 + v.deck) * easeIn((k - 7.5) / 6.5) + bob;
        if (!fx.blast && k > 3.4) {
          // the masts and yards hit the water: a line of splashes along where they fall
          fx.blast = true;
          v.built.group.updateMatrixWorld(true);
          for (let i = 0; i < 7; i++) {
            const p = v.built.group.localToWorld(new THREE.Vector3((rnd() - 0.5) * v.built.length * 0.7, v.top + (v.tall / v.built.group.scale.y - v.top) * (0.2 + 0.8 * rnd()), 0));
            splash(p.setY(0.1));
          }
          sfx.groan(earVol(v.built.group.position) * 0.6);
        }
      } else if (v.fate === "founder") {
        // holed all round: no blast — she settles lower and lower, lists a little and slips under by one end
        roll = v.sinkSide * (0.05 * ease(k / 0.5) + 0.38 * ease((k - 1.2) / 6.8) - 0.12 * ease((k - 9) / 5)) + 0.02 * Math.sin(t * 0.8 + v.phase);
        pitch = -v.sinkEnd * (0.2 * ease((k - 2) / 6) + 0.95 * ease((k - 8) / 4.5));
        y = -v.deck * 0.45 * ease((k - 1) / 6.5) - (len * 0.55 + v.deck) * easeIn((k - 8) / 6) + bob;
      } else {
        // blown apart: she shudders, the magazine goes up, she breaks in two (the halves are posed below)
        roll = v.sinkSide * 0.08 * ease(k / 0.4) + 0.03 * Math.sin(k * 23);
        pitch = 0.04 * Math.sin(k * 17) * (1 - ease(k / 0.6));
        y = -v.deck * 0.15 * ease(k / 0.6) + bob;
        if (!v.broken && k > 0.55) breakApart(v, k);
      }
      if (v.fate === "breakup" && !fx.blast && k > 0.1) {
        fx.blast = true;
        v.built.group.updateMatrixWorld(true);
        const at = v.built.group.localToWorld(new THREE.Vector3(-0.6, v.top * 0.6, 0));
        blast(at);
        sfx.blast(earVol(at));
        throwSplinters(at, new THREE.Vector3(0, 0.6, 0), 16, 1.5);
        for (let i = 0; i < v.fires.length; i++) light(v, i);
      }
      if (v.fate === "breakup" && !fx.blast2 && k > 1.0) {
        fx.blast2 = true;
        const at = v.built.group.localToWorld(new THREE.Vector3(v.built.length * 0.28, v.top * 0.5, 0));
        blast(at);
        sfx.blast(earVol(at) * 0.6);
        throwSplinters(at, new THREE.Vector3(0.3, 0.6, 0), 10, 1.2);
      }
      if (!fx.debris && k > 1.4) {
        fx.debris = true;
        // a ship blown apart leaves the sea strewn with her; one that founders, a little
        if (v.fate === "breakup") wreckage(s.x, s.z, v.half * 1.4, 34, 40);
        else wreckage(s.x, s.z, v.half * 0.8, v.fate === "capsize" ? 10 : 7, 30);
      }
      if (!fx.groan && k > 7.5) {
        fx.groan = true;
        sfx.groan(earVol(v.built.group.position));
      }
      // water breaking over her where the hull meets the sea, and air bursting out as she goes
      if (k > 2 && k < GONE_AFTER - 1 && k >= fx.nextSplash) {
        fx.nextSplash = k + (k > 8 ? 0.22 : 0.4);
        v.built.group.updateMatrixWorld(true);
        for (let tries = 0; tries < 6; tries++) {
          along.set((rnd() - 0.5) * v.built.length, 0, (rnd() - 0.5) * v.halfBeam * 2);
          v.built.group.localToWorld(along);
          if (Math.abs(along.y) < 0.9 || k > 9) {
            splash(along.setY(0.1));
            break;
          }
        }
        if (k > 8.5 && rnd() < 0.35) spout(new THREE.Vector3(s.x + (rnd() - 0.5) * v.half, 0.1, s.z + (rnd() - 0.5) * v.half));
      }
      // the foam ring where she went down
      const ringT = (k - 8) / 7;
      v.ring.visible = ringT > 0 && ringT < 1;
      if (v.ring.visible) {
        v.ring.position.set(s.x, 0.07, s.z);
        v.ring.scale.setScalar(v.half * (0.5 + 1.9 * ease(ringT)));
        (v.ring.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - ringT);
      }
      if (k > GONE_AFTER) {
        v.built.group.visible = false;
        if (v.broken) v.broken.other.visible = false;
        v.spray.pause();
        douse(v);
      }
    }
    v.built.group.position.set(s.x, y, s.z);
    euler.set(roll, s.heading, pitch, "YXZ");
    v.built.group.quaternion.setFromEuler(euler);
    v.built.group.updateMatrixWorld(true);
    if (v.broken && s.sinking !== null) poseHalves(v, s.sinking, t);
    // the canvas follows the sail level: furled on the yards when the sails are taken in
    // the canvas follows the sail setting by degrees: full sail set, half and a little drawn up towards
    // the yards, furled bundled on them; the hands take a moment over it
    const sl = v.sail;
    const cv = v.built.canvas;
    if (sl && s.sinking === null) {
      const want = s.sail === 3 ? 0 : s.sail === 2 ? 0.32 : s.sail === 1 ? 0.62 : 1;
      sl.reefNow += Math.max(-dt * 0.9, Math.min(dt * 0.9, want - sl.reefNow));
      if (sl.reef && (Math.abs(sl.reefNow - sl.reefDrawn) > 0.002 || sl.count !== sl.countDrawn)) {
        const attr = sl.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
        const a = attr.array as Float32Array;
        const r = Math.min(0.96, sl.reefNow);
        const tris = sl.torn.length;
        for (let i = 0; i < tris; i++) {
          let cx = 0;
          let cy = 0;
          let cz = 0;
          for (let c = 0; c < 3; c++) {
            const o = (i * 3 + c) * 3;
            const x = sl.rest[o]! + (sl.reef[o]! - sl.rest[o]!) * r;
            const y = sl.rest[o + 1]! + (sl.reef[o + 1]! - sl.rest[o + 1]!) * r;
            const z = sl.rest[o + 2]! + (sl.reef[o + 2]! - sl.rest[o + 2]!) * r;
            a[o] = x;
            a[o + 1] = y;
            a[o + 2] = z;
            cx += x;
            cy += y;
            cz += z;
          }
          // a torn triangle stays a hole (collapsed to its middle)
          if (sl.torn[i])
            for (let c = 0; c < 3; c++) {
              const o = (i * 3 + c) * 3;
              a[o] = cx / 3;
              a[o + 1] = cy / 3;
              a[o + 2] = cz / 3;
            }
        }
        attr.needsUpdate = true;
        sl.mesh.geometry.computeVertexNormals();
        sl.reefDrawn = sl.reefNow;
        sl.countDrawn = sl.count;
      }
    }
    if (cv) {
      const furled = s.sinking === null && (sl ? sl.reefNow > 0.95 : s.sail === 0);
      cv.set.visible = !furled;
      cv.furled.visible = furled;
    }
    if (s.speed > 1.2 && s.sinking === null) v.spray.play();
    else v.spray.pause();
    for (const f of v.fires) {
      if (!f.on) continue;
      const w = partOf(v, f.local.x).localToWorld(f.local.clone());
      // a fire that goes under the water goes out
      if (w.y < 0.05) {
        f.on = false;
        for (const e of f.emitters) e.pause();
        continue;
      }
      f.emitters[0]!.emitter.position.copy(w);
      f.emitters[1]!.emitter.position.copy(w).y += 1.6;
    }
  };

  // ---- the islands of the Corsair Sea ---------------------------------------------------------------------------------
  // Each island is a mesh of its own ground (beach, grass, hills, rock), ringed by pale shallows and a line of surf, with
  // palms on the low ground, rocks on the shore and, where it has one, a town, a navy fort or a lighthouse. Built once.
  /** The great lands round the captain, built as he goes (set by buildIsles). */
  let tendLands: (x: number, z: number) => void = () => {};
  let resortLands: () => void = () => {};
  buildIsles();
  const clouds = buildSky();

  /**
   * The sky: the scene's gradient sky, deep blue overhead to a pale haze at the
   * horizon, and a dome of soft cumulus round the camera, thinning to the horizon and drifting slowly.
   */
  function buildSky() {
    api.setSky({ zenith: "#2a62a8", horizon: "#cfe3f2", glow: "#eef5fa", sea: "#5f9fd0" });
    // the camera sees islands well past the water plane's 1.2 km (an island on the horizon lost a
    // piece as the camera turned, cut by the far plane); far off they fade into a blue haze between the sea and the sky
    api.setViewDistance(3600, { color: "#a8c8e2", near: 1100, far: 4200 });
    const W = 1024;
    const H = 320;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    const img = g.createImageData(W, H);
    // value noise that wraps round the dome (x) — a few octaves of soft cumulus
    const R = rngFor(4242);
    const N = 64;
    const grid = Array.from({ length: N * N }, () => R());
    const at = (x: number, y: number) => grid[(((y % N) + N) % N) * N + (((x % N) + N) % N)]!;
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const noise = (x: number, y: number) => {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = smooth(x - xi);
      const yf = smooth(y - yi);
      const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * xf;
      const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * xf;
      return a + (b - a) * yf;
    };
    for (let y = 0; y < H; y++) {
      // y 0 is the zenith, H the horizon: clouds squash towards the horizon as the eye sees them, and thin out by it
      const v = y / H;
      const squash = 1 + v * 3;
      for (let x = 0; x < W; x++) {
        const u = (x / W) * N;
        const vv = (y / H) * 18 * squash * 0.35;
        let n = 0;
        let amp = 0.55;
        let fq = 1;
        for (let o = 0; o < 5; o++) {
          // (x wraps at N cells, so the noise tiles round the dome)
          n += noise((u * fq) % N, vv * fq) * amp;
          amp *= 0.5;
          fq *= 2;
        }
        const cover = Math.max(0, (n - 0.5) * 2.6);
        const fadeTop = Math.min(1, v * 6);
        const fadeHorizon = 1 - Math.max(0, (v - 0.82) / 0.18);
        const a = Math.min(1, cover) * fadeTop * fadeHorizon;
        // lit tops, greyer undersides
        const shade = 0.82 + 0.18 * Math.min(1, cover * 1.4);
        const i = (y * W + x) * 4;
        img.data[i] = 255 * shade;
        img.data[i + 1] = 255 * shade;
        img.data[i + 2] = 255 * Math.min(1, shade + 0.03);
        img.data[i + 3] = 255 * a * 0.92;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = keep(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    const dome = new THREE.Mesh(
      keep(new THREE.SphereGeometry(950, 48, 16, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      keep(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false })),
    );
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    root.add(dome);
    // the sun: a white-hot disc in a warm halo, low in the sky on the side the light comes from
    const sunTex = canvasTex(128, 128, (sg) => {
      const r = sg.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, "rgba(255,255,250,1)");
      r.addColorStop(0.16, "rgba(255,252,235,1)");
      r.addColorStop(0.22, "rgba(255,236,190,0.9)");
      r.addColorStop(0.45, "rgba(255,214,150,0.35)");
      r.addColorStop(1, "rgba(255,200,130,0)");
      sg.fillStyle = r;
      sg.fillRect(0, 0, 128, 128);
    });
    const sun = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: sunTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    sun.scale.setScalar(340);
    sun.renderOrder = -11;
    sun.frustumCulled = false;
    dome.add(sun);
    // (the dome turns with the drift; the sun is placed in the world each frame instead, see placeCamera)
    dome.remove(sun);
    root.add(sun);
    dome.userData.sun = sun;
    return dome;
  }

  function buildIsles() {
    const landMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    // fine detail over the vertex colours, by world position: patchy grass and dappled forest canopy on the green, bands
    // and grain in the rock, ripples in the sand; and a bumped normal from the same noise so the light picks it out
    landMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vLandW;")
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvLandW = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vLandW;
float lh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ln(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lh(i), lh(i + vec2(1.0, 0.0)), f.x), mix(lh(i + vec2(0.0, 1.0)), lh(i + vec2(1.0, 1.0)), f.x), f.y); }
float lfbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += ln(p) * a; p *= 2.07; a *= 0.5; } return v; }`,
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
{
  vec2 p = vLandW.xz;
  vec3 c = diffuseColor.rgb;
  float green = clamp((c.g - max(c.r, c.b)) * 6.0, 0.0, 1.0);
  float rock = clamp(1.0 - abs(c.r - c.g) * 14.0, 0.0, 1.0) * (1.0 - green) * step(c.r, 0.5);
  float sand = clamp((c.r - c.b) * 3.0 - 0.6, 0.0, 1.0) * (1.0 - green);
  // canopy clumps: crowns of trees seen from afar, light tops and dark gaps
  float crowns = lfbm(p * 0.22);
  float clumps = smoothstep(0.35, 0.75, lfbm(p * 0.9 + 7.0));
  vec3 canopy = c * (0.72 + 0.5 * crowns) * (0.85 + 0.3 * clumps);
  canopy = mix(canopy, canopy * vec3(1.08, 1.12, 0.85), smoothstep(0.55, 0.8, lfbm(p * 0.05 + 3.0)) * 0.6);
  // rock: horizontal strata broken by noise, and a fine grain
  float strata = sin(vLandW.y * 0.9 + lfbm(p * 0.08) * 6.0) * 0.5 + 0.5;
  vec3 rk = c * (0.78 + 0.28 * strata) * (0.88 + 0.24 * lfbm(p * 1.7));
  // sand: soft ripples and wet darker patches
  vec3 sd = c * (0.93 + 0.1 * lfbm(p * 0.6)) * (0.97 + 0.03 * sin(p.x * 2.1 + lfbm(p * 0.3) * 5.0));
  // grass: the open grass (the brighter green, not the
  // forest) gets lush and sun-dried patches, tussocks, fine blades and the odd flower when the camera is close (the fine
  // layers fade out with distance, measured by the screen footprint, so far hills don't shimmer)
  float meadow = smoothstep(0.36, 0.46, c.g);
  float px = length(fwidth(p));
  float fine = 1.0 - smoothstep(0.12, 0.7, px);
  float patches = lfbm(p * 0.035 + 11.0);
  float tussock = lfbm(p * 0.5 + 3.0);
  float blades = ln(p * vec2(5.0, 7.0)) * 0.55 + ln(p * vec2(13.0, 11.0) + 5.0) * 0.45;
  vec3 lush = c * vec3(0.9, 1.07, 0.88);
  vec3 dry = c * vec3(1.2, 1.12, 0.7);
  vec3 grassC = mix(lush, dry, smoothstep(0.48, 0.78, patches) * 0.75);
  grassC *= 0.84 + 0.28 * tussock;
  grassC *= mix(1.0, 0.8 + 0.4 * blades, fine);
  float flower = step(0.988, lh(floor(p * 2.3))) * fine;
  grassC = mix(grassC, mix(vec3(0.96, 0.9, 0.52), vec3(0.95, 0.95, 0.92), lh(floor(p * 2.3) + 3.0)), flower * 0.7);
  vec3 outc = c * (0.9 + 0.2 * lfbm(p * 0.35));
  outc = mix(outc, mix(canopy, grassC, meadow), green);
  outc = mix(outc, rk, rock);
  outc = mix(outc, sd, sand);
  diffuseColor.rgb = outc;
}`,
        );
    };
    landMat.customProgramCacheKey = () => "sea-isle-land";
    const shoalMat = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    const SAND = new THREE.Color("#e9d9a6");
    const WET = new THREE.Color("#c9b47c");
    const GRASS = new THREE.Color("#4f7f33");
    const FOREST = new THREE.Color("#2c5426");
    const MOSS_ROCK = new THREE.Color("#5b5d4c");
    const CRAG = new THREE.Color("#3e3d3a");
    const SEABED = new THREE.Color("#c2b27e");
    // palms (a leaning trunk and a crown of drooping fronds), bushes, shore rocks, houses and lighthouses: one instanced
    // mesh of each per island, so an island out of view costs nothing to draw
    const foliageMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, flatShading: true, side: THREE.DoubleSide }));
    const palmGeos = Array.from({ length: 5 }, (_, i) => keep(palmModel(7300 + i).geometry));
    const treeGeos = Array.from({ length: 5 }, (_, i) => keep(broadleaf(7400 + i).geometry));
    const bushGeos = Array.from({ length: 3 }, (_, i) => keep(bushModel(7500 + i)));
    const boulderGeos = Array.from({ length: 3 }, (_, i) => keep(rockGeometry(7600 + i, 1)));
    const rockGeo = keep(new THREE.DodecahedronGeometry(1, 0));
    const rockMat = keep(new THREE.MeshStandardMaterial({ color: "#7d766c", roughness: 0.95, flatShading: true }));
    const boulderMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
    const wallGeo = keep(new THREE.BoxGeometry(3, 2.4, 3).translate(0, 1.2, 0));
    // the harbour towns' houses: the
    // home island's half-timbered and stone houses, a few kinds, instanced (front to +z)
    const HOUSE_KINDS: HouseSpec[] = [
      { w: 3.6, d: 3.0, floors: 2, stoneLower: false, plaster: "#efe0c2", roof: "#b04a2c", shutter: "#2f5d7a", jetty: true, chimney: true },
      { w: 3.2, d: 2.8, floors: 1, stoneLower: true, plaster: "#e8d6b0", roof: "#9c3d24", shutter: "#5a1f1a", chimney: true },
      { w: 3.8, d: 3.0, floors: 2, stoneLower: false, plaster: "#dfc49a", roof: "#c4532d", shutter: "#3c6e47", jetty: true, awning: ["#2f5d7a", "#f3e7cf"], sign: true },
      { w: 3.4, d: 3.0, floors: 2, stoneLower: true, plaster: "#f4ead6", roof: "#7a5232", shutter: "#5a1f1a", balcony: true },
      { w: 4.0, d: 3.2, floors: 3, stoneLower: false, plaster: "#efe0c2", roof: "#c7653a", shutter: "#3c6e47", jetty: true, dormer: true, chimney: true },
    ];
    const houseGeos = HOUSE_KINDS.map((s, i) => keep(house(9100 + i, s).geometry));
    /** Facing out to sea: the yaw that turns a model's +z towards (dx, dz). */
    const faceTo = (dx: number, dz: number) => Math.atan2(dx, dz);
    // ---- harbour towns (— a stone quay along the water, wooden piers with barrels,
    // rows of tall houses packed close and climbing from the waterfront, a church and its tower) -------------------------
    const unitBox = keep(new THREE.BoxGeometry(1, 1, 1));
    const postGeo = keep(new THREE.CylinderGeometry(0.22, 0.28, 1, 6).translate(0, -0.5, 0));
    const barrelGeo = keep(new THREE.CylinderGeometry(0.42, 0.42, 1.05, 8).translate(0, 0.52, 0));
    const churchGeo = keep(house(9200, { w: 5, d: 7.5, floors: 2, stoneLower: true, plaster: "#e8e0d0", roof: "#6d4a32", shutter: "#3a2a1e" }).geometry);
    const belfryGeo = keep(tower(9201, 1.5, 10, { roof: "#8a4a2c", flag: true, banner: "#f2ece0" }).geometry);
    interface TownParts {
      houses: THREE.Matrix4[][];
      quay: THREE.Matrix4[];
      deck: THREE.Matrix4[];
      posts: THREE.Matrix4[];
      barrels: THREE.Matrix4[];
      church: THREE.Matrix4[];
      belfry: THREE.Matrix4[];
      walls: THREE.Matrix4[];
      bastions: THREE.Matrix4[];
      keeps: THREE.Matrix4[];
      market: THREE.Matrix4[];
      tavern: THREE.Matrix4[];
      well: THREE.Matrix4[];
      warehouse: THREE.Matrix4[];
      light: THREE.Matrix4[];
      crane: THREE.Matrix4[];
      boat: THREE.Matrix4[];
      crate: THREE.Matrix4[];
      palm: THREE.Matrix4[];
      lamp: THREE.Matrix4[];
      paving: THREE.Matrix4[];
      /** The ground the town and its fort stand on: no island trees, palms, bushes or boulders there. */
      clear: { x: number; z: number; ox: number; oz: number; u: number; v0: number; v1: number }[];
    }
    const newTown = (): TownParts => ({ houses: houseGeos.map(() => []), quay: [], deck: [], posts: [], barrels: [], church: [], belfry: [], walls: [], bastions: [], keeps: [], market: [], tavern: [], well: [], warehouse: [], light: [], crane: [], boat: [], crate: [], palm: [], lamp: [], paving: [], clear: [] });
    /** Whether (x, z) is on ground a town (or its fort) keeps clear. */
    const inTown = (t: TownParts, x: number, z: number) =>
      t.clear.some((c) => {
        const dx = x - c.x;
        const dz = z - c.z;
        const u = dx * -c.oz + dz * c.ox;
        const v = dx * c.ox + dz * c.oz;
        return Math.abs(u) < c.u && v > c.v0 && v < c.v1;
      });
    /** Drops the plants and boulders standing on a town's ground. */
    const clearTown = (t: TownParts, lists: THREE.Matrix4[][]) => {
      if (!t.clear.length) return;
      for (const list of lists) {
        const keepList = list.filter((m) => !inTown(t, m.elements[12]!, m.elements[14]!));
        list.length = 0;
        list.push(...keepList);
      }
    };
    /** A harbour's fort keeps its ground clear too (square, with room round the bastions). */
    const clearFort = (t: TownParts, site: HarbourSite) => t.clear.push({ x: site.fx, z: site.fz, ox: site.ox, oz: site.oz, u: site.half + 14, v0: -(site.half + 14), v1: site.half + 14 });
    // the town's other buildings: the home island's market, tavern and well, a long stone warehouse, a harbour light
    const marketGeo = keep(marketplace(9301).geometry);
    const tavernGeo = keep(tavern(9302).geometry);
    const wellGeo = keep(well(9303).geometry);
    const warehouseGeo = keep(house(9304, { w: 6.4, d: 4, floors: 1, stoneLower: true, plaster: "#d8c8a8", roof: "#7a5232", shutter: "#3a2a1e" }).geometry);
    const harbourLightGeo = keep(tower(9305, 1.4, 9, { roof: "#4a3a2c", lantern: true }).geometry);
    // a wooden harbour crane: a post, a jib, a rope and a hook, a bale on it (+z the water)
    const craneGeo = (() => {
      const k = new Kit();
      k.add(new THREE.BoxGeometry(0.5, 6, 0.5), "#5a3f28", mat(0, 3, 0));
      k.add(new THREE.BoxGeometry(0.3, 0.3, 5.4), "#6e4f33", mat(0, 5.7, 2.2, -0.18, 0, 0));
      k.add(new THREE.BoxGeometry(0.25, 2.6, 0.25), "#6e4f33", mat(0, 4.3, 0.9, 0.75, 0, 0));
      k.add(new THREE.BoxGeometry(0.06, 3, 0.06), "#2a241e", mat(0, 4.7, 4.7));
      k.add(new THREE.BoxGeometry(1, 0.8, 0.8), "#b89a6a", mat(0, 3, 4.7));
      k.add(new THREE.BoxGeometry(1.2, 0.3, 1.2), "#4a3424", mat(0, 0.15, 0));
      return keep(k.build());
    })();
    // a rowing boat: a tapered hull with thwarts (+z the bow)
    const boatGeo = (() => {
      const hull = new THREE.BoxGeometry(1.3, 0.55, 3.4, 2, 2, 6);
      const p = hull.getAttribute("position");
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i) / 1.7;
        const narrow = 1 - Math.pow(Math.abs(z), 2.2) * 0.85;
        p.setX(i, p.getX(i) * narrow * (p.getY(i) < 0 ? 0.7 : 1));
        p.setY(i, p.getY(i) + Math.pow(Math.abs(z), 2) * 0.25);
      }
      hull.computeVertexNormals();
      const k = new Kit();
      k.add(hull, "#6e4f33", mat(0, 0.12, 0));
      for (const z of [-0.6, 0.5]) k.add(new THREE.BoxGeometry(1.0, 0.08, 0.3), "#8a6a44", mat(0, 0.32, z));
      return keep(k.build());
    })();
    const crateGeo = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const crateMat = keep(new THREE.MeshStandardMaterial({ color: "#8a6a44", roughness: 0.85 }));
    const barrelMat = keep(new THREE.MeshStandardMaterial({ color: "#7a5232", roughness: 0.8 }));
    const jettyMat = keep(new THREE.MeshStandardMaterial({ color: "#6e4f33", roughness: 0.85 }));
    // round shot piled in a pyramid by the guns
    const batteryMat = keep(new THREE.MeshStandardMaterial({ color: "#a89878", roughness: 0.9 }));
    // a gun on its carriage for the shore batteries (+z the sea)
    const shoreGunGeo = (() => {
      const k = new Kit();
      k.add(new THREE.BoxGeometry(1.0, 0.5, 1.6), "#4b301c", mat(0, 0.3, -0.2));
      for (const x of [-0.5, 0.5]) for (const z of [-0.7, 0.4]) k.add(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 10), "#2a1a10", mat(x, 0.28, z, 0, 0, Math.PI / 2));
      k.add(new THREE.CylinderGeometry(0.2, 0.28, 2.4, 10), "#2b2d30", mat(0, 0.72, 0.4, Math.PI / 2, 0, 0));
      return keep(k.build());
    })();
    const shotPileGeo = (() => {
      const k = new Kit();
      const r = 0.24;
      for (let layer = 0; layer < 3; layer++) {
        const n = 3 - layer;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) k.add(new THREE.SphereGeometry(r, 8, 6), "#2a2c30", mat((i - (n - 1) / 2) * r * 2, r + layer * r * 1.45, (j - (n - 1) / 2) * r * 2));
      }
      return keep(k.build());
    })();
    // a quay lantern on its post
    const lampPostGeo = (() => {
      const k = new Kit();
      k.add(new THREE.CylinderGeometry(0.09, 0.12, 3, 6), "#2a241e", mat(0, 1.5, 0));
      k.add(new THREE.BoxGeometry(0.42, 0.55, 0.42), "#ffd98a", mat(0, 3.25, 0));
      k.add(new THREE.ConeGeometry(0.36, 0.3, 4), "#2a241e", mat(0, 3.68, 0, 0, Math.PI / 4, 0));
      return keep(k.build());
    })();
    const bastionGeo = keep(bastion(9202, FORT_WALL_H + 0.3).geometry);
    const keepGeo = keep(fortKeep(9203).geometry);
    const WALL_H = 7;
    const wallGeo2 = keep(curtainWall(9204, 34, WALL_H, 5).geometry);
    const boxAt = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(sx, sy, sz));
    /**
     * Lays out a harbour town along a stretch of coast: from a point near the shore (sx, sz) and the way out to sea (ox, oz),
     * `cols` plots along the shore, each with its piece of stone quay at the water's edge and `rows` houses behind it, a pier
     * out from every third, barrels about, and the church with its tower at the back in the middle. `keep` drops what falls
     * outside (a great land's tile).
     */
    const harbourTown = (t: TownParts, sx: number, sz: number, ox: number, oz: number, ground: (x: number, z: number) => number, rnd: () => number, cols: number, rows: number, keep: (x: number, z: number) => boolean = () => true) => {
      const tx = -oz;
      const tz = ox;
      const yaw = faceTo(ox, oz);
      const W = 8.4;
      // its ground: along the shore its plots and a margin, back from the water past its last row (and out over the quay)
      t.clear.push({ x: sx, z: sz, ox, oz, u: (cols / 2) * W + 12, v0: -(6.5 + rows * 8.2 + 16), v1: 30 });
      for (let c = 0; c < cols; c++) {
        const along = (c - (cols - 1) / 2) * W;
        const lx = sx + tx * along;
        const lz = sz + tz * along;
        // the water's edge on this plot's line: walk out from inland until the ground drops under the sea
        let coast: { x: number; z: number } | null = null;
        let wasLand = false;
        for (let d = -60; d <= 60; d += 1.5) {
          const x = lx + ox * d;
          const z = lz + oz * d;
          const land = ground(x, z) > 0.4;
          if (land) wasLand = true;
          else if (wasLand) {
            coast = { x: x - ox * 1.5, z: z - oz * 1.5 };
            break;
          }
        }
        if (!coast) continue;
        const top = Math.max(1.3, ground(coast.x - ox * 3, coast.z - oz * 3) + 0.2);
        const mid = Math.floor(cols / 2);
        // the waterfront: a paved street behind the quay, a lantern on every plot, crates stacked here and there
        const sx2 = coast.x - ox * 3.2;
        const sz2 = coast.z - oz * 3.2;
        if (keep(sx2, sz2)) {
          t.paving.push(boxAt(sx2, Math.max(top, ground(sx2, sz2)) - 0.05, sz2, yaw, W + 0.1, 0.2, 4.6));
          t.lamp.push(boxAt(coast.x - ox * 0.9 + tx * W * 0.45, top, coast.z - oz * 0.9 + tz * W * 0.45, yaw, 1, 1, 1));
          if (rnd() < 0.45)
            for (let b = 0; b < 2 + Math.floor(rnd() * 3); b++) {
              const cs = 0.8 + rnd() * 0.5;
              t.crate.push(boxAt(coast.x - ox * (1.6 + rnd() * 1.4) + tx * (rnd() - 0.5) * 5, top + (b > 2 ? cs : 0), coast.z - oz * (1.6 + rnd() * 1.4) + tz * (rnd() - 0.5) * 5, rnd() * 0.6, cs, cs, cs));
            }
        }
        // a harbour light at the far end of the quay
        if (c === cols - 1 && cols >= 3) {
          const lx2 = coast.x + tx * W * 0.8 - ox * 1.5;
          const lz2 = coast.z + tz * W * 0.8 - oz * 1.5;
          if (keep(lx2, lz2)) t.light.push(boxAt(lx2, Math.max(top, ground(lx2, lz2)) - 0.3, lz2, 0, 1.25, 1.25, 1.25));
        }
        // the quay: a stone wall at the water's edge, its top level with the street behind
        const qx = coast.x + ox * 0.5;
        const qz = coast.z + oz * 0.5;
        if (keep(qx, qz)) t.quay.push(boxAt(qx, top - 2.5, qz, yaw, W + 0.2, 5, 4));
        if (keep(qx, qz) && rnd() < 0.6) for (let b = 0; b < 1 + Math.floor(rnd() * 3); b++) t.barrels.push(boxAt(qx - ox * 0.8 + tx * (rnd() - 0.5) * 6, top, qz - oz * 0.8 + tz * (rnd() - 0.5) * 6, rnd() * 6, 1, 1, 1));
        // a pier out from every third plot, on posts, with barrels and crates on its deck
        if (c % 3 === 1) {
          const len = 16 + rnd() * 10;
          const px = qx + ox * (2 + len / 2);
          const pz = qz + oz * (2 + len / 2);
          if (keep(px, pz)) {
            t.deck.push(boxAt(px, top - 0.35, pz, yaw, 3.2, 0.35, len));
            // a crane at its root, a rowing boat or two moored alongside
            t.crane.push(boxAt(qx + ox * 1.2 + tx * 2.4, top, qz + oz * 1.2 + tz * 2.4, yaw, 1, 1, 1));
            for (let b = 0; b < 1 + Math.floor(rnd() * 2); b++) {
              const k2 = 5 + rnd() * (len - 6);
              const side = b % 2 ? -1 : 1;
              t.boat.push(boxAt(qx + ox * (2 + k2) + tx * side * 2.9, 0.05, qz + oz * (2 + k2) + tz * side * 2.9, yaw + (rnd() - 0.5) * 0.25, 1.2, 1.2, 1.2));
            }
            for (let k = 0; k <= len; k += 4)
              for (const sd of [-1.5, 1.5]) t.posts.push(boxAt(qx + ox * (2 + k) + tx * sd, top + 0.6, qz + oz * (2 + k) + tz * sd, 0, 1, top + 4, 1));
            for (let b = 0; b < 2 + Math.floor(rnd() * 4); b++) {
              const k = 2 + rnd() * len;
              t.barrels.push(boxAt(qx + ox * (2 + k) + tx * (rnd() - 0.5) * 2, top - 0.17, qz + oz * (2 + k) + tz * (rnd() - 0.5) * 2, rnd() * 6, 1, 1, 1));
            }
          }
        }
        // the houses: rows behind the quay, close together, fronts to the harbour, stepping up the slope
        for (let row = 0; row < rows; row++) {
          const back = 6.5 + row * 8.2 + (rnd() - 0.5) * 1.2;
          const x = coast.x - ox * back + tx * (rnd() - 0.5) * 1.6;
          const z = coast.z - oz * back + tz * (rnd() - 0.5) * 1.6;
          if (!keep(x, z)) continue;
          const h = ground(x, z);
          if (h < 0.8 || h > 45) continue;
          if (Math.abs(ground(x + ox * 3, z + oz * 3) - ground(x - ox * 3, z - oz * 3)) > 6) continue;
          if (c === mid && row === rows - 1 && rows >= 3) {
            t.church.push(boxAt(x, h - 0.3, z, yaw, 1.45, 1.45, 1.45));
            t.belfry.push(boxAt(x + tx * 6.5, ground(x + tx * 6.5, z + tz * 6.5) - 0.3, z + tz * 6.5, 0, 1.3, 1.3, 1.3));
            continue;
          }
          // the plaza in the middle: the market behind the quay, the well and a palm in the square behind it
          if (c === mid && row === 0 && cols >= 3) {
            t.market.push(boxAt(x, h - 0.2, z, yaw, 1.3, 1.3, 1.3));
            continue;
          }
          if (c === mid && row === 1 && rows >= 2) {
            t.well.push(boxAt(x, h - 0.2, z, yaw, 1.3, 1.3, 1.3));
            const pa = x + tx * 3.2;
            const pb = z + tz * 3.2;
            t.palm.push(boxAt(pa, ground(pa, pb) - 0.3, pb, rnd() * 6, 1.8, 1.8 + rnd() * 0.5, 1.8));
            continue;
          }
          // the tavern beside the square; long stone warehouses at either end of the waterfront
          if (c === mid + 1 && row === 1 && cols >= 5) {
            t.tavern.push(boxAt(x, h - 0.3, z, yaw, 1.3, 1.3, 1.3));
            continue;
          }
          if ((c === 0 || c === cols - 1) && row === 0 && cols >= 5) {
            t.warehouse.push(boxAt(x, h - 0.3, z, yaw, 1.3, 1.3, 1.3));
            continue;
          }
          // taller houses at the back, so the town climbs
          const kinds = row === 0 ? [0, 1, 2, 3] : [0, 2, 3, 4];
          const kind = kinds[Math.floor(rnd() * kinds.length)]!;
          const sc = 1.3 + rnd() * 0.2;
          t.houses[kind]!.push(boxAt(x, h - 0.3, z, yaw + (rnd() - 0.5) * 0.12, sc, sc * (0.95 + rnd() * 0.15), sc));
        }
      }
    };
    // the harbours' forts, each its own group so it can fall and be rebuilt: four curtain walls, a
    // round bastion at each corner, the keep inside and its flag (the crown's white, the captain's black once taken)
    interface FortView {
      group: THREE.Group;
      parts: { mesh: THREE.Object3D; base: THREE.Matrix4; ruin: THREE.Matrix4 }[];
      walls: THREE.Mesh[];
      bastions: THREE.Mesh[];
      keep: THREE.Object3D;
      flag: THREE.Mesh;
      /** Where the damage shows: the breach in the sea wall, the second in a side wall, the front bastion, the barracks. */
      at: { breach: THREE.Vector3; breach2: THREE.Vector3; bastion: THREE.Vector3; barracks: THREE.Vector3 };
      side: number;
      front: number;
      stage: number;
      fx: { smoke: ReturnType<typeof vfx.toggle>[]; fire: ReturnType<typeof vfx.toggle>[] } | null;
      bar: { sprite: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; shown: number } | null;
      alarm: THREE.Sprite | null;
    }
    /** The Jolly Roger: a black flag with a white skull and crossbones. */
    const jollyTex = (() => {
      const c = document.createElement("canvas");
      c.width = 192;
      c.height = 120;
      const g = c.getContext("2d")!;
      g.fillStyle = "#141210";
      g.fillRect(0, 0, 192, 120);
      g.strokeStyle = "#f3ead2";
      g.lineCap = "round";
      g.lineWidth = 11;
      g.beginPath();
      g.moveTo(58, 52);
      g.lineTo(134, 104);
      g.moveTo(134, 52);
      g.lineTo(58, 104);
      g.stroke();
      g.fillStyle = "#f3ead2";
      for (const [x, y] of [[56, 50], [136, 50], [56, 106], [136, 106]]) {
        g.beginPath();
        g.arc(x!, y!, 7, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.arc(96, 46, 27, 0, Math.PI * 2);
      g.fill();
      g.fillRect(80, 62, 32, 18);
      g.fillStyle = "#141210";
      for (const x of [86, 106]) {
        g.beginPath();
        g.arc(x, 44, 7.5, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.moveTo(96, 54);
      g.lineTo(91, 62);
      g.lineTo(101, 62);
      g.fill();
      for (const x of [87, 96, 105]) g.fillRect(x - 1, 66, 2, 13);
      const t = keep(new THREE.CanvasTexture(c));
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const fortViews = new Map<string, FortView>();
    const breachGeo = keep(breachedWall(9205, 34, FORT_WALL_H, 5).geometry);
    const flagGeo = keep(new THREE.PlaneGeometry(3.2, 2).translate(1.6, 0, 0));
    // an islet of radius 10 (scaled to each): the sand from 4.8 m down to the top, and the grass on the flat top
    const isletSandGeo = keep(new THREE.CylinderGeometry(7.2, 10, ISLET_TOP + 3, 24, 1).translate(0, -(ISLET_TOP + 3) / 2, 0));
    const isletTopGeo = keep(new THREE.CylinderGeometry(10, 10.2, 0.25, 24, 1).translate(0, 0.05, 0));
    const isletSandMat = keep(new THREE.MeshStandardMaterial({ color: "#e2d29e", roughness: 0.95, flatShading: true }));
    const isletGrassMat = keep(new THREE.MeshStandardMaterial({ color: "#5d8c37", roughness: 0.95, flatShading: true }));
    for (const site of harbourSites()) {
      const ground = groundOf(site);
      const group = new THREE.Group();
      const tx = -site.oz;
      const tz = site.ox;
      const k = site.half / 17;
      const at = (u: number, v: number) => ({ x: site.fx + tx * u + site.ox * v, z: site.fz + tz * u + site.oz * v });
      const hf = site.half;
      const corners = [at(-hf, -hf), at(hf, -hf), at(hf, hf), at(-hf, hf)];
      const tops = corners.map((c) => ground(c.x, c.z));
      const top = Math.max(...tops) + 5;
      const low = Math.min(...tops) - 1.5;
      const parts: { mesh: THREE.Object3D; base: THREE.Matrix4; ruin: THREE.Matrix4 }[] = [];
      const R = rngFor(site.fx * 3 + site.fz);
      if (site.islet) {
        // the islet: sand shelving from under the sea to a grassy flat top, a few palms round the fort
        const it = site.islet;
        const sand = new THREE.Mesh(isletSandGeo, isletSandMat);
        sand.position.set(it.x, ISLET_TOP, it.z);
        sand.scale.set(it.r / 10, 1, it.r / 10);
        sand.receiveShadow = true;
        group.add(sand);
        const grass = new THREE.Mesh(isletTopGeo, isletGrassMat);
        grass.position.set(it.x, ISLET_TOP, it.z);
        grass.scale.set(it.flat / 10, 1, it.flat / 10);
        grass.receiveShadow = true;
        group.add(grass);
        // (between the bastions, which point along the diagonals: off the middle of a wall, out on the sand)
        for (let k = 0; k < 3; k++) {
          const a = Math.atan2(site.oz, site.ox) + (Math.floor(R() * 4) * Math.PI) / 2 + (R() - 0.5) * 0.35;
          const rr = it.flat + (it.r - it.flat) * 0.45;
          const palm = new THREE.Mesh(palmGeos[k % palmGeos.length]!, foliageMat);
          const px = it.x + Math.cos(a) * rr;
          const pz = it.z + Math.sin(a) * rr;
          palm.position.set(px, groundOf(site)(px, pz) - 0.3, pz);
          palm.rotation.y = R() * 6;
          palm.scale.setScalar(1.6 + R() * 0.6);
          group.add(palm);
        }
      }
      const place = (geo: THREE.BufferGeometry, m: THREE.Matrix4, ruinY: number) => {
        const mesh = new THREE.Mesh(geo, foliageMat);
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(m);
        mesh.castShadow = true;
        group.add(mesh);
        // in ruins: knocked down to a stump, a little askew
        const p = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const sc = new THREE.Vector3();
        m.decompose(p, q, sc);
        const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.12, 0, (R() - 0.5) * 0.12));
        const ruin = new THREE.Matrix4().compose(p, tilt.multiply(q), new THREE.Vector3(sc.x, sc.y * ruinY, sc.z));
        parts.push({ mesh, base: m.clone(), ruin });
        return mesh;
      };
      // each wall's outer face (+z of the model) turned to the outside: the model's +z is the sea, its +x the shore's −t
      const sides: [number, number, number][] = [
        [0, -hf, Math.PI],
        [hf, 0, -Math.PI / 2],
        [0, hf, 0],
        [-hf, 0, Math.PI / 2],
      ];
      const walls: THREE.Mesh[] = [];
      for (const [u, v, turn] of sides) {
        const p = at(u, v);
        walls.push(place(wallGeo2, boxAt(p.x, low, p.z, site.yaw + turn, (hf * 2) / 34, (top - low) / FORT_WALL_H, 1), 0.38));
      }
      const bastions: THREE.Mesh[] = [];
      // the bastions: arrowheads pointing out along the corners' diagonals (model +x is −t, +z is the sea)
      const bk = Math.max(0.65, k);
      [
        [-hf, -hf],
        [hf, -hf],
        [hf, hf],
        [-hf, hf],
      ].forEach(([u, v], i) => {
        const c = corners[i]!;
        const turn = Math.atan2(-Math.sign(u!), Math.sign(v!));
        bastions.push(place(bastionGeo, boxAt(c.x, low, c.z, site.yaw + turn, bk, (top - low + 0.3) / (FORT_WALL_H + 0.3), bk), 0.72));
      });
      // inside: the watchtower (with the flagstaff) and the barracks along the back wall
      const kp = at(hf * 0.35, -hf * 0.45);
      const ks = Math.max(0.6, k);
      const kg = ground(kp.x, kp.z) - 0.2;
      const keepMesh = place(keepGeo, boxAt(kp.x, kg, kp.z, site.yaw, ks, ks, ks), 0.3);
      const pole = new THREE.Mesh(unitBox, keep(new THREE.MeshStandardMaterial({ color: "#4a3a2a", roughness: 0.9 })));
      pole.position.set(kp.x, kg + 11 * ks + 3, kp.z);
      pole.scale.set(0.2, 6, 0.2);
      group.add(pole);
      const flag = new THREE.Mesh(flagGeo, keep(new THREE.MeshStandardMaterial({ color: "#f2ece0", side: THREE.DoubleSide, roughness: 0.8 })));
      flag.position.set(kp.x, kg + 11 * ks + 4.9, kp.z);
      flag.rotation.y = site.yaw + Math.PI / 2;
      group.add(flag);
      // the fort's life: in the courtyard a well, shot piled
      // by the guns, barrels and crates, a little stone powder magazine; lanterns on the sea wall's corners; a short jetty
      // out from the sea face with a boat alongside
      {
        const ks2 = Math.max(0.6, k);
        const add = (geo: THREE.BufferGeometry, x: number, z: number, yaw: number, sc: number, material: THREE.Material = foliageMat, y?: number) => {
          const m = new THREE.Mesh(geo, material);
          m.matrixAutoUpdate = false;
          m.matrix.copy(boxAt(x, y ?? ground(x, z) - 0.1, z, yaw, sc, sc, sc));
          m.castShadow = true;
          group.add(m);
        };
        const court = (u: number, v: number) => at(u * hf, v * hf);
        let p = court(-0.45, 0.35);
        add(wellGeo, p.x, p.z, site.yaw, 1.1 * ks2);
        p = court(-0.5, -0.4);
        add(warehouseGeo, p.x, p.z, site.yaw + Math.PI / 2, 0.75 * ks2);
        for (const [u, v] of [[0.25, 0.55], [-0.1, 0.6]] as [number, number][]) {
          p = court(u, v);
          add(shotPileGeo, p.x, p.z, R() * 6, ks2);
        }
        for (let b = 0; b < 5; b++) {
          p = court(0.55 + (R() - 0.5) * 0.15, 0.15 + (R() - 0.5) * 0.4);
          add(b % 2 ? crateGeo : barrelGeo, p.x, p.z, R() * 6, 0.9 * ks2, b % 2 ? crateMat : barrelMat);
        }
        for (const u of [-1, 1]) {
          p = at(u * (hf - 1.5), hf - 1.2);
          add(lampPostGeo, p.x, p.z, site.yaw, ks2, foliageMat, low + (top - low) - 0.2);
        }
        // the jetty: out from the middle of the sea face over the water, a boat alongside
        const jl = 14 * Math.max(0.75, k);
        const j0 = hf + 2.6;
        const jm = at(0, j0 + jl / 2);
        const deck = new THREE.Mesh(unitBox, jettyMat);
        deck.matrixAutoUpdate = false;
        deck.matrix.copy(boxAt(jm.x, 1.05, jm.z, site.yaw, 3, 0.3, jl));
        deck.castShadow = true;
        group.add(deck);
        for (let d = 0; d <= jl; d += 3.5)
          for (const sd of [-1.3, 1.3]) {
            const q = at(sd, j0 + d);
            const post = new THREE.Mesh(postGeo, jettyMat);
            post.matrixAutoUpdate = false;
            post.matrix.copy(boxAt(q.x, 1.6, q.z, 0, 1, 5, 1));
            group.add(post);
          }
        const bq = at(2.8, j0 + jl * 0.6);
        add(boatGeo, bq.x, bq.z, site.yaw + 0.1, 1.2, foliageMat, 0.05);
        // more inside: an officers' house, a second storehouse,
        // more shot by the guns
        p = court(0.45, 0.42);
        add(houseGeos[3]!, p.x, p.z, site.yaw + Math.PI, 1.05 * ks2);
        p = court(-0.55, 0.05);
        add(warehouseGeo, p.x, p.z, site.yaw + Math.PI / 2, 0.7 * ks2);
        for (const [u, v] of [[0.62, -0.05], [-0.25, -0.05], [0.05, 0.25]] as [number, number][]) {
          p = court(u, v);
          add(shotPileGeo, p.x, p.z, R() * 6, ks2);
        }
        // a shore battery beside the fort on land: a low stone platform with three guns trained on the sea
        for (const side of [-1, 1]) {
          const b0 = at(side * (hf + 16), hf - 4);
          if (ground(b0.x, b0.z) < 0.6 || ground(b0.x + site.ox * 6, b0.z + site.oz * 6) > 6) continue;
          const plat = new THREE.Mesh(unitBox, batteryMat);
          plat.matrixAutoUpdate = false;
          plat.matrix.copy(boxAt(b0.x, ground(b0.x, b0.z) + 0.3, b0.z, site.yaw, 13, 1.4, 6));
          plat.castShadow = plat.receiveShadow = true;
          group.add(plat);
          for (let g = -1; g <= 1; g++) {
            const gp = at(side * (hf + 16) + g * 4, hf - 2.5);
            add(shoreGunGeo, gp.x, gp.z, site.yaw, 1.2, foliageMat, ground(b0.x, b0.z) + 1.0);
          }
          break;
        }
      }
      root.add(group);
      // the second breach goes into one of the side walls, the burning bastion is one of the two on the sea front
      const sideWall = R() < 0.5 ? 1 : 3;
      const frontBastion = R() < 0.5 ? 2 : 3;
      const wallTop = (x: number, z: number) => new THREE.Vector3(x, ground(x, z) + FORT_WALL_H * 0.7, z);
      const b2 = at(sideWall === 1 ? hf : -hf, 0);
      const fb = corners[frontBastion]!;
      fortViews.set(site.id, {
        group,
        parts,
        walls,
        bastions,
        keep: keepMesh,
        flag,
        at: { breach: wallTop(at(0, hf).x, at(0, hf).z), breach2: wallTop(b2.x, b2.z), bastion: wallTop(fb.x, fb.z), barracks: new THREE.Vector3(kp.x + tx * 11 * ks, kg + 6.2 * ks, kp.z + tz * 11 * ks) },
        side: sideWall,
        front: frontBastion,
        stage: 0,
        fx: null,
        bar: null,
        alarm: null,
      });
    }
    /**
     * A fort as fought: at 70 % a
     * breach is blown in the sea wall, rubble spilling out and smoke rising; at 40 % a front bastion is shattered and
     * burns; when it falls a side wall is breached too and the barracks burn, the flag comes down. The rest stands.
     */
    const stageOf = (run: SiteRun) => (run.state === "taken" || run.fallen ? 3 : run.hp / run.max <= 0.4 ? 2 : run.hp / run.max <= 0.7 ? 1 : 0);
    const effectsOf = (v: FortView) => {
      if (!v.fx) {
        const sm = (at: THREE.Vector3, k: number) => vfx.toggle(vfx.stackSmoke(root, at, k));
        const fi = (at: THREE.Vector3, k: number) => vfx.fire(at, k).map((ps) => vfx.toggle(ps));
        v.fx = {
          smoke: [sm(v.at.breach, 5), sm(v.at.breach2, 4.2), sm(v.at.barracks, 4.6)],
          fire: [...fi(v.at.bastion, 5), ...fi(v.at.barracks, 5.5)],
        };
        for (const t of [...v.fx.smoke, ...v.fx.fire]) t.pause();
      }
      return v.fx;
    };
    const boom = (at: THREE.Vector3) => {
      blast(at);
      sfx.blast(earVol(at));
      for (let i = 0; i < 3; i++) hitWood(at.clone().add(new THREE.Vector3((rnd() - 0.5) * 6, rnd() * 2, (rnd() - 0.5) * 6)), new THREE.Vector3(0, 1, 0));
    };
    drawFort = (run, live = true) => {
      const v = fortViews.get(run.site.id);
      if (!v) return;
      const stage = stageOf(run);
      const ours = run.state === "taken";
      if (stage !== v.stage) {
        const up = stage > v.stage;
        v.walls[2]!.geometry = stage >= 1 ? breachGeo : wallGeo2;
        v.walls[v.side]!.geometry = stage >= 3 ? breachGeo : wallGeo2;
        const fb = v.parts.find((p) => p.mesh === v.bastions[v.front]);
        if (fb) fb.mesh.matrix.copy(stage >= 2 ? fb.ruin : fb.base);
        if (stage > 0 || v.fx) {
          const fx = effectsOf(v);
          const on = [stage >= 1, stage >= 3, stage >= 3];
          fx.smoke.forEach((t, i) => (on[i] ? t.play() : t.pause()));
          fx.fire.forEach((t, i) => ((i < 2 ? stage >= 2 : stage >= 3) && !ours ? t.play() : t.pause()));
        }
        if (up && live) {
          if (stage >= 1 && v.stage < 1) boom(v.at.breach);
          if (stage >= 2 && v.stage < 2) boom(v.at.bastion);
          if (stage >= 3 && v.stage < 3) {
            boom(v.at.breach2);
            boom(v.at.barracks);
          }
        }
        v.stage = stage;
      }
      if (ours && v.fx) for (const t of v.fx.fire) t.pause();
      const fm = v.flag.material as THREE.MeshStandardMaterial;
      if ((fm.map === jollyTex) !== ours) {
        fm.map = ours ? jollyTex : null;
        fm.needsUpdate = true;
      }
      fm.color.set("#f2ece0");
      v.flag.visible = stage < 3 || ours;
      v.flag.scale.setScalar(ours ? 1.8 : 1);
      if (v.bar) paintBar(v, run);
    };
    /** The fort's health bar: its name and what is left of its walls, over the fort. */
    const paintBar = (v: FortView, run: SiteRun) => {
      const bar = v.bar!;
      const f = Math.max(0, run.hp / run.max);
      const shown = Math.round(f * 100);
      if (shown === bar.shown) return;
      bar.shown = shown;
      const c = bar.ctx;
      const W = c.canvas.width;
      const H = c.canvas.height;
      c.clearRect(0, 0, W, H);
      c.fillStyle = "rgba(8, 20, 32, 0.78)";
      c.beginPath();
      c.roundRect(4, 4, W - 8, H - 8, 18);
      c.fill();
      c.strokeStyle = "rgba(240, 201, 107, 0.85)";
      c.lineWidth = 4;
      c.stroke();
      c.fillStyle = "#f6e7c1";
      c.font = "bold 34px Georgia, serif";
      c.textAlign = "center";
      c.fillText(`${run.site.name} · ${run.site.kind === "fort" ? "Fort" : "Battery"}`, W / 2, 46);
      c.fillStyle = "rgba(0, 0, 0, 0.55)";
      c.fillRect(30, 66, W - 60, 30);
      c.fillStyle = f > 0.6 ? "#5fbf4a" : f > 0.3 ? "#e3b23c" : "#d4452c";
      c.fillRect(30, 66, (W - 60) * f, 30);
      c.strokeStyle = "rgba(255, 255, 255, 0.35)";
      c.lineWidth = 2;
      c.strokeRect(30, 66, W - 60, 30);
      bar.tex.needsUpdate = true;
    };
    showBar = (run, on) => {
      const v = fortViews.get(run.site.id);
      if (!v) return;
      if (on && !v.bar) {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 112;
        const tex = keep(new THREE.CanvasTexture(canvas));
        tex.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })));
        sprite.renderOrder = 20;
        const g = groundOf(run.site)(run.site.fx, run.site.fz);
        sprite.position.set(run.site.fx, g + FORT_WALL_H + 15, run.site.fz);
        sprite.scale.set(30, 6.6, 1);
        v.group.add(sprite);
        v.bar = { sprite, ctx: canvas.getContext("2d")!, tex, shown: -1 };
        paintBar(v, run);
      }
      if (v.bar) v.bar.sprite.visible = on;
    };
    showAlarm = (run, on) => {
      const v = fortViews.get(run.site.id);
      if (!v) return;
      if (on && !v.alarm) {
        const c = document.createElement("canvas");
        c.width = 512;
        c.height = 112;
        const g = c.getContext("2d")!;
        g.fillStyle = "rgba(120, 16, 12, 0.88)";
        g.beginPath();
        g.roundRect(4, 4, 504, 104, 20);
        g.fill();
        g.strokeStyle = "#f0c96b";
        g.lineWidth = 5;
        g.stroke();
        g.fillStyle = "#fff1d6";
        g.font = "bold 44px Georgia, serif";
        g.textAlign = "center";
        g.fillText("\u2694 UNDER ATTACK \u2694", 256, 58);
        g.font = "26px Georgia, serif";
        g.fillText(run.site.name, 256, 92);
        const tex = keep(new THREE.CanvasTexture(c));
        tex.colorSpace = THREE.SRGBColorSpace;
        const sp = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })));
        sp.renderOrder = 21;
        const gy = groundOf(run.site)(run.site.fx, run.site.fz);
        sp.position.set(run.site.fx, gy + FORT_WALL_H + 34, run.site.fz);
        sp.scale.set(60, 13, 1);
        v.group.add(sp);
        v.alarm = sp;
      }
      if (v.alarm) {
        v.alarm.visible = on;
        // it pulses, to catch the eye
        if (on) v.alarm.material.opacity = 0.75 + 0.25 * Math.sin(clock * 4);
      }
    };
    for (const run of siteRuns) drawFort(run, false);
    if (process.env.NODE_ENV !== "production") (globalThis as unknown as { __drawFort?: unknown; __showBar?: unknown }).__drawFort = drawFort;
    if (process.env.NODE_ENV !== "production") (globalThis as unknown as { __showBar?: unknown }).__showBar = showBar;
    if (process.env.NODE_ENV !== "production") (globalThis as unknown as { __forts?: unknown }).__forts = fortViews;
    const addTown = (t: TownParts, put: (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => void) => {
      houseGeos.forEach((g, i) => put(g, foliageMat, t.houses[i]!));
      put(unitBox, colourMat("#a39a88"), t.quay);
      put(unitBox, colourMat("#6e4f33"), t.deck);
      put(postGeo, colourMat("#6e4f33"), t.posts);
      put(barrelGeo, colourMat("#7a5232"), t.barrels);
      put(churchGeo, foliageMat, t.church);
      put(belfryGeo, foliageMat, t.belfry);
      put(wallGeo2, foliageMat, t.walls);
      put(bastionGeo, foliageMat, t.bastions);
      put(keepGeo, foliageMat, t.keeps);
      put(marketGeo, foliageMat, t.market);
      put(tavernGeo, foliageMat, t.tavern);
      put(wellGeo, foliageMat, t.well);
      put(warehouseGeo, foliageMat, t.warehouse);
      put(harbourLightGeo, foliageMat, t.light);
      put(craneGeo, foliageMat, t.crane);
      put(boatGeo, foliageMat, t.boat);
      put(crateGeo, colourMat("#8a6a44"), t.crate);
      put(palmGeos[1]!, foliageMat, t.palm);
      put(lampPostGeo, foliageMat, t.lamp);
      put(unitBox, colourMat("#b3a68c"), t.paving);
    };
    const roofGeo = keep(new THREE.ConeGeometry(2.6, 1.8, 4).rotateY(Math.PI / 4).translate(0, 3.3, 0));
    const towerGeo = keep(new THREE.CylinderGeometry(1.1, 1.6, 12, 10).translate(0, 6, 0));
    const lampGeo = keep(new THREE.CylinderGeometry(0.9, 0.9, 1.4, 10).translate(0, 12.7, 0));
    const towerMat = keep(new THREE.MeshStandardMaterial({ color: "#f2ede2", roughness: 0.7 }));
    const lampMat = keep(new THREE.MeshBasicMaterial({ color: "#ffd77a" }));
    const colourMats = new Map<string, THREE.MeshStandardMaterial>();
    const colourMat = (c: string) => {
      let m = colourMats.get(c);
      if (!m) colourMats.set(c, (m = keep(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, flatShading: true }))));
      return m;
    };
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      root.add(im);
    };
    const m4 = (x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx) =>
      new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
    // the sea rocks: broad rugged masses, tall leaning spires,
    // tilted slabs, sea arches and reefs of low rocks. Each mass is a closed, many-lobed rock body shaped by noise of its
    // own surface (no gaps), with a rugged knobbly top, smooth-shaded under the ground's per-pixel rock detail; moss
    // where the faces look up, wet dark rock at the waterline, surf round the foot
    {
      const stackNoise = (x: number, y: number, z: number, seed: number) =>
        Math.sin(x * 0.21 + seed) * Math.cos(z * 0.19 - seed * 0.7) * 0.5 +
        Math.sin(y * 0.33 + x * 0.11 + seed * 1.3) * 0.3 +
        Math.sin(x * 0.57 - z * 0.43 + y * 0.2 + seed * 2.1) * 0.2;
      const ROCK_DARK = new THREE.Color("#5e594f");
      const ROCK_LIGHT = new THREE.Color("#b3aa97");
      // rock is faceted: crisp faces catch the light like real crags (the same per-pixel detail as the ground)
      const rockMat = keep(landMat.clone());
      rockMat.flatShading = true;
      rockMat.onBeforeCompile = landMat.onBeforeCompile;
      rockMat.customProgramCacheKey = () => "sea-isle-rock";
      const MOSS = new THREE.Color("#4f6a33");
      const surfMat = keep(new THREE.MeshBasicMaterial({ color: "#f4fbff", transparent: true, opacity: 0.5, depthWrite: false }));

      /**
       * One rock body: radius r, height h, \`stretch\` longer along x, lobed and rough; \`taper\` how much it narrows to the
       * top (spires a lot); \`sharp\` how pointed its knobs are; \`tilt\` leans it over sideways (a slab), \`lean\` drifts the top.
       */
      const rockMass = (o: { r: number; h: number; stretch: number; seed: number; taper: number; sharp: number; tilt: number; lean: { x: number; z: number }; rough: number }) => {
        const Rs = rngFor(o.seed);
        const g = new THREE.CylinderGeometry(1, 1, 1, 30, 20, false);
        const crev: number[] = [];
        const pos = g.getAttribute("position") as THREE.BufferAttribute;
        const lobes = [2, 3, 5].map((k) => ({ k, amp: (0.12 + Rs() * 0.16) / (k * 0.55), ph: Rs() * 6.28, twist: (Rs() - 0.5) * 1.6 }));
        const knobs = Array.from({ length: 2 + Math.floor(Rs() * 3) }, () => ({ a: Rs() * 6.28, d: Rs() * 0.55, hgt: 0.55 + Rs() * 0.45, w: (0.25 + Rs() * 0.35) / o.sharp }));
        const bulge = Rs() * 0.25;
        const p = new THREE.Vector3();
        for (let v = 0; v < pos.count; v++) {
          p.fromBufferAttribute(pos, v);
          const t = p.y + 0.5;
          const a = Math.atan2(p.z, p.x);
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const capR = Math.abs(p.y) > 0.4999 ? Math.hypot(p.x, p.z) : 1;
          let k = 1;
          for (const lb of lobes) k += lb.amp * Math.sin(a * lb.k + lb.ph + lb.twist * t);
          const profile = 1 - o.taper * Math.pow(t, 1.3) + bulge * Math.sin(Math.PI * t);
          const rough = (stackNoise(ca * 18, t * 26, sa * 18, o.seed) * 0.13 + stackNoise(ca * 60, t * 80, sa * 60, o.seed + 5) * 0.05) * o.rough;
          // vertical clefts cut into the face, and the rock laid in strata, each layer standing a little in or out
          const cleft = Math.pow(1 - Math.abs(Math.sin(a * 5 + stackNoise(ca * 10, t * 9, sa * 10, o.seed + 2) * 2.4)), 5);
          const layer = Math.floor(t * (4 + (o.seed % 3)) + stackNoise(ca * 6, 0, sa * 6, o.seed + 4) * 0.6);
          const strata = 0.07 * Math.sin(layer * 2.3 + o.seed);
          crev.push(cleft);
          const rr = o.r * Math.max(0.08, (k * profile + rough + strata) * (1 - 0.2 * cleft * o.rough)) * capR;
          const ux = ca * capR * k;
          const uz = sa * capR * k;
          // the top: knobs over a rough lid, so it never sits flat
          let top = 0.5;
          for (const kb of knobs) {
            const d = Math.hypot(ux - Math.cos(kb.a) * kb.d, uz - Math.sin(kb.a) * kb.d);
            top = Math.max(top, kb.hgt * Math.max(0, 1 - (d / kb.w) ** 2));
          }
          top += stackNoise(ux * 12, 0, uz * 12, o.seed + 3) * 0.06;
          const y = t >= 0.9999 ? top * o.h : t * o.h * (0.6 + 0.4 * Math.min(1, top / 0.5));
          let x = ca * rr * o.stretch;
          let yy = y - 1.5;
          const z = sa * rr + o.lean.z * t * o.h;
          x += o.lean.x * t * o.h;
          // tilt over sideways about the long axis (a slab)
          if (o.tilt) {
            const zt = z * Math.cos(o.tilt) - yy * Math.sin(o.tilt);
            yy = z * Math.sin(o.tilt) + yy * Math.cos(o.tilt);
            pos.setXYZ(v, x, Math.max(-3, yy), zt);
            continue;
          }
          pos.setXYZ(v, x, yy, z);
        }
        g.computeVertexNormals();
        const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
        const cols: number[] = [];
        for (let v = 0; v < pos.count; v++) {
          const y = pos.getY(v);
          const grain = stackNoise(pos.getX(v) * 1.3, y * 2.2, pos.getZ(v) * 1.3, o.seed + 11) * 0.5 + 0.5;
          const c = ROCK_DARK.clone().lerp(ROCK_LIGHT, 0.25 + 0.65 * grain);
          // the clefts in shadow
          c.multiplyScalar(1 - 0.45 * (crev[v] ?? 0));
          const up = nrm.getY(v);
          // moss only on the ledges and the top, patchy
          if (up > 0.55 && y > 1) c.lerp(MOSS, Math.min(1, (up - 0.55) * 2.5) * (0.35 + 0.4 * grain));
          if (y < 0.6) c.multiplyScalar(0.62); // wet at the waterline
          cols.push(c.r, c.g, c.b);
        }
        g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
        return keep(g);
      };
      const place = (g: THREE.BufferGeometry, x: number, z: number, rot: number) => {
        const m = new THREE.Mesh(g, rockMat);
        m.position.set(x, 0, z);
        m.rotation.y = rot;
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
      };
      const surf = (x: number, z: number, r: number, stretch: number, rot: number) => {
        const ring = new THREE.Mesh(keep(new THREE.RingGeometry(r * 0.95, r * 1.35, 48).rotateX(-Math.PI / 2)), surfMat);
        ring.position.set(x, 0.05, z);
        ring.scale.set(stretch, 1, 1);
        ring.rotation.y = -rot;
        ring.renderOrder = 2;
        root.add(ring);
      };
      const blocks = (st: { x: number; z: number; r: number; stretch: number }, n: number, Rs: () => number) => {
        for (let k = 0; k < n; k++) {
          const a = Rs() * Math.PI * 2;
          const d = st.r * st.stretch * (0.9 + Rs() * 0.6);
          const sc = st.r * (0.1 + Rs() * 0.2);
          const b = new THREE.Mesh(boulderGeos[k % boulderGeos.length]!, boulderMat);
          b.position.set(st.x + Math.cos(a) * d, -sc * 0.35, st.z + Math.sin(a) * d);
          b.scale.set(sc * (1 + Rs() * 0.6), sc * (0.5 + Rs() * 0.5), sc);
          b.rotation.set(Rs() * 0.4, Rs() * 6.28, Rs() * 0.4);
          root.add(b);
        }
      };
      for (const st of SEA_STACKS) {
        const Rs = rngFor(st.seed + 77);
        const lean = { x: (Rs() - 0.5) * 0.3, z: (Rs() - 0.5) * 0.3 };
        // (the rotation in the world: the geometry's long axis is x; seaHeight measures the outline the same way)
        const rot = -st.rot;
        if (st.kind === "mass") {
          place(rockMass({ r: st.r, h: st.h, stretch: st.stretch, seed: st.seed, taper: 0.35, sharp: 1, tilt: 0, lean, rough: 1 }), st.x, st.z, rot);
          blocks(st, 3 + Math.floor(Rs() * 3), Rs);
        } else if (st.kind === "spire") {
          // a tall crag, sharply tapering, leaning, a broken shoulder beside it
          place(rockMass({ r: st.r, h: st.h, stretch: st.stretch, seed: st.seed, taper: 0.62, sharp: 1.8, tilt: 0, lean: { x: lean.x * 1.6, z: lean.z * 1.6 }, rough: 1.3 }), st.x, st.z, rot);
          const a = Rs() * 6.28;
          place(rockMass({ r: st.r * 0.6, h: st.h * 0.45, stretch: 1.2, seed: st.seed + 1, taper: 0.5, sharp: 1.4, tilt: 0, lean, rough: 1.2 }), st.x + Math.cos(a) * st.r * 0.9, st.z + Math.sin(a) * st.r * 0.9, Rs() * 6.28);
          blocks(st, 2 + Math.floor(Rs() * 3), Rs);
        } else if (st.kind === "slab") {
          // a long slab of rock tilted over, its top a sloping face
          place(rockMass({ r: st.r * 0.6, h: st.h * 1.6, stretch: st.stretch, seed: st.seed, taper: 0.25, sharp: 0.8, tilt: 0.35 + Rs() * 0.25, lean: { x: 0, z: 0 }, rough: 0.8 }), st.x, st.z, rot);
          blocks(st, 2 + Math.floor(Rs() * 3), Rs);
        } else if (st.kind === "arch") {
          // a sea arch: two legs and a span of rock between them, the sea running through
          const span = st.r * st.stretch * 0.72;
          const legR = st.r * 0.5;
          const c = Math.cos(rot);
          const sn = Math.sin(rot);
          const leg = (sgn: number, sd: number) =>
            place(rockMass({ r: legR, h: st.h * (0.9 + Rs() * 0.25), stretch: 1.15, seed: st.seed + sd, taper: 0.2, sharp: 1, tilt: 0, lean: { x: -sgn * 0.12, z: 0 }, rough: 1 }), st.x + c * span * sgn, st.z - sn * span * sgn, rot);
          leg(1, 1);
          leg(-1, 2);
          // the span: a thick, rough arc of rock from one leg's top to the other's
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i <= 12; i++) {
            const u = i / 12;
            pts.push(new THREE.Vector3((u * 2 - 1) * span, st.h * (0.62 + 0.3 * Math.sin(Math.PI * u)) - 1.5, 0));
          }
          const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, legR * 0.62, 14, false);
          const tp = tube.getAttribute("position") as THREE.BufferAttribute;
          for (let v = 0; v < tp.count; v++) {
            const x = tp.getX(v);
            const y = tp.getY(v);
            const z = tp.getZ(v);
            const n = stackNoise(x * 0.8, y * 0.8, z * 0.8, st.seed) * legR * 0.28;
            tp.setXYZ(v, x, y + (y > st.h * 0.5 ? n * 1.3 : n * 0.6), z * (1 + n / legR));
          }
          tube.computeVertexNormals();
          const tc: number[] = [];
          const tn = tube.getAttribute("normal") as THREE.BufferAttribute;
          for (let v = 0; v < tp.count; v++) {
            const grain = stackNoise(tp.getX(v) * 1.3, tp.getY(v) * 2.2, tp.getZ(v) * 1.3, st.seed + 11) * 0.5 + 0.5;
            const col = ROCK_DARK.clone().lerp(ROCK_LIGHT, 0.2 + 0.65 * grain);
            if (tn.getY(v) > 0.6) col.lerp(MOSS, 0.5);
            tc.push(col.r, col.g, col.b);
          }
          tube.setAttribute("color", new THREE.Float32BufferAttribute(tc, 3));
          keep(tube);
          place(tube, st.x, st.z, rot);
          blocks(st, 3 + Math.floor(Rs() * 3), Rs);
        } else {
          // a reef: a scatter of low rocks breaking the surface, surf round each
          const n = 5 + Math.floor(Rs() * 5);
          for (let k = 0; k < n; k++) {
            const a = Rs() * 6.28;
            const d = Math.sqrt(Rs()) * st.r * st.stretch;
            const rx = st.x + Math.cos(a) * d;
            const rz = st.z + Math.sin(a) * d;
            const rr = st.r * (0.18 + Rs() * 0.22);
            place(rockMass({ r: rr, h: rr * (0.6 + Rs() * 0.8) + 1.5, stretch: 1 + Rs() * 0.8, seed: st.seed + k, taper: 0.45, sharp: 1.2, tilt: 0, lean, rough: 1.2 }), rx, rz, Rs() * 6.28);
            surf(rx, rz, rr, 1.2, 0);
          }
          continue;
        }
        surf(st.x, st.z, st.r, st.kind === "slab" || st.kind === "arch" ? st.stretch * 0.9 : st.stretch, rot);
      }
    }
    ISLE_SHAPES.forEach((sh, idx) => {
      const isle = ALL_ISLES[idx]!;
      const R = rngFor(sh.seed);
      const palms: THREE.Matrix4[][] = palmGeos.map(() => []);
      const trees: THREE.Matrix4[][] = treeGeos.map(() => []);
      const bushList: THREE.Matrix4[][] = bushGeos.map(() => []);
      const boulders: THREE.Matrix4[][] = boulderGeos.map(() => []);
      const pick = <T,>(arr: T[]) => arr[Math.floor(R() * arr.length)]!;
      const rocks: THREE.Matrix4[] = [];
      const towers: THREE.Matrix4[] = [];
      const houses = new Map<string, THREE.Matrix4[]>();
      const town = newTown();
      // the ground: a grid over the island and its shelf, triangles only where some ground is above the deep
      const span = sh.R * sh.stretch * 1.25 + 14;
      const n = Math.round(Math.min(260, Math.max(48, span / 3.5)));
      const step = (span * 2) / n;
      const pos: number[] = [];
      const col: number[] = [];
      const hAt: number[] = [];
      const cAt: THREE.Color[] = [];
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const x = sh.x - span + i * step;
          const z = sh.z - span + j * step;
          hAt.push(isleHeight(sh, x, z));
        }
      const at = (i: number, j: number) => j * (n + 1) + i;
      // the colour of the ground: sand by the sea; grass and forest on the low and gentle ground; mossy rock where it is
      // steep (cliffs, ridges, crags) or high on a mountain; bare dark rock on the steepest faces
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const h = hAt[at(i, j)]!;
          const dx = (hAt[at(Math.min(n, i + 1), j)]! - hAt[at(Math.max(0, i - 1), j)]!) / (2 * step);
          const dz = (hAt[at(i, Math.min(n, j + 1))]! - hAt[at(i, Math.max(0, j - 1))]!) / (2 * step);
          const slope = Math.hypot(dx, dz);
          const up = (h - 0.9) / Math.max(1, sh.peak);
          let c: THREE.Color;
          if (h < 0.2) c = SEABED.clone().lerp(WET, Math.max(0, (h + 2) / 2.2));
          else if (h < 1.3) c = SAND.clone();
          else {
            c = GRASS.clone().lerp(FOREST, Math.min(1, up * 1.6) * 0.85);
            const rocky = Math.min(1, Math.max(0, (slope - 0.45) / 0.5) + (sh.kind === "mountain" ? Math.max(0, (up - 0.4) / 0.3) : 0));
            if (rocky > 0) c.lerp(MOSS_ROCK, rocky);
            if (slope > 1.1) c.lerp(CRAG, Math.min(1, (slope - 1.1) / 0.8));
          }
          c.offsetHSL(0, 0, (R() - 0.5) * 0.05);
          cAt.push(c);
        }
      const vert = (i: number, j: number) => {
        const k = at(i, j);
        pos.push(sh.x - span + i * step, Math.max(-3, hAt[k]!), sh.z - span + j * step);
        col.push(cAt[k]!.r, cAt[k]!.g, cAt[k]!.b);
      };
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const hs = [hAt[at(i, j)]!, hAt[at(i + 1, j)]!, hAt[at(i, j + 1)]!, hAt[at(i + 1, j + 1)]!];
          if (Math.max(...hs) < -2.6) continue;
          vert(i, j);
          vert(i, j + 1);
          vert(i + 1, j);
          vert(i + 1, j);
          vert(i, j + 1);
          vert(i + 1, j + 1);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      keep(g);
      const land = new THREE.Mesh(g, landMat);
      land.receiveShadow = true;
      root.add(land);
      // the shallows: pale turquoise fading out to sea, a line of surf on the shore (drawn over the water)
      const N = Math.round(Math.min(720, Math.max(120, sh.R / 3)));
      const rings: [number, string, number][] = [
        [1.0 - 1.6 / sh.R, "#ffffff", 0],
        [1.0, "#f4fffb", 0.7],
        [1.0 + 2.5 / sh.R, "#bff3ea", 0.5],
        [1.0 + 7 / sh.R, "#7fe0d0", 0.5],
        [1.0 + 22 / sh.R, "#4cc3c9", 0.32],
        [1.0 + 46 / sh.R, "#3aa7c4", 0],
      ];
      const sp: number[] = [];
      const sc: number[] = [];
      for (let k = 0; k < N; k++) {
        const t0 = (k / N) * Math.PI * 2;
        const t1 = ((k + 1) / N) * Math.PI * 2;
        for (let r = 0; r < rings.length - 1; r++) {
          const [u0, c0, a0] = rings[r]!;
          const [u1, c1, a1] = rings[r + 1]!;
          const p00 = coastPoint(sh, t0, u0);
          const p01 = coastPoint(sh, t1, u0);
          const p10 = coastPoint(sh, t0, u1);
          const p11 = coastPoint(sh, t1, u1);
          const C0 = new THREE.Color(c0);
          const C1 = new THREE.Color(c1);
          const quad: [{ x: number; z: number }, THREE.Color, number][] = [
            [p00, C0, a0],
            [p10, C1, a1],
            [p01, C0, a0],
            [p01, C0, a0],
            [p10, C1, a1],
            [p11, C1, a1],
          ];
          for (const [p, c, a] of quad) {
            sp.push(p.x, 0.04, p.z);
            sc.push(c.r, c.g, c.b, a);
          }
        }
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
      sg.setAttribute("color", new THREE.Float32BufferAttribute(sc, 4));
      keep(sg);
      const shoal = new THREE.Mesh(sg, shoalMat);
      shoal.renderOrder = 2;
      root.add(shoal);
      // the slope of the ground at a point
      const slopeAt = (x: number, z: number) => Math.hypot(isleHeight(sh, x + 3, z) - isleHeight(sh, x - 3, z), isleHeight(sh, x, z + 3) - isleHeight(sh, x, z - 3)) / 6;
      // palms: the coconut groves along the low ground behind the beaches, a palm often with another close by
      const palmWant = Math.round(Math.min(420, sh.R * 0.7));
      let placed = 0;
      for (let tries = 0; tries < palmWant * 8 && placed < palmWant; tries++) {
        const p = coastPoint(sh, R() * Math.PI * 2, 0.62 + R() * 0.36);
        const h = isleHeight(sh, p.x, p.z);
        if (h < 1.2 || h > 0.9 + Math.max(5, sh.peak * 0.18) || slopeAt(p.x, p.z) > 0.45) continue;
        const sc = 1.1 + R() * 0.7;
        pick(palms).push(m4(p.x, h - 0.15, p.z, R() * 6.28, sc));
        placed++;
        if (R() < 0.55) {
          const q = { x: p.x + (R() - 0.5) * 9, z: p.z + (R() - 0.5) * 9 };
          const hq = isleHeight(sh, q.x, q.z);
          if (hq > 1.2) pick(palms).push(m4(q.x, hq - 0.15, q.z, R() * 6.28, 0.9 + R() * 0.6));
        }
      }
      // forest: broadleaf trees over the slopes, thick in the hollows and thinning towards the rock (none on a flat cay's
      // sand, none on the crags)
      const treeWant = sh.kind === "flat" ? Math.round(Math.min(60, sh.R * 0.2)) : Math.round(Math.min(1100, sh.R * 1.7));
      placed = 0;
      for (let tries = 0; tries < treeWant * 8 && placed < treeWant; tries++) {
        const p = coastPoint(sh, R() * Math.PI * 2, Math.sqrt(R()) * 0.88);
        const h = isleHeight(sh, p.x, p.z);
        const up = (h - 0.9) / Math.max(1, sh.peak);
        const sl = slopeAt(p.x, p.z);
        if (h < 2.5 || sl > 0.85 || (sh.kind === "mountain" && up > 0.62)) continue;
        // thinner up the slopes
        if (R() < up * 0.9 + sl * 0.5) continue;
        const sc = 1.6 + R() * 1.4;
        pick(trees).push(m4(p.x, h - 0.4, p.z, R() * 6.28, sc, sc * (0.9 + R() * 0.3), sc));
        placed++;
        // trees grow in stands: one or two more close by
        for (let c = 0; c < 2; c++) {
          if (R() < 0.45) continue;
          const q = { x: p.x + (R() - 0.5) * 14, z: p.z + (R() - 0.5) * 14 };
          const hq = isleHeight(sh, q.x, q.z);
          if (hq < 2.5 || slopeAt(q.x, q.z) > 0.85) continue;
          const s2 = 1.4 + R() * 1.3;
          pick(trees).push(m4(q.x, hq - 0.4, q.z, R() * 6.28, s2, s2 * (0.9 + R() * 0.3), s2));
        }
        // bushes in the undergrowth
        if (R() < 0.6) {
          const q = { x: p.x + (R() - 0.5) * 12, z: p.z + (R() - 0.5) * 12 };
          const hq = isleHeight(sh, q.x, q.z);
          if (hq > 1.3) pick(bushList).push(m4(q.x, hq - 0.15, q.z, R() * 6.28, 1.2 + R() * 1.4));
        }
      }
      // bushes along the back of the beaches
      for (let k = 0; k < Math.round(Math.min(220, sh.R * 0.35)); k++) {
        const p = coastPoint(sh, R() * Math.PI * 2, 0.78 + R() * 0.17);
        const h = isleHeight(sh, p.x, p.z);
        if (h > 1.2 && slopeAt(p.x, p.z) < 0.7) pick(bushList).push(m4(p.x, h - 0.15, p.z, R() * 6.28, 1 + R() * 1.3));
      }
      // rocks on the shore and boulders on the high ground
      for (let k = 0; k < Math.round(sh.R / 5); k++) {
        const t = R() * Math.PI * 2;
        const p = coastPoint(sh, t, 0.97 + R() * 0.12);
        rocks.push(m4(p.x, -0.4 + R() * 0.3, p.z, R() * 6.28, 1 + R() * 2.2, 0.8 + R() * 1.6, 1 + R() * 2));
      }
      for (let k = 0; k < Math.round(sh.R / 12); k++) {
        const p = coastPoint(sh, R() * Math.PI * 2, R() * 0.4);
        const h = isleHeight(sh, p.x, p.z);
        pick(boulders).push(m4(p.x, h - 0.6, p.z, R() * 6.28, 2 + R() * 3, 1.5 + R() * 2.5, 2 + R() * 3));
      }
      // a town (houses round a quay), a navy fort or a lighthouse, on the side facing open water
      if (isle.port) {
        const face = R() * Math.PI * 2;
        if (isle.port === "lighthouse") {
          const p = coastPoint(sh, face, 0.85);
          towers.push(m4(p.x, isleHeight(sh, p.x, p.z), p.z, 0, 1));
        }
        const site = siteOfIsle(idx);
        const gr = (x: number, z: number) => isleHeight(sh, x, z);
        if (site) {
          // a town round its quay, or a fort's garrison town beside it (the fort itself is drawn as fought: see fortViews)
          const at = site.garrison ?? { sx: site.sx, sz: site.sz };
          harbourTown(town, at.sx, at.sz, site.ox, site.oz, gr, R, site.cols, site.rows);
        } else if (isle.port === "lighthouse") {
          // a hamlet with a quay by the lighthouse
          const c0 = coastPoint(sh, face, 0.92);
          const c1 = coastPoint(sh, face, 0.7);
          const c2 = coastPoint(sh, face, 1.2);
          const ol = Math.hypot(c2.x - c1.x, c2.z - c1.z) || 1;
          harbourTown(town, c0.x, c0.z, (c2.x - c1.x) / ol, (c2.z - c1.z) / ol, gr, R, 3, 1);
        }
      }

      {
        const site = siteOfIsle(idx);
        if (site) clearFort(town, site);
      }
      clearTown(town, [...palms, ...trees, ...bushList, ...boulders]);
      palmGeos.forEach((g, i) => inst(g, foliageMat, palms[i]!));
      treeGeos.forEach((g, i) => inst(g, foliageMat, trees[i]!));
      bushGeos.forEach((g, i) => inst(g, foliageMat, bushList[i]!));
      boulderGeos.forEach((g, i) => inst(g, boulderMat, boulders[i]!));
      inst(rockGeo, rockMat, rocks);
      for (const [key, list] of houses) inst(key[0] === "w" ? wallGeo : roofGeo, colourMat(key.slice(1)), list);
      addTown(town, inst);
      inst(towerGeo, towerMat, towers);
      inst(lampGeo, lampMat, towers);
    });
    // ---- the great lands ---------------
    // In tiles 640 m square. Every tile with land or shelf on it gets a coarse ground (40 m cells), built a few a frame
    // and merged into chunks of 4 × 4 tiles; the tiles round the captain are built fine (8 m cells) with their palms,
    // forest and towns, and take their coarse ground's place. One fine tile is built a frame at most.
    {
      const TILE = 640;
      const FAR = 16;
      const NEAR = 80;
      const NEAR_IN = 1450;
      const NEAR_OUT = 2300;
      const CH = 4;
      const PEAK = 520;
      const wa = toWorld(-40, -40);
      const wb = toWorld(CHART_W + 40, CHART_H + 40);
      const i0 = Math.floor(wa.x / TILE);
      const i1 = Math.floor(wb.x / TILE);
      const j0 = Math.floor(wa.z / TILE);
      const j1 = Math.floor(wb.z / TILE);
      type Grid = { pos: Float32Array; nrm: Float32Array; col: Float32Array; idx: number[]; spos: Float32Array; scol: Float32Array; sidx: number[] };
      interface Chunk {
        tiles: Tile[];
        land: THREE.Mesh | null;
        shoal: THREE.Mesh | null;
        dirty: boolean;
      }
      interface Tile {
        x0: number;
        z0: number;
        cx: number;
        cz: number;
        far: Grid | null;
        near: THREE.Group | null;
        dropNear: (() => void) | null;
        chunk: Chunk;
      }
      const chunks = new Map<string, Chunk>();
      const tiles: Tile[] = [];
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const x0 = i * TILE;
          const z0 = j * TILE;
          let some = false;
          for (let b = 0; b <= 4 && !some; b++) for (let a = 0; a <= 4 && !some; a++) if (greatLandHeight(x0 + (a * TILE) / 4, z0 + (b * TILE) / 4) > -9.5) some = true;
          if (!some) continue;
          const key = `${Math.floor(i / CH)},${Math.floor(j / CH)}`;
          let chunk = chunks.get(key);
          if (!chunk) chunks.set(key, (chunk = { tiles: [], land: null, shoal: null, dirty: false }));
          const t: Tile = { x0, z0, cx: x0 + TILE / 2, cz: z0 + TILE / 2, far: null, near: null, dropNear: null, chunk };
          chunk.tiles.push(t);
          tiles.push(t);
        }
      /** The ground's colour, as on the islands: sand, grass going to forest, mossy rock on the steep and the high. */
      const tint = (h: number, slope: number, R: () => number, c: THREE.Color) => {
        const up = (h - 0.9) / PEAK;
        if (h < 0.2) c.copy(SEABED).lerp(WET, Math.max(0, (h + 2) / 2.2));
        else if (h < 1.3) c.copy(SAND);
        else {
          c.copy(GRASS).lerp(FOREST, Math.min(1, 0.35 + up * 3) * 0.9);
          const rocky = Math.min(1, Math.max(0, (slope - 0.5) / 0.5) + Math.max(0, (up - 0.5) / 0.35));
          if (rocky > 0) c.lerp(MOSS_ROCK, rocky);
          if (slope > 1.1) c.lerp(CRAG, Math.min(1, (slope - 1.1) / 0.8));
        }
        c.offsetHSL(0, 0, (R() - 0.5) * 0.05);
      };
      /** The pale shallows over the shelf, as round the islands: surf on the shore, turquoise fading out to the deep. */
      const SHOAL: [number, string, number][] = [
        [0.5, "#ffffff", 0],
        [0.05, "#f4fffb", 0.65],
        [-1.2, "#bff3ea", 0.5],
        [-3.5, "#7fe0d0", 0.48],
        [-7, "#4cc3c9", 0.3],
        [-9.6, "#3aa7c4", 0],
      ];
      const SHOAL_C = SHOAL.map(([, c]) => new THREE.Color(c));
      const shoalAt = (h: number, out: Float32Array, k: number) => {
        let r = 0;
        while (r < SHOAL.length - 2 && h < SHOAL[r + 1]![0]) r++;
        const [ha, , aa] = SHOAL[r]!;
        const [hb, , ab] = SHOAL[r + 1]!;
        const t = Math.max(0, Math.min(1, (ha - h) / (ha - hb)));
        const c = SHOAL_C[r]!.clone().lerp(SHOAL_C[r + 1]!, t);
        out[k] = c.r;
        out[k + 1] = c.g;
        out[k + 2] = c.b;
        out[k + 3] = h > 0.5 || h < -9.6 ? 0 : aa + (ab - aa) * t;
      };
      /** A tile's ground at n × n cells: heights, normals and colours, the triangles above the deep, and its shallows. */
      const gridOf = (t: Tile, n: number): Grid => {
        const step = TILE / n;
        const m = n + 3;
        const H = new Float32Array(m * m);
        for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) H[j * m + i] = greatLandHeight(t.x0 + (i - 1) * step, t.z0 + (j - 1) * step);
        const v = (n + 1) * (n + 1);
        const pos = new Float32Array(v * 3);
        const nrm = new Float32Array(v * 3);
        const col = new Float32Array(v * 3);
        const spos = new Float32Array(v * 3);
        const scol = new Float32Array(v * 4);
        const R = rngFor(t.x0 * 7 + t.z0 * 13);
        const c = new THREE.Color();
        const nv = new THREE.Vector3();
        for (let j = 0; j <= n; j++)
          for (let i = 0; i <= n; i++) {
            const k = j * (n + 1) + i;
            const h = H[(j + 1) * m + i + 1]!;
            const hy = Math.max(-3, h);
            const dx = (Math.max(-3, H[(j + 1) * m + i + 2]!) - Math.max(-3, H[(j + 1) * m + i]!)) / (2 * step);
            const dz = (Math.max(-3, H[(j + 2) * m + i + 1]!) - Math.max(-3, H[j * m + i + 1]!)) / (2 * step);
            const x = t.x0 + i * step;
            const z = t.z0 + j * step;
            pos.set([x, hy, z], k * 3);
            nv.set(-dx, 1, -dz).normalize();
            nrm.set([nv.x, nv.y, nv.z], k * 3);
            tint(h, Math.hypot(dx, dz), R, c);
            col.set([c.r, c.g, c.b], k * 3);
            spos.set([x, 0.05, z], k * 3);
            shoalAt(h, scol, k * 4);
          }
        const idx: number[] = [];
        const sidx: number[] = [];
        for (let j = 0; j < n; j++)
          for (let i = 0; i < n; i++) {
            const a = j * (n + 1) + i;
            const b = a + 1;
            const d = a + n + 1;
            const e = d + 1;
            const hs = [H[(j + 1) * m + i + 1]!, H[(j + 1) * m + i + 2]!, H[(j + 2) * m + i + 1]!, H[(j + 2) * m + i + 2]!];
            const hi = Math.max(...hs);
            const lo = Math.min(...hs);
            if (hi > -2.6) idx.push(a, d, b, b, d, e);
            if (lo < 0.5 && hi > -9.6) sidx.push(a, d, b, b, d, e);
          }
        return { pos, nrm, col, idx, spos, scol, sidx };
      };
      const meshOf = (g: { pos: Float32Array; nrm?: Float32Array; col: Float32Array; idx: number[] }, colItem: number, mat: THREE.Material) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(g.pos, 3));
        if (g.nrm) geo.setAttribute("normal", new THREE.BufferAttribute(g.nrm, 3));
        geo.setAttribute("color", new THREE.BufferAttribute(g.col, colItem));
        geo.setIndex(g.idx);
        geo.computeBoundingSphere();
        return new THREE.Mesh(geo, mat);
      };
      /** A chunk's coarse ground: its tiles that have no fine ground up, merged. */
      const rebuild = (ch: Chunk) => {
        ch.dirty = false;
        for (const m of [ch.land, ch.shoal]) if (m) {
          root.remove(m);
          m.geometry.dispose();
        }
        ch.land = null;
        ch.shoal = null;
        const parts = ch.tiles.filter((t) => t.far && !t.near).map((t) => t.far!);
        if (!parts.length) return;
        const merge = (pick: (g: Grid) => [Float32Array, Float32Array | null, Float32Array, number[]], ci: number) => {
          let nV = 0;
          let nI = 0;
          for (const g of parts) {
            const [p, , , ix] = pick(g);
            nV += p.length / 3;
            nI += ix.length;
          }
          const pos = new Float32Array(nV * 3);
          const nrm = new Float32Array(nV * 3);
          const col = new Float32Array(nV * ci);
          const idx: number[] = new Array(nI);
          let ov = 0;
          let oi = 0;
          for (const g of parts) {
            const [p, n, c, ix] = pick(g);
            pos.set(p, ov * 3);
            if (n) nrm.set(n, ov * 3);
            col.set(c, ov * ci);
            for (let q = 0; q < ix.length; q++) idx[oi + q] = ix[q]! + ov;
            ov += p.length / 3;
            oi += ix.length;
          }
          return { pos, nrm, col, idx };
        };
        const L = merge((g) => [g.pos, g.nrm, g.col, g.idx], 3);
        if (L.idx.length) {
          ch.land = meshOf(L, 3, landMat);
          ch.land.receiveShadow = true;
          root.add(ch.land);
        }
        const S = merge((g) => [g.spos, null, g.scol, g.sidx], 4);
        if (S.idx.length) {
          ch.shoal = meshOf({ pos: S.pos, col: S.col, idx: S.idx }, 4, shoalMat);
          ch.shoal.renderOrder = 2;
          root.add(ch.shoal);
        }
      };
      // the towns of the great lands: where each stands (a little inland of its coast point)
      const towns = LAND_FIELDS.flatMap((f) =>
        f.land.towns.map((tw) => {
          const w = toWorld(tw.x, tw.y);
          return { ...tw, wx: w.x, wz: w.z };
        }),
      );
      /** A tile built fine: its ground and shallows, palms by the shore, forest up the slopes, and any town on it. */
      const buildNear = (t: Tile) => {
        const g = new THREE.Group();
        const grid = gridOf(t, NEAR);
        const made: THREE.BufferGeometry[] = [];
        if (grid.idx.length) {
          const land = meshOf(grid, 3, landMat);
          land.receiveShadow = true;
          g.add(land);
          made.push(land.geometry);
        }
        if (grid.sidx.length) {
          const sh = meshOf({ pos: grid.spos, col: grid.scol, idx: grid.sidx }, 4, shoalMat);
          sh.renderOrder = 2;
          g.add(sh);
          made.push(sh.geometry);
        }
        const R = rngFor(t.x0 * 3 + t.z0 * 11 + 5);
        const hAt = (x: number, z: number) => greatLandHeight(x, z);
        const slopeAt = (x: number, z: number) => Math.hypot(hAt(x + 3, z) - hAt(x - 3, z), hAt(x, z + 3) - hAt(x, z - 3)) / 6;
        const palms: THREE.Matrix4[][] = [[], []];
        const trees: THREE.Matrix4[][] = [[], [], []];
        const bushes: THREE.Matrix4[] = [];
        const near = towns.filter((tw) => Math.abs(tw.wx - t.cx) < TILE && Math.abs(tw.wz - t.cz) < TILE);
        const clear = (x: number, z: number) => near.every((tw) => Math.hypot(x - tw.wx, z - tw.wz) > 360);
        for (let k = 0; k < 1700; k++) {
          const x = t.x0 + R() * TILE;
          const z = t.z0 + R() * TILE;
          const h = hAt(x, z);
          if (h < 1.2 || !clear(x, z)) continue;
          const sl = slopeAt(x, z);
          if (h < 8 && sl < 0.4) {
            if (palms[0]!.length + palms[1]!.length < 160 && R() < 0.55) palms[k % 2]!.push(m4(x, h - 0.15, z, R() * 6.28, 1.1 + R() * 0.7));
          } else if (h < 300 && sl < 0.75 && R() < 0.75 - h / 600) {
            if (trees[0]!.length + trees[1]!.length + trees[2]!.length < 420) {
              const sc = 1.6 + R() * 1.4;
              trees[k % 3]!.push(m4(x, h - 0.4, z, R() * 6.28, sc, sc * (0.9 + R() * 0.3), sc));
            }
          }
          if (h > 1.4 && sl < 0.6 && bushes.length < 140 && R() < 0.12) bushes.push(m4(x + (R() - 0.5) * 6, hAt(x, z) - 0.15, z + (R() - 0.5) * 6, R() * 6.28, 1 + R() * 1.2));
        }
        // the towns: houses round the market (a fort's grey blocks round its walls)
        const houses = new Map<string, THREE.Matrix4[]>();
        const townG = newTown();
        for (const tw of near) {
          const Rt = rngFor(Math.round(tw.wx * 3 + tw.wz));
          const fort = tw.kind === "fort";
          void fort;
          const site = siteOfTown(tw.name);
          if (site) {
            const inTile = (px: number, pz: number) => px >= t.x0 && pz >= t.z0 && px < t.x0 + TILE && pz < t.z0 + TILE;
            const at = site.garrison ?? { sx: site.sx, sz: site.sz };
            harbourTown(townG, at.sx, at.sz, site.ox, site.oz, hAt, Rt, site.cols, site.rows, inTile);
          }
        }
        const ims: THREE.InstancedMesh[] = [];
        const put = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
          if (!list.length) return;
          const im = new THREE.InstancedMesh(geo, mat, list.length);
          list.forEach((mm, q) => im.setMatrixAt(q, mm));
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          g.add(im);
          ims.push(im);
        };
        for (const tw of near) {
          const site = siteOfTown(tw.name);
          if (site) clearFort(townG, site);
        }
        clearTown(townG, [...palms, ...trees, bushes]);
        palms.forEach((l, q) => put(palmGeos[q]!, foliageMat, l));
        trees.forEach((l, q) => put(treeGeos[q]!, foliageMat, l));
        put(bushGeos[0]!, foliageMat, bushes);
        for (const [key, list] of houses) put(key[0] === "w" ? wallGeo : roofGeo, colourMat(key.slice(1)), list);
        addTown(townG, put);
        root.add(g);
        t.near = g;
        t.dropNear = () => {
          root.remove(g);
          for (const geo of made) geo.dispose();
          for (const im of ims) im.dispose();
        };
        t.chunk.dirty = true;
      };
      // build the coarse ground nearest the captain first
      let farQueue: Tile[] = [];
      let farSorted = false;
      tendLands = (px: number, pz: number) => {
        if (!farSorted) {
          farQueue = [...tiles].sort((a, b) => Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
          farSorted = true;
        }
        for (let q = 0; q < 14 && farQueue.length; q++) {
          const t = farQueue.shift()!;
          t.far = gridOf(t, FAR);
          t.chunk.dirty = true;
        }
        // the fine tiles: drop the far ones, build the nearest wanted
        let want: Tile | null = null;
        let wd = Infinity;
        for (const t of tiles) {
          const d = Math.hypot(t.cx - px, t.cz - pz);
          if (t.near && d > NEAR_OUT) {
            t.dropNear!();
            t.near = null;
            t.dropNear = null;
            t.chunk.dirty = true;
          } else if (!t.near && d < NEAR_IN && d < wd) {
            wd = d;
            want = t;
          }
        }
        if (want) buildNear(want);
        let rebuilt = 0;
        for (const ch of chunks.values()) if (ch.dirty && rebuilt < 3) {
          rebuild(ch);
          rebuilt++;
        }
      };
      // after a jump the order of the coarse queue is stale: sort it again from where he is
      resortLands = () => {
        farSorted = false;
      };
    }
  }

  // ---- the ships of the sea ---------------------------------------------------------------------------------------------
  /** She has seen the captain (or he fired on her): she comes for him, or runs; so does her company. */
  const engage = (n: Npc) => {
    if (n.struck || n.state.sinking !== null) return;
    n.engaged = true;
    const run = n.mission;
    if (run) for (const m of [run.target, ...run.escorts]) if (!m.struck && m.state.sinking === null) m.engaged = true;
    if (n.lord && lordOut) for (const m of lordOut.ships) if (m.state.sinking === null) m.engaged = true;
    if (n.guard) alertSite(n.guard);
  };

  /** What one ship of the sea does this step: patrol, keep company, sail for port, come for the captain or run. */
  const thinkNpc = (n: Npc, dt: number) => {
    const s = n.state;
    const half = halfOf(n);
    if (s.sinking !== null) {
      stepShip(s, n.stats, { wheel: 0, sail: 0 }, world, dt, half);
      return;
    }
    const p = player!;
    const alive = phase === "fight" && p.state.sinking === null;
    const d = Math.hypot(p.state.x - s.x, p.state.z - s.z);
    const sight = sightRange(n.stats);
    // (a harbour's guards keep their station until someone attacks it)
    if (alive && !n.struck && d < sight && !(n.guard && n.guard.state !== "alert")) engage(n);
    if (n.engaged && (!alive || (d > sight * 2.4 && !n.lord))) n.engaged = false;
    let dec: ReturnType<typeof steerFor>;
    if (n.struck && !n.boarded) dec = { wheel: 0, sail: 0, fire: null, ammo: s.ammo, drop: null };
    else if (n.boarded) {
      // boarded and plundered, she makes for the nearest port and is gone over the horizon
      dec = steerFor(s, bearing(p.state.x, p.state.z, s.x, s.z), world, half, 3);
      if (d > DRAW_RANGE * 0.9) removeNpc(n);
    } else if (n.engaged && alive && n.lord) {
      dec = n.lord.role === "lord" ? lordDecide(lordById(n.lord.id), s, n.stats, p.state, world, half) : companyDecide(s, n.stats, p.state, world, half);
    } else if (n.raid && n.engaged && alive) {
      dec = companyDecide(s, n.stats, p.state, world, half);
    } else if (n.raid) {
      // the crown's squadron lies off the port it has come to take back
      const c = stationOf(n.raid.site, n.station ?? 0, RAID_SHIPS[n.raid.site.kind]);
      const u = (clock * 3) / 30 + n.id;
      const tx = c.x + Math.cos(u) * 18;
      const tz = c.z + Math.sin(u) * 18;
      dec = steerFor(s, bearing(s.x, s.z, tx, tz), world, Math.max(half, AUTOPILOT_LOOK), Math.hypot(tx - s.x, tz - s.z) > 60 ? 2 : 1);
    } else if (n.guard && n.engaged && alive) {
      dec = companyDecide(s, n.stats, p.state, world, half);
    } else if (n.guard) {
      // a harbour's guard keeps station off the fort, sailing a small slow loop round it
      const c = stationOf(n.guard.site, n.station ?? 0, n.guard.site.guards);
      const u = (clock * 3) / 30 + n.id;
      const tx = c.x + Math.cos(u) * 18;
      const tz = c.z + Math.sin(u) * 18;
      dec = steerFor(s, bearing(s.x, s.z, tx, tz), world, Math.max(half, AUTOPILOT_LOOK), Math.hypot(tx - s.x, tz - s.z) > 60 ? 2 : 1);
    } else if (n.lord && n.lord.role !== "escort") {
      // she cruises round her lair, waiting (the twin a little behind her on the same loop)
      const c = lairOf(lordById(n.lord.id));
      const u = (clock * 4) / LAIR_LOOP + (n.lord.role === "twin" ? -0.35 : 0);
      dec = steerFor(s, bearing(s.x, s.z, c.x + Math.cos(u) * LAIR_LOOP, c.z + Math.sin(u) * LAIR_LOOP), world, Math.max(half, AUTOPILOT_LOOK), 2);
    } else if (n.engaged && alive) {
      dec = n.type === "treasure" || n.type === "packet" ? fleeDecide(s, n.stats, p.state, world, half, n.type === "treasure" ? n.mission!.plan.to : null) : fightDecide(s, n.stats, p.state, world, half);
    } else if (n.region) {
      const q = patrolPoint(n.region, clock + 30);
      dec = steerFor(s, bearing(s.x, s.z, q.x, q.z), world, half, 2);
    } else if (n.charge && !n.charge.gone) {
      // an escort keeps station on her charge's quarter
      const c = n.charge.state;
      const f = forward(c.heading);
      const side = n.id % 2 ? 1 : -1;
      const tx = c.x - f.x * 34 - f.z * side * 28;
      const tz = c.z - f.z * 34 + f.x * side * 28;
      dec = steerFor(s, bearing(s.x, s.z, tx, tz), world, half, Math.hypot(tx - s.x, tz - s.z) > 40 ? 3 : 2);
    } else if (n.mission) {
      const to = n.mission.plan.to;
      if (n.type === "royal") {
        // the king's ship cruises off the fort
        const u = (clock * 4) / (to.reach + 250) + n.id;
        dec = steerFor(s, bearing(s.x, s.z, to.x + Math.cos(u) * (to.reach + 250), to.z + Math.sin(u) * (to.reach + 250)), world, Math.max(half, AUTOPILOT_LOOK), 2);
      } else dec = steerFor(s, bearing(s.x, s.z, to.x, to.z), world, Math.max(half, AUTOPILOT_LOOK), n.type === "packet" ? 3 : 2);
    } else {
      n.region = regionAt(s.x, s.z);
      dec = steerFor(s, s.heading, world, half, 2);
    }
    selectAmmo(s, n.stats, dec.ammo);
    stepShip(s, n.stats, dec, world, dt, half);
    if (n.vessel && alive) {
      if (dec.fire !== null) broadside(n.vessel, dec.fire);
      if (dec.drop) dropStore(n.vessel, dec.drop);
    }
    // beaten, a merchantman strikes her colours and lies to
    if (!n.struck && !n.boarded && strikesNow(n.type, s, n.stats)) {
      n.struck = true;
      n.engaged = false;
      if (n.mission && n.mission.target === n && n.mission.status === "open") n.mission.status = "struck";
      o.onEvent({ kind: "struck", mission: n.mission?.target === n ? n.mission.kind : null, name: n.stats.name });
    }
    // a merchantman that makes port: the treasure galleon is safe (the mission fails); the packet sails on to another
    if (n.mission?.target === n && !n.struck && !n.boarded) {
      const to = n.mission.plan.to;
      const port = Math.hypot(to.x - s.x, to.z - s.z);
      if (n.type === "treasure" && port < to.reach + 60) {
        endMission(n.mission, "failed", `The treasure galleon made port at ${to.name}.`);
        removeNpc(n);
      } else if (n.type === "packet" && port < to.reach + 80) {
        const plan = planMission("packet", { x: s.x, z: s.z }, aground, rnd);
        n.mission.plan = { ...n.mission.plan, to: plan.to };
      }
    }
  };

  /** A ship of the sea just began to sink: who gets what (XP, a chest), and what follows (a mission's end, a new patrol). */
  const onSinking = (n: Npc) => {
    const s = n.state;
    const p = player!;
    const toward = bearing(s.x, s.z, p.state.x, p.state.z);
    const f = forward(toward);
    const beam = n.vessel?.beam ?? 3;
    const cx = s.x + f.x * beam * 1.4;
    const cz = s.z + f.z * beam * 1.4;
    tally.sunk++;
    if (n.lord) {
      const lo = lordOut;
      if (lo && lo.def.id === n.lord.id && !lo.done) {
        const main = lo.ships.filter((m) => m.lord?.role !== "escort");
        if (main.every((m) => m.state.sinking !== null)) {
          lo.done = true;
          sealsThisVoyage.push(lo.def.id);
          offerChest(lo.def.chestOdds, cx, cz, CHEST.risesAfter);
          tally.missions++;
          o.onEvent({ kind: "lord", lord: lo.def.id, xp: lo.def.xp });
          // the next lord comes out in her own waters a little later
          later(25, () => phase === "fight" && postLord());
        }
      }
      return;
    }
    const run = n.mission;
    if (run && run.target === n) {
      const def = MISSIONS[run.kind];
      if (def.win === "board") endMission(run, "failed", "She went down with the purses aboard.");
      else {
        offerChest(def.chestOdds, cx, cz, CHEST.risesAfter);
        endMission(run, "done", `${n.stats.name} sunk.`);
      }
    } else if (n.region) {
      const e = ENCOUNTERS[n.region];
      offerChest(e.chestOdds, cx, cz, CHEST.risesAfter);
      o.onEvent({ kind: "navy-sunk", region: n.region, xp: Math.round(100 * e.xp) });
      const region = n.region;
      later(PATROL_RESPAWN, () => phase === "fight" && spawnPatrol(region));
    } else o.onEvent({ kind: "navy-sunk", region: regionAt(s.x, s.z), xp: 60 });
  };

  /** Lying alongside a struck ship, slowly enough, boards her: her purses (the chest) come aboard. */
  const tendBoarding = (n: Npc, dt: number) => {
    if (!n.struck || n.boarded || n.state.sinking !== null || !player) return;
    const p = player.state;
    const d = Math.hypot(p.x - n.state.x, p.z - n.state.z);
    const near = d < player.half + halfOf(n) * 0.6 + BOARD_REACH && p.speed < BOARD_SPEED && p.sinking === null;
    n.boarding = near ? n.boarding + dt * (player.stats.board ?? 1) : Math.max(0, n.boarding - dt * 0.5);
    if (n.boarding < BOARD_SECONDS) return;
    n.boarded = true;
    n.struck = false;
    const run = n.mission;
    const side = sideToward(p, n.state.x, n.state.z).side;
    const sn = sideNormal(p.heading, side);
    const cx = p.x + sn.x * (player.beam + 2);
    const cz = p.z + sn.z * (player.beam + 2);
    if (run && run.target === n) {
      offerChest(MISSIONS[run.kind].chestOdds, cx, cz, 0.6);
      endMission(run, "done", `${n.stats.name} boarded and plundered.`);
    }
    sfx.coins(0.6);
  };

  /** Ships near the captain get a model (built once per look, reused); ships far off sail on unseen. */
  const tendModels = () => {
    if (!player) return;
    for (const n of npcs) {
      const d = Math.hypot(n.state.x - player.state.x, n.state.z - player.state.z);
      const range = spy.on ? SPY.drawRange : DRAW_RANGE;
      const want = d < range && !(n.state.sinking !== null && n.state.sinking > GONE_AFTER);
      if (want && !n.vessel) {
        const v = takeOut(playerCls, n.type, n.lord?.id);
        v.npc = n;
        v.stats = n.stats;
        v.state = n.state;
        n.vessel = v;
        // a ship already badly hurt shows it at once
        if (n.state.hull < n.stats.hull * 0.55) light(v, 0);
      } else if (!want && n.vessel && d > range + 60) putAway(n.vessel);
    }
  };

  /** The ship the captain's guns lay for: the nearest within reach, a ship still afloat and fighting before a wreck. */
  const pickTarget = () => {
    if (!player) return null;
    const reach = Math.max(player.stats.range * 2.6, 170);
    let best: Vessel | null = null;
    let bd = Infinity;
    for (const n of npcs) {
      if (!n.vessel || n.gone) continue;
      const sinking = n.state.sinking !== null;
      if (sinking && n.state.sinking! > WATCH_SINKING) continue;
      const d = Math.hypot(n.state.x - player.state.x, n.state.z - player.state.z) + (sinking || n.boarded ? reach : 0);
      if (d < reach * 2 && d < bd) {
        bd = d;
        best = n.vessel;
      }
    }
    return best;
  };

  /**
   * Hulls that touch push apart: each ship is the rectangle of her
   * hull turned with her heading, and two that overlap are pushed apart along the shallowest way out, losing way; a
   * hard ram costs both a little hull. The island's own boats (moored, on the lanes, fishing) don't give way: a ship
   * that runs into one is pushed off it.
   */
  const hullOf = (v: Vessel) => ({ x: v.state.x, z: v.state.z, heading: v.state.heading, half: v.half * 0.92, beam: v.beam * 0.85 });
  const collide = (a: Vessel, b: Vessel, dt: number) => {
    if (a.state.sinking !== null || b.state.sinking !== null) return;
    const o = hullOverlap(hullOf(a), hullOf(b));
    if (!o) return;
    const push = o.depth / 2 + 0.02;
    a.state.x -= o.nx * push;
    a.state.z -= o.nz * push;
    b.state.x += o.nx * push;
    b.state.z += o.nz * push;
    a.state.speed *= Math.max(0, 1 - dt * 3);
    b.state.speed *= Math.max(0, 1 - dt * 3);
    a.state.hull = Math.max(1, a.state.hull - dt * 3);
    b.state.hull = Math.max(1, b.state.hull - dt * 3);
  };
  let traffic: ReturnType<typeof stage.traffic> = [];
  const keepClearOfTraffic = (v: Vessel, dt: number) => {
    if (v.state.sinking !== null) return;
    for (const t of traffic) {
      if (Math.abs(t.x - v.state.x) > 40 || Math.abs(t.z - v.state.z) > 40) continue;
      const o = hullOverlap(hullOf(v), t);
      if (!o) continue;
      v.state.x -= o.nx * (o.depth + 0.02);
      v.state.z -= o.nz * (o.depth + 0.02);
      v.state.speed *= Math.max(0, 1 - dt * 4);
    }
  };

  // ---- the frame -----------------------------------------------------------------------------------------------------
  const tmpF = new THREE.Vector3();
  /** Dev only: `?closeup` brings the start screen's camera close to the ship (art checks of the crew). */
  const closeup = process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("closeup") ? 0.32 : 1;
  /** Dev only (art checks): the start camera held at an angle and distance (debugCam). */
  const camHold: { angle: number | null; zoom: number; aimY: number | null } = { angle: null, zoom: 1, aimY: null };
  /** Dev only: `?battlespeed=4` runs the battle faster (tests on a slow software GPU), `0.2` in slow motion (art checks). */
  const timeScale = process.env.NODE_ENV !== "production" ? Math.min(8, Math.max(0.1, Number(new URLSearchParams(window.location.search).get("battlespeed")) || 1)) : 1;
  /** Which ships of the sea were already sinking (so each sinking is counted once). */
  const sinkingSeen = new Set<Npc>();

  function frame(t: number, frameDt: number) {
    ambient = t;
    if (!player) return;
    // small steps, so a ball can't fly through a hull between two slow frames
    const total = Math.min(frameDt, 0.1) * timeScale;
    const steps = Math.max(1, Math.ceil(total / 0.025));
    // the island's own boats, only near home (the open sea has none)
    traffic = Math.hypot(player.state.x - HARBOUR_MOUTH.x, player.state.z - HARBOUR_MOUTH.z) < 900 ? stage.traffic() : [];
    for (let i = 0; i < steps; i++) step(total / steps);
    tendModels();
    enemy = pickTarget();
    for (const v of drawn()) pose(v, t, total);
    tendLands(player.state.x, player.state.z);
    wakes.tick(t);
    for (const v of drawn()) {
      if (!v.built.group.visible && v !== player) {
        wakes.reset(v.wake);
        continue;
      }
      const s = v.state;
      wakes.update(v.wake, { x: s.x, z: s.z, heading: s.heading, speed: s.speed, maxSpeed: v.stats.maxSpeed, half: v.half, beam: v.beam, sinking: s.sinking !== null }, t);
    }
    tendWreckage(total);
    tendFlames(total);
    sfx.tendSea(player.state.speed / player.stats.maxSpeed);
    placeCamera(frameDt);
    // development aid: a camera held anywhere (for screenshots of the harbours)
    const dc = (globalThis as unknown as { __battleCam?: { position: [number, number, number]; target: [number, number, number]; fov?: number } }).__battleCam;
    if (process.env.NODE_ENV !== "production" && dc) api.setCamera({ position: dc.position, target: dc.target, fov: dc.fov ?? 40 });
  }

  function step(dt: number) {
    clock += dt;
    if (!player) return;
    if (phase === "fight" || phase === "over") {
      const fighting = phase === "fight";
      stepShip(player.state, player.stats, fighting ? input : { wheel: 0, sail: 0 }, world, dt, player.half);
      for (const n of [...npcs]) {
        if (n.gone) continue;
        thinkNpc(n, dt);
        if (n.state.sinking !== null && !sinkingSeen.has(n)) {
          sinkingSeen.add(n);
          onSinking(n);
        }
        tendBoarding(n, dt);
        // under and settled: gone from the sea
        if (n.state.sinking !== null && n.state.sinking > GONE_AFTER + 2) removeNpc(n);
      }
      // ships that touch (only those drawn are near enough), and the island's own boats near home
      const near = drawn();
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) collide(near[i]!, near[j]!, dt);
      for (const v of near) keepClearOfTraffic(v, dt);
      if (fighting && player.state.sinking === null) tally.seconds += dt;
      tendSites();
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i]!.at <= clock) {
          pending[i]!.run();
          pending.splice(i, 1);
        }
      }
      for (let i = timers.length - 1; i >= 0; i--) {
        if (timers[i]!.at <= clock) {
          const tm = timers[i]!;
          timers.splice(i, 1);
          tm.run();
        }
      }
      if (fighting && !endSent && player.state.sinking !== null && player.state.sinking > RESULT_AFTER) {
        endSent = true;
        phase = "over";
        o.onEnd({ ...tally });
      }
    }
    flyBalls(dt);
    tendStores(dt);
    tendChest(dt);
  }

  /** The spyglass: up or not, and its field of view (smaller = more power). */
  /** `pitch`: how far the glass looks up (+) or down (−) from level, radians. */
  const spy = { on: false, fov: SPY.fov as number, pitch: -0.01 };
  /** The eye at the masthead (the spyglass looks from here). */
  const spyEye = () => (player ? Math.max(6, player.tall * 0.7) : 6);
  const spyAt = new THREE.Vector3();
  /** The sun, 12° above the horizon towards the light (in view from the deck), kept at the same far distance round the camera. */
  const SUN_AT = new THREE.Vector3(-0.55, 0, -0.32).normalize().multiplyScalar(Math.cos(0.21)).setY(Math.sin(0.21));
  function placeSun() {
    const sun = clouds.userData.sun as THREE.Sprite | undefined;
    sun?.position.copy(cam.pos).addScaledVector(SUN_AT, 900);
  }
  function placeCamera(dt: number) {
    if (!player) return;
    // through the glass the captain's own ship is out of the picture (her sails would fill it)
    player.built.group.visible = !(spy.on && phase === "fight" && player.state.sinking === null) && !(player.state.sinking !== null && player.state.sinking > GONE_AFTER);
    if (spy.on && phase === "fight" && player.state.sinking === null) {
      // from the masthead, looking where the glass is turned (the ship's heading plus the captain's turn), a little down
      // to the horizon; it sways with the ship
      const s = player.state;
      const h = s.heading + look.yaw;
      const f = forward(h);
      const eye = spyEye();
      spyAt.set(s.x + f.x * player.half * 0.3, eye + Math.sin(ambient * 1.1 + player.phase) * 0.08, s.z + f.z * player.half * 0.3);
      const sway = Math.sin(ambient * 0.8) * 0.004 + Math.sin(ambient * 1.9) * 0.002;
      const g = forward(h + sway);
      cam.pos.copy(spyAt);
      cam.target.set(spyAt.x + g.x * 600, spyAt.y + Math.tan(spy.pitch) * 600 + Math.sin(ambient * 0.6) * 0.6, spyAt.z + g.z * 600);
      cam.snap = true;
      api.setCamera({ position: [cam.pos.x, cam.pos.y, cam.pos.z], target: [cam.target.x, cam.target.y, cam.target.z], fov: spy.fov });
      clouds.position.set(cam.pos.x, -2, cam.pos.z);
      placeSun();
      return;
    }
    const s = player.state;
    const ship = new THREE.Vector3(s.x, 0, s.z);
    let pos: THREE.Vector3;
    let target: THREE.Vector3;
    // once a chest is up, the camera leaves the wreck and goes back behind the captain, to sail over and take it
    const chasing = loot.live && loot.age > 1.4 && phase === "fight";
    const e = enemy;
    // a ship the captain sank is watched going down for a few seconds, then the voyage goes on
    const sinker = s.sinking !== null ? player : e && e.state.sinking !== null && e.state.sinking < WATCH_SINKING && !chasing ? e : null;
    if (phase === "ready") {
      // the start screen: a slow turn round the captain's ship
      const a = camHold.angle ?? ambient * 0.12;
      // (far enough off that the whole ship, mastheads included, fits the view)
      const r = Math.max(player.half * 4.2 + 16, player.tall * 2.5) * CAMERA_FAR * closeup * camHold.zoom;
      pos = ship.clone().add(new THREE.Vector3(Math.cos(a) * r, Math.max(player.half * 1.3 + 7, player.tall * 0.55) * CAMERA_FAR * closeup * camHold.zoom, Math.sin(a) * r));
      target = ship.clone().setY(camHold.aimY ?? Math.max(2, player.tall * 0.3));
    } else if (sinker) {
      // the sinking is watched: the camera swings slowly round the ship going down
      const at = new THREE.Vector3(sinker.state.x, 0, sinker.state.z);
      if (look.orbit === 0) look.orbit = Math.atan2(cam.pos.z - at.z, cam.pos.x - at.x) || 0.001;
      look.orbit += dt * 0.12;
      const r = sinker.half * 3.4 + 22;
      pos = at.clone().add(new THREE.Vector3(Math.cos(look.orbit) * r, sinker.half * 0.7 + 8, Math.sin(look.orbit) * r));
      target = at.clone().setY(1.5);
    } else {
      look.orbit = 0;
      // the combat camera: as a ship comes within range it turns part of the way towards her and pulls back a little,
      // so both stay in view while the broadsides fly
      let near = 0;
      let rel = 0;
      if (e && e.state.sinking === null) {
        const d = Math.hypot(e.state.x - s.x, e.state.z - s.z);
        near = 1 - Math.min(1, Math.max(0, (d - player.stats.range) / (player.stats.range * 0.6)));
        rel = angleDiff(bearing(s.x, s.z, e.state.x, e.state.z), s.heading);
      }
      const autoGoal = Math.max(-1.1, Math.min(1.1, rel * 0.55)) * near;
      const pull = 1 + 0.3 * near;
      look.auto += (autoGoal - look.auto) * (1 - Math.exp(-dt * 1.5));
      // a phone held upright sees less to the sides: stand further back
      const aspect = (host.clientWidth || 1) / (host.clientHeight || 1);
      const upright = aspect < 1 ? Math.min(1.8, 1 / Math.sqrt(aspect)) : 1;
      const f = forward(s.heading + look.yaw + look.auto);
      // the chase camera stands far enough back and high enough that the whole ship, mastheads included, sits in the
      // lower part of the view with the sea ahead above it (the big ships began too close; the small
      // ones keep their view)
      // lowered (look.pitch), it comes down towards the water and looks out past the ship at the horizon, the sky filling
      // the top of the view
      const lo = look.pitch;
      const back = Math.max(player.half * 2.6 + 15, player.tall * 2.3) * CAMERA_FAR * look.zoom * pull * upright * (1 - 0.18 * lo);
      const up = Math.max(player.half * 1.05 + 6.5, player.tall * 0.62) * CAMERA_FAR * look.zoom * upright * (1 - 0.86 * lo) + 1.2 * lo;
      pos = ship.clone().add(tmpF.set(-f.x * back, up, -f.z * back));
      // the camera looks along its own line past the ship (the ship slid off the middle when the view
      // was turned), so the ship stays in the middle of the view from every side and height
      const reach = player.half * 0.8 + 14 * lo;
      target = ship.clone().add(new THREE.Vector3(f.x * reach, Math.max(2.6, player.tall * 0.22) * (1 - lo) + player.tall * 0.42 * lo, f.z * reach));
    }
    if (cam.snap) {
      cam.pos.copy(pos);
      cam.target.copy(target);
      cam.snap = false;
    } else {
      cam.pos.lerp(pos, 1 - Math.exp(-dt * (sinker ? 1.2 : 3.2)));
      if (shake > 0) {
        cam.pos.x += (Math.random() - 0.5) * shake * 0.9;
        cam.pos.y += (Math.random() - 0.5) * shake * 0.6;
        shake = Math.max(0, shake - dt * 2.5);
      }
      cam.target.lerp(target, 1 - Math.exp(-dt * (sinker ? 1.5 : 5)));
    }
    api.setCamera({ position: [cam.pos.x, cam.pos.y, cam.pos.z], target: [cam.target.x, cam.target.y, cam.target.z], fov: 42 });
    clouds.position.set(cam.pos.x, -2, cam.pos.z);
    clouds.rotation.y = ambient * 0.008;
    placeSun();
  }

  const view = (v: Vessel): ShipView => ({
    name: v.npc ? (v.npc.type === "navy" ? `Navy ${v.stats.name}` : v.stats.name) : v.stats.name,
    hurt: Math.round(v.hurt.amount),
    hurtAge: v.hurt.age,
    hull: v.state.hull / v.stats.hull,
    sails: v.state.sails / v.stats.sails,
    crew: Math.ceil(v.state.crew - 1e-6),
    crewMax: v.stats.crew,
    knots: v.state.speed * KNOTS,
    burning: v.state.burning > 0,
    type: v.npc ? v.npc.type : "player",
    struck: !!v.npc?.struck,
  });
  const NOBODY: ShipView = { name: "", hurt: 0, hurtAge: 99, hull: 1, sails: 1, crew: 0, crewMax: 0, knots: 0, burning: false, type: "player", struck: false };

  /** What is in the middle of the glass: the ship nearest its centre (within its field), or else the island it looks at. */
  const spyView = (p: Vessel): NonNullable<BattleSnapshot["spy"]> => {
    const lookAt = p.state.heading + look.yaw;
    const half = ((spy.fov / 2) * Math.PI) / 180;
    let ship: NonNullable<BattleSnapshot["spy"]>["ship"] = null;
    let best = Infinity;
    for (const n of npcs) {
      if (n.gone || !n.vessel || (n.state.sinking !== null && n.state.sinking > WATCH_SINKING)) continue;
      const d = Math.hypot(n.state.x - p.state.x, n.state.z - p.state.z);
      const off = Math.abs(angleDiff(bearing(p.state.x, p.state.z, n.state.x, n.state.z), lookAt));
      if (off > half * 0.8 || off >= best) continue;
      best = off;
      ship = { name: n.type === "navy" ? `Navy ${n.stats.name}` : n.stats.name, type: n.type, distance: d, engaged: n.engaged, struck: n.struck, hull: n.state.hull / n.stats.hull };
    }
    let isle: NonNullable<BattleSnapshot["spy"]>["isle"] = null;
    if (!ship) {
      // walk out along the line of sight (to the far edge of what the eye can see) until it meets an island
      const f = forward(lookAt);
      for (let d = 40; d < 1150; d += 15) {
        const x = p.state.x + f.x * d;
        const z = p.state.z + f.z * d;
        if (seaHeight(x, z) > 0) {
          const i = ISLE_SHAPES.reduce((b, sh, k) => (Math.hypot(sh.x - x, sh.z - z) < Math.hypot(ISLE_SHAPES[b]!.x - x, ISLE_SHAPES[b]!.z - z) ? k : b), 0);
          isle = { name: ALL_ISLES[i]!.name ?? "An unnamed island", distance: d };
          break;
        }
        if (height(x, z) > 0) {
          isle = { name: "Port Haven", distance: d };
          break;
        }
      }
    }
    return { power: Math.round((42 / spy.fov) * 10) / 10, look: lookAt, ship, isle };
  };

  const marker = new THREE.Vector3();
  /** A point's marker on screen (CSS px), or off screen the way to turn to it. */
  const markerFor = (x: number, y: number, z: number) => {
    const p = player!;
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    mirror.aspect = w / h;
    mirror.position.copy(cam.pos);
    mirror.lookAt(cam.target);
    mirror.updateProjectionMatrix();
    mirror.updateMatrixWorld(true);
    marker.set(x, y, z).project(mirror);
    const on = marker.z <= 1 && Math.abs(marker.x) < 0.92 && Math.abs(marker.y) < 0.86;
    if (on) return { x: ((marker.x + 1) / 2) * w, y: ((1 - marker.y) / 2) * h, on, angle: 0 };
    // off screen: an arrow on the edge, pointing the way to turn
    const rel = bearing(p.state.x, p.state.z, x, z) - (p.state.heading + look.yaw + look.auto);
    return { x: 0, y: 0, on: false, angle: -Math.atan2(Math.sin(rel), Math.cos(rel)) };
  };

  return {
    preview(cls) {
      phase = "ready";
      endSent = false;
      pending.length = 0;
      placeAtStart(cls);
    },
    start(cls, crew = 0, hull = 1) {
      crewQuality = crew;
      placeAtStart(cls);
      if (player) {
        player.state.hull = player.stats.hull * Math.max(0.01, Math.min(1, hull));
        if (hull < 0.55) light(player, 0);
        if (hull < 0.3) light(player, 1);
      }
      pending.length = 0;
      sinkingSeen.clear();
      Object.assign(tally, { shots: 0, hits: 0, seconds: 0, sunk: 0, missions: 0, diamonds: 0 });
      endSent = false;
      phase = "fight";
      // a navy ship in each of the five waters, and a mission of each kind on the board
      for (const id of Object.keys(ENCOUNTERS) as (keyof typeof ENCOUNTERS)[]) spawnPatrol(id);
      for (const kind of MISSION_KINDS) postMission(kind);
      postLord();
    },
    setWheel(v) {
      input.wheel = Math.max(-1, Math.min(1, v));
    },
    travelTo(x, z, label, heading) {
      // to a harbour ("I start right under the fort — put me a little further off, a little away from
      // the ships guarding it"): out in the roads, some 170 m beyond its guard's line, facing the fort
      const near = siteRuns.filter((r) => Math.hypot(r.site.fx - x, r.site.fz - z) < 700).sort((a, b) => Math.hypot(a.site.fx - x, a.site.fz - z) - Math.hypot(b.site.fx - x, b.site.fz - z))[0];
      const at = near ? harbourArrival(near.site) : null;
      if (at) return jump(at.x, at.z, at.h, label);
      // out to sea from where he lands, unless told otherwise
      const h = heading ?? bearing(x, z, x + (x - SEA.x), z + (z - SEA.z)) + Math.PI;
      return jump(x, z, h, label);
    },
    travelToHarbour(id) {
      const run = siteRuns.find((r) => r.site.id === id);
      const at = run ? harbourArrival(run.site) : null;
      return at && run ? jump(at.x, at.z, at.h, run.site.name) : false;
    },
    travelToLord() {
      const lo = lordOut;
      const t = lo && !lo.done ? lo.ships[0]!.state : null;
      if (!t || !player || !lo) return false;
      const off = Math.max(TRAVEL_OFF_MISSION, sightRange(lo.ships[0]!.stats) * 1.6);
      for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, Math.PI]) {
        const a = t.heading + Math.PI + 0.35 + turn;
        const f = forward(a);
        const x = t.x + f.x * off;
        const z = t.z + f.z * off;
        let clear = !aground(x, z);
        for (let k = 0; k < 6 && clear; k++) clear = !aground(x + Math.cos(k) * 30, z + Math.sin(k) * 30);
        if (clear) return jump(x, z, bearing(x, z, t.x, t.z), lo.def.name);
      }
      return false;
    },
    travelToMission(kind) {
      const run = runs.find((r) => r.kind === kind && (r.status === "open" || r.status === "struck"));
      if (!run || !player) return false;
      const t = run.target.state;
      // astern of her and a little to one side, out of her sight (a struck ship: close by, to board her)
      const off = run.target.struck ? 70 : Math.max(TRAVEL_OFF_MISSION, sightRange(run.target.stats) * 1.6);
      for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, Math.PI]) {
        const a = t.heading + Math.PI + 0.35 + turn;
        const f = forward(a);
        const x = t.x + f.x * off;
        const z = t.z + f.z * off;
        let clear = !aground(x, z);
        for (let k = 0; k < 6 && clear; k++) clear = !aground(x + Math.cos(k) * 30, z + Math.sin(k) * 30);
        if (clear) return jump(x, z, bearing(x, z, t.x, t.z), MISSIONS[kind].name);
      }
      return false;
    },
    setSail(level) {
      input.sail = level;
    },
    setAmmo(ammo) {
      if (phase === "fight" && player) selectAmmo(player.state, player.stats, ammo);
    },
    fire(side) {
      if (phase === "fight" && player) broadside(player, side);
    },
    drop(kind) {
      if (phase === "fight" && player) dropStore(player, kind);
    },
    boost() {
      if (phase === "fight" && player && startBoost(player.state)) o.onEvent({ kind: "travel", text: "Every hand to the sheets: full speed!", tone: "good" });
    },
    look(dYaw, zoom = 1, dPitch = 0) {
      if (spy.on) {
        // the glass turns slower the more it magnifies, and the wheel focuses it
        look.yaw += dYaw * (spy.fov / 42);
        // drag up looks up, down looks down (from the sea under the hull to well up the sky)
        spy.pitch = Math.min(0.5, Math.max(-0.35, spy.pitch + dPitch * 0.35 * (spy.fov / 42)));
        spy.fov = Math.min(SPY.fovMax, Math.max(SPY.fovMin, spy.fov * zoom));
        return;
      }
      look.yaw += dYaw;
      look.zoom = Math.min(2.2, Math.max(0.6, look.zoom * zoom));
      look.pitch = Math.min(1, Math.max(0, look.pitch + dPitch));
    },
    setChartOpen(open) {
      api.setDrawEvery(open ? 10 : 1);
    },
    setSeaStyle(style) {
      api.setSeaStyle(style);
    },
    setSpyglass(on) {
      spy.on = on && phase === "fight";
      // raised, the glass finds the nearest ship in sight and lies on her; with none about it looks
      // out level ahead
      if (spy.on && player) {
        const p = player.state;
        let best: Npc | null = null;
        let bd: number = SPY.drawRange;
        for (const n of npcs) {
          if (n.gone || (n.state.sinking !== null && n.state.sinking > WATCH_SINKING)) continue;
          const d = Math.hypot(n.state.x - p.x, n.state.z - p.z);
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
        if (best) {
          look.yaw = angleDiff(bearing(p.x, p.z, best.state.x, best.state.z), p.heading);
          const deck = best.vessel ? best.vessel.deck * 0.6 : 3;
          spy.pitch = Math.atan2(deck - spyEye(), bd);
        } else spy.pitch = -0.01;
      }
      // the glass is raised looking where the camera looked; lowered, the chase camera comes back behind the ship
      if (!spy.on) cam.snap = true;
    },
    resetLook() {
      look.yaw = 0;
      look.zoom = 1;
      look.pitch = 0.35;
    },
    setMuted(m) {
      sfx.muted = m;
    },
    unlockAudio() {
      sfx.unlock();
    },
    snapshot() {
      const p = player;
      const e = enemy;
      let bears: Side | null = null;
      let distance = 0;
      let enemyBearing = 0;
      const load = { 1: 1, [-1]: 1 } as { [K in Side]: number };
      let m = { x: 0, y: 0, on: false, angle: 0 };
      if (p) {
        const full = reloadSeconds(p.stats, p.state);
        for (const side of [1, -1] as const) load[side] = 1 - Math.min(1, p.state.reload[side] / full);
      }
      if (p && e) {
        distance = Math.hypot(e.state.x - p.state.x, e.state.z - p.state.z);
        enemyBearing = angleDiff(bearing(p.state.x, p.state.z, e.state.x, e.state.z), p.state.heading);
        const tw = sideToward(p.state, e.state.x, e.state.z);
        if (tw.off < FIRING_ARC && distance < ammoRange(p.stats, p.state.loaded[tw.side]) && e.state.sinking === null) bears = tw.side;
        m = markerFor(e.state.x, e.deck + 3, e.state.z);
      }
      // the chest: floating (with its marker) or just taken
      let chest: BattleSnapshot["chest"] = null;
      if (p && loot.roll && (loot.live || (loot.taken && loot.gone < 2.5))) {
        const cm = loot.live ? markerFor(loot.x, 3.2, loot.z) : { x: 0, y: 0, on: false, angle: 0 };
        chest = { diamonds: loot.roll.diamonds, tier: loot.roll.tier, left: Math.max(0, CHEST.floatSeconds - loot.age), taken: !loot.live, distance: Math.hypot(loot.x - p.state.x, loot.z - p.state.z), bearing: angleDiff(bearing(p.state.x, p.state.z, loot.x, loot.z), p.state.heading), marker: cm };
      }
      const px = p?.state.x ?? HARBOUR_MOUTH.x;
      const pz = p?.state.z ?? HARBOUR_MOUTH.z;
      const ships: SeaMark[] = npcs
        .filter((n) => !n.gone && !(n.state.sinking !== null && n.state.sinking > GONE_AFTER))
        .map((n) => ({ id: n.id, x: n.state.x, z: n.state.z, heading: n.state.heading, type: n.type, engaged: n.engaged, struck: n.struck, sinking: n.state.sinking !== null, mission: n.mission?.target === n ? n.mission.kind : null, lord: n.lord?.id }));
      const missions: MissionView[] = runs.map((r) => {
        const t = r.target;
        const open = r.status === "open" || r.status === "struck";
        return {
          id: r.id,
          kind: r.kind,
          x: open ? t.state.x : 0,
          z: open ? t.state.z : 0,
          distance: open ? Math.hypot(t.state.x - px, t.state.z - pz) : 0,
          bearing: open && p ? angleDiff(bearing(px, pz, t.state.x, t.state.z), p.state.heading) : 0,
          to: r.plan.to,
          status: r.status,
          next: open ? 0 : Math.max(0, MISSION_RESPAWN - (clock - r.ended)),
        };
      });
      // a struck ship near enough to board
      let boarding: BattleSnapshot["boarding"] = null;
      for (const n of npcs) {
        if (!n.struck || n.boarded || n.state.sinking !== null) continue;
        const d = Math.hypot(n.state.x - px, n.state.z - pz);
        if (d < 120) boarding = { progress: Math.min(1, n.boarding / BOARD_SECONDS), name: n.stats.name, near: n.boarding > 0 };
      }
      return {
        chest,
        phase,
        player: p ? view(p) : NOBODY,
        enemy: e ? view(e) : null,
        wind: world.wind,
        heading: p?.state.heading ?? 0,
        sail: input.sail,
        distance,
        outside: p ? Math.hypot(p.state.x - SEA.x, p.state.z - SEA.z) > SEA.r - 30 : false,
        aground: p?.state.aground ?? false,
        load,
        loaded: p ? { ...p.state.loaded } : { 1: "round", [-1]: "round" },
        ammo: p?.state.ammo ?? "round",
        bears,
        enemyBearing,
        mines: p?.state.mines ?? 0,
        barrels: p?.state.barrels ?? 0,
        minesMax: p?.stats.mines ?? 0,
        barrelsMax: p?.stats.barrels ?? 0,
        dropReady: p ? p.state.dropCooldown <= 0 && p.state.sinking === null : false,
        boost: p?.state.boost ?? 0,
        boostReady: p && p.state.sinking === null ? 1 - p.state.boostCooldown / BOOST.cooldown : 0,
        marker: m,
        at: { x: px, z: pz },
        region: regionAt(px, pz),
        ships,
        missions,
        lord: (() => {
          const lo = lordOut;
          const t = lo && !lo.done ? lo.ships[0]! : null;
          return t && lo ? { id: lo.def.id, x: t.state.x, z: t.state.z, engaged: t.engaged, hull: t.state.hull / t.stats.hull } : null;
        })(),
        boarding,
        seconds: tally.seconds,
        canTravel: travelOpen(),
        rudder: p?.state.rudder ?? 0,
        spy: spy.on && p ? spyView(p) : null,
      };
    },
    ...(process.env.NODE_ENV !== "production"
      ? {
          debugWound(role: "player" | "enemy", n: number, kind: "breach" | "burn" | "tear" = "breach", y?: number) {
            const v = role === "player" ? player : enemy;
            if (!v) return;
            if (kind === "tear") {
              v.state.sails = v.stats.sails * Math.max(0, 1 - n / 10);
              for (let i = 0; i < 12; i++) tearToDamage(v);
              return;
            }
            for (let i = 0; i < n; i++) {
              const side: 1 | -1 = i % 2 ? 1 : -1;
              const at = new THREE.Vector3((rnd() - 0.5) * 0.7 * v.built.length, y ?? 0.5 + rnd() * Math.max(0.4, v.top - 2.8), side * v.halfBeam);
              wound(v, 0, at, side, kind === "burn" ? 1.05 : i % 4 === 3 ? 0.32 : 0.9, kind === "burn");
            }
          },
          debugSink(role: "player" | "enemy") {
            const v = role === "player" ? player : enemy;
            if (!v || v.state.sinking !== null) return;
            v.state.hull = 0;
            v.state.sinking = 0;
          },
          debugCam(angle: number | null, zoom = 1, aimY?: number) {
            camHold.angle = angle;
            camHold.zoom = zoom;
            camHold.aimY = aimY ?? null;
          },
          debugHurt(share: number) {
            if (!enemy) return;
            enemy.state.hull = enemy.stats.hull * share;
            if (enemy.npc) engage(enemy.npc);
          },
          debugBatter(hits: number, share = 0.03, onSide?: 1 | -1, own = false) {
            const enemy = own ? player : pickTarget();
            if (!enemy) return;
            for (let i = 0; i < hits; i++) {
              // the side facing the captain unless told
              const toward: 1 | -1 = player && !own ? sideToward(enemy.state, player.state.x, player.state.z).side : 1;
              const side: 1 | -1 = onSide ?? (rnd() < 0.85 ? toward : (-toward as 1 | -1));
              const at = new THREE.Vector3((rnd() - 0.5) * enemy.built.length * 0.8, 0.6 + rnd() * (enemy.top - 1.6), side * enemy.halfBeam);
              const dmg = Math.min(enemy.state.hull - 1, enemy.stats.hull * share);
              enemy.state.hull -= dmg;
              wound(enemy, dmg, at, side, 1.4, rnd() < 0.15);
              const w = enemy.built.group.localToWorld(at.clone());
              const n = sideNormal(enemy.state.heading, side);
              hitWood(w, new THREE.Vector3(n.x, 0.2, n.z));
            }
          },
          debugFate(fate?: Fate) {
            if (!enemy) return;
            enemy.forceFate = fate ?? null;
            enemy.state.hull = 0;
            enemy.state.sinking = 0;
          },
          debugGoto(x: number | MissionKind, z?: number, heading?: number) {
            if (!player) return;
            if (typeof x === "string") {
              const run = runs.find((r) => r.kind === x);
              if (!run) return;
              const t = run.target.state;
              const f = forward(t.heading);
              player.state.x = t.x - f.x * 140;
              player.state.z = t.z - f.z * 140;
              player.state.heading = t.heading;
            } else {
              player.state.x = x;
              player.state.z = z ?? player.state.z;
              if (heading !== undefined) player.state.heading = heading;
            }
            cam.snap = true;
          },
        }
      : {}),
    dispose() {
      sfx.dispose();
      wakes.dispose();
      for (const d of disposables) d.dispose();
      api.dispose();
    },
  };
}

/** A small seeded random source (the islands' palms, rocks and houses stay put). */
function rngFor(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}
