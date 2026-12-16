/**
 * The Black Tide: when the Spanish fleet
 * left the Caribbean, ten captains split its seas among themselves by a secret pact, each holding a Tide Seal — the key to
 * her waters. Now they take tribute from every ship, and Port Haven is next. The captain breaks their hold one lord at a
 * time; the nine seals together show where the founder, Blackwater Morrow, waits.
 *
 * Pure rules (no three.js, no React): who each lord is, where she lies in wait (the real Caribbean, `geo`), her ship's
 * look, how strong she is against the captain's own class (fair at every class, like the missions), and her way of
 * fighting — layered on the common gunnery AI (`aiDecide`). Ten original characters; none is a historical pirate or
 * another game's.
 */
import { aiDecide, ammoRange, angleDiff, bearing, clamp, forward, type AiDecision, type AiSkill, type Ammo, type ClassStats, type SailLevel, type ShipState, type World, BRAWL } from "@/game/battle/rules";
import { geo, toWorld } from "@/game/battle/sea-map";

export type LordId = "saltjaw" | "annette" | "barnaby" | "ortega" | "hollow" | "ironhand" | "duval" | "furnace" | "harrow" | "morrow";

/** A lord's way of fighting, on top of the common gunnery. */
export type Tactic = "mines" | "chain" | "shoals" | "twin" | "grape" | "ram" | "escorts" | "fire" | "broadside" | "all";

export interface LordDef {
  id: LordId;
  /** 1 … 10: the order the seals are taken in. */
  order: number;
  name: string;
  title: string;
  /** The waters she rules (the chart's name for them) and where her lair is: open water, in the real Caribbean. */
  waters: string;
  lair: { lon: number; lat: number };
  shipName: string;
  stars: number;
  tactic: Tactic;
  /** What her card says (in-game copy). */
  blurb: string;
  /** How to beat her (in-game copy). */
  hint: string;
  /** Her ship's look (a ship kind of the scene and its colours), its size and the hands seen aboard. */
  look: {
    kind: "brigantine" | "xebec" | "junk" | "galleon" | "phantom" | "galley" | "tern" | "wargalleon" | "manowar" | "firstrate";
    paint: string;
    sail: string;
    trim: string;
    strakes?: { top?: string; upper?: string; wale?: string; lower?: string };
    ghostly?: boolean;
    dread?: boolean;
    scale: number;
    hands: number;
  };
  /** Strength against the captain's own class: multipliers of its stats, as the mission ships'. */
  k: { hull: number; sails: number; crew: number; maxSpeed: number; turnRate: number; reload: number; range: number; volley: number };
  /** Mines and fire barrels aboard (added to the class's). */
  stores: { mines: number; barrels: number };
  skill: AiSkill;
  /** Ships sailing with her: a twin (the Ortegas: as strong as she), or escorts (weaker, of her colours). */
  company: { twin: boolean; escorts: number };
  /** Practice XP for her seal. */
  xp: number;
  /** Odds of her chest's tiers (coins, purse, silver, gold, hoard): the richest at sea (within the day's chests). */
  chestOdds: readonly [number, number, number, number, number];
}

export const LORDS: LordDef[] = [
  {
    id: "saltjaw",
    order: 1,
    name: "Silas “Saltjaw” Crane",
    title: "King of the Smugglers",
    waters: "Yucatán Channel",
    lair: { lon: -85.9, lat: 21.4 },
    shipName: "The Grinning Eel",
    stars: 1,
    tactic: "mines",
    blurb: "Saltjaw runs contraband through the Yucatán Channel. A coast guard's cutlass split his jaw; iron holds it now. He is the weakest of the Black Tide, and knows the most of its secrets.",
    hint: "He sows mines in his wake: never follow straight behind him.",
    look: { kind: "brigantine", paint: "#3a2a1c", sail: "#b9a98a", trim: "#8a6a3a", strakes: { top: "#5a4630", upper: "#2a1e14", wale: "#8a6a3a", lower: "#2a1e14" }, scale: 0.9, hands: 10 },
    k: { hull: 1.15, sails: 1.05, crew: 1.1, maxSpeed: 1.0, turnRate: 1.0, reload: 1.15, range: 0.95, volley: 0.9 },
    stores: { mines: 5, barrels: 0 },
    skill: { reload: 1.3, spread: 0.15, rangeError: 0.24 },
    company: { twin: false, escorts: 0 },
    xp: 300,
    chestOdds: [20, 30, 28, 15, 7],
  },
  {
    id: "annette",
    order: 2,
    name: "Red Annette Vasse",
    title: "The Wasp of the Straits",
    waters: "Florida Straits",
    lair: { lon: -81.5, lat: 23.9 },
    shipName: "Scarlet Wasp",
    stars: 2,
    tactic: "chain",
    blurb: "The fastest hull in the Caribbean. She stings and flies: chain shot to cut your canvas, then back to finish you when you can no longer run.",
    hint: "She is quicker than you: hold your sails together and use your speed boost (H) to close.",
    look: { kind: "xebec", paint: "#7a1410", sail: "#c8322b", trim: "#f0c96b", strakes: { top: "#f0c96b", upper: "#9c1c14", wale: "#2a0c08", lower: "#5a0e0a" }, scale: 0.9, hands: 9 },
    k: { hull: 1.1, sails: 1.15, crew: 1.05, maxSpeed: 1.22, turnRate: 1.2, reload: 1.05, range: 1.0, volley: 0.9 },
    stores: { mines: 0, barrels: 1 },
    skill: { reload: 1.2, spread: 0.12, rangeError: 0.2 },
    company: { twin: false, escorts: 0 },
    xp: 340,
    chestOdds: [18, 28, 30, 16, 8],
  },
  {
    id: "barnaby",
    order: 3,
    name: "Old Barnaby Grieve",
    title: "Master of the False Lights",
    waters: "Exuma Cays",
    lair: { lon: -76.9, lat: 23.9 },
    shipName: "The Drowned Bell",
    stars: 2,
    tactic: "shoals",
    blurb: "No salvager but a wrecker: by night he lights false beacons on the Exuma reefs and strips the ships that strike. He knows every shoal of the banks.",
    hint: "He fights among the cays and leads you onto the shallows: watch the water's colour, and your bow.",
    look: { kind: "junk", paint: "#2c3a2a", sail: "#8a7a5c", trim: "#c9a24a", scale: 0.95, hands: 10 },
    k: { hull: 1.3, sails: 1.1, crew: 1.2, maxSpeed: 0.95, turnRate: 1.05, reload: 1.05, range: 1.0, volley: 1.0 },
    stores: { mines: 2, barrels: 2 },
    skill: { reload: 1.15, spread: 0.11, rangeError: 0.18 },
    company: { twin: false, escorts: 0 },
    xp: 380,
    chestOdds: [16, 26, 30, 18, 10],
  },
  {
    id: "ortega",
    order: 4,
    name: "The Ortega Twins",
    title: "The Two-Headed Serpent",
    waters: "Windward Passage",
    lair: { lon: -74.35, lat: 19.35 },
    shipName: "La Serpiente & La Sombra",
    stars: 3,
    tactic: "twin",
    blurb: "Mateo and Inés never fight apart. One holds you in play, the other strikes from behind; every ship through the Windward Passage pays them twice.",
    hint: "Two galleons at once: keep them both on one side, and sink one before the other closes.",
    look: { kind: "galleon", paint: "#1c3a2c", sail: "#e8dcc0", trim: "#e0b04a", strakes: { top: "#e0b04a", upper: "#0f2a1c", wale: "#e0b04a", lower: "#0a1a12" }, scale: 0.95, hands: 12 },
    k: { hull: 1.05, sails: 1.05, crew: 1.05, maxSpeed: 1.0, turnRate: 1.0, reload: 1.05, range: 1.0, volley: 0.95 },
    stores: { mines: 1, barrels: 1 },
    skill: { reload: 1.1, spread: 0.1, rangeError: 0.17 },
    company: { twin: true, escorts: 0 },
    xp: 440,
    chestOdds: [14, 24, 30, 20, 12],
  },
  {
    id: "hollow",
    order: 5,
    name: "Captain Hollow",
    title: "The Ghost of the Cayman Trench",
    waters: "Cayman Trench",
    lair: { lon: -80.0, lat: 17.9 },
    shipName: "The Pale Widow",
    stars: 3,
    tactic: "grape",
    blurb: "They say he went down with his ship years ago — yet when the mist lies on the Trench, the Pale Widow's grey sails come back. No one has seen his crew. He hunts yours with grapeshot.",
    hint: "Grapeshot thins your crew and slows your guns: fight him from range, with round shot.",
    look: { kind: "phantom", paint: "#1c2a2c", sail: "#a8c8c4", trim: "#5fbfb0", ghostly: true, scale: 0.95, hands: 0 },
    k: { hull: 1.35, sails: 1.15, crew: 1.4, maxSpeed: 1.05, turnRate: 1.05, reload: 0.95, range: 1.0, volley: 1.05 },
    stores: { mines: 1, barrels: 1 },
    skill: { reload: 1.05, spread: 0.09, rangeError: 0.15 },
    company: { twin: false, escorts: 0 },
    xp: 480,
    chestOdds: [12, 22, 30, 22, 14],
  },
  {
    id: "ironhand",
    order: 6,
    name: "Tobias “Ironhand” Kael",
    title: "The Ram of the Jamaica Channel",
    waters: "Jamaica Channel",
    lair: { lon: -75.55, lat: 18.05 },
    shipName: "The Anvil",
    stars: 3,
    tactic: "ram",
    blurb: "A gun burst took his left hand; he wears one of forged iron. He calls long gunnery cowardice: he drives straight at you and sweeps your deck with grape.",
    hint: "He closes fast: keep your distance, cross his bow and rake him as he comes.",
    look: { kind: "galley", paint: "#2a2622", sail: "#6b5a44", trim: "#8a8e93", strakes: { top: "#5a5a5a", upper: "#1a1816", wale: "#8a8e93", lower: "#1a1816" }, scale: 1.0, hands: 12 },
    k: { hull: 1.55, sails: 1.1, crew: 1.5, maxSpeed: 1.12, turnRate: 1.1, reload: 0.95, range: 0.85, volley: 1.1 },
    stores: { mines: 0, barrels: 2 },
    skill: { reload: 1.0, spread: 0.08, rangeError: 0.14 },
    company: { twin: false, escorts: 0 },
    xp: 520,
    chestOdds: [10, 20, 30, 24, 16],
  },
  {
    id: "duval",
    order: 7,
    name: "Lady Seraphine Duval",
    title: "Queen of the Antilles",
    waters: "Lesser Antilles",
    lair: { lon: -62.0, lat: 14.2 },
    shipName: "Belle Tempête",
    stars: 4,
    tactic: "escorts",
    blurb: "Raised in a Martinique ballroom, she plays the sea like a chessboard. She never sails alone: her schooners close your flanks, and she strikes when it hurts most.",
    hint: "Two escorts sail with the queen: scatter them first, then go for her flagship.",
    look: { kind: "tern", paint: "#2a1440", sail: "#f2e6d0", trim: "#e8c25a", strakes: { top: "#e8c25a", upper: "#3a1c5a", wale: "#e8c25a", lower: "#1c0c2c" }, scale: 0.95, hands: 12 },
    k: { hull: 1.4, sails: 1.2, crew: 1.3, maxSpeed: 1.08, turnRate: 1.08, reload: 0.92, range: 1.05, volley: 1.05 },
    stores: { mines: 1, barrels: 2 },
    skill: { reload: 0.98, spread: 0.07, rangeError: 0.12 },
    company: { twin: false, escorts: 2 },
    xp: 600,
    chestOdds: [8, 18, 30, 26, 18],
  },
  {
    id: "furnace",
    order: 8,
    name: "Gaspard “The Furnace” Leclerc",
    title: "The Fire of Maracaibo",
    waters: "Gulf of Venezuela",
    lair: { lon: -71.0, lat: 12.6 },
    shipName: "Le Fourneau",
    stars: 4,
    tactic: "fire",
    blurb: "Once a powder master, now he sets the sea itself alight: fire shot, fire barrels, oil burning on the water. Most ships in his gulf never see the shore for the smoke.",
    hint: "Fire shot and burning oil: stay out of the burning water, and don't let him stay on your beam.",
    look: { kind: "wargalleon", paint: "#2a0e08", sail: "#3a2a22", trim: "#e8622c", strakes: { top: "#e8622c", upper: "#3a120a", wale: "#e8622c", lower: "#1a0804" }, scale: 0.95, hands: 14 },
    k: { hull: 1.6, sails: 1.25, crew: 1.4, maxSpeed: 1.0, turnRate: 1.0, reload: 0.9, range: 1.05, volley: 1.1 },
    stores: { mines: 1, barrels: 4 },
    skill: { reload: 0.95, spread: 0.07, rangeError: 0.11 },
    company: { twin: false, escorts: 0 },
    xp: 680,
    chestOdds: [6, 16, 30, 28, 20],
  },
  {
    id: "harrow",
    order: 9,
    name: "Sir Edmund Harrow",
    title: "The Traitor Admiral",
    waters: "The Spanish Main",
    lair: { lon: -76.2, lat: 11.1 },
    shipName: "Dominion",
    stars: 5,
    tactic: "broadside",
    blurb: "The King's finest admiral — until he stole the King's gold and joined the Black Tide. Off Cartagena he fights with a navy's discipline: long guns, fast reloads, broadsides that never miss.",
    hint: "Never lie on his beam: come at him from his bow or his stern, where his guns cannot bear.",
    look: { kind: "manowar", paint: "#3a0c10", sail: "#efe6cf", trim: "#d9a640", strakes: { top: "#d9a640", upper: "#5a1418", wale: "#1a0608", lower: "#2a080a" }, scale: 1.0, hands: 18 },
    k: { hull: 1.75, sails: 1.3, crew: 1.45, maxSpeed: 0.98, turnRate: 0.95, reload: 0.85, range: 1.15, volley: 1.2 },
    stores: { mines: 1, barrels: 1 },
    skill: { reload: 0.92, spread: 0.05, rangeError: 0.08 },
    company: { twin: false, escorts: 0 },
    xp: 780,
    chestOdds: [4, 14, 28, 30, 24],
  },
  {
    id: "morrow",
    order: 10,
    name: "“Blackwater” Morrow",
    title: "Lord of the Black Tide",
    waters: "The Atlantic, beyond the Storm Coast",
    lair: { lon: -63.5, lat: 25.0 },
    shipName: "The Sovereign",
    stars: 5,
    tactic: "all",
    blurb: "The founder of the Black Tide: he wrote the pact and gave out the seals. No one has seen his face — only his four-decker coming out of the storm. He shows himself once the nine seals are broken.",
    hint: "Chain, grape, fire and mines — he uses them all. Sink his escorts, keep moving, and never give him your beam for long.",
    look: { kind: "firstrate", paint: "#0d0d0f", sail: "#2b2a2c", trim: "#8a1a10", strakes: { top: "#0d0d0f", upper: "#5a120c", wale: "#0d0d0f", lower: "#121214" }, dread: true, scale: 0.95, hands: 20 },
    k: { hull: 2.2, sails: 1.5, crew: 1.7, maxSpeed: 1.0, turnRate: 0.95, reload: 0.82, range: 1.15, volley: 1.3 },
    stores: { mines: 3, barrels: 3 },
    skill: { reload: 0.88, spread: 0.04, rangeError: 0.07 },
    company: { twin: false, escorts: 2 },
    xp: 1200,
    chestOdds: [0, 8, 24, 36, 32],
  },
];

export const LORD_IDS = LORDS.map((l) => l.id);
export const lordById = (id: LordId) => LORDS.find((l) => l.id === id)!;

/** Where her lair is in the world. */
export function lairOf(l: LordDef) {
  const [x, y] = geo(l.lair.lon, l.lair.lat);
  return toWorld(x, y);
}

/** How far round her lair she cruises while she waits (m). */
export const LAIR_LOOP = 220;

/** The next lord whose seal is still to take (the order is fixed; Morrow only once the nine are broken), or null: all ten. */
export function nextLord(taken: readonly LordId[]): LordDef | null {
  return LORDS.find((l) => !taken.includes(l.id)) ?? null;
}

/** A lord's ship (or her twin or escort) against the captain's class: fair at every class, as the mission ships. */
export function lordStats(l: LordDef, base: ClassStats, role: "lord" | "twin" | "escort"): ClassStats {
  const k = role === "escort" ? { ...l.k, hull: l.k.hull * 0.65, crew: l.k.crew * 0.7, volley: l.k.volley * 0.8, reload: l.k.reload * 1.1 } : l.k;
  return {
    name: role === "escort" ? `${l.shipName.split(" & ")[0]}'s escort` : role === "twin" ? "La Sombra" : l.id === "ortega" ? "La Serpiente" : l.shipName,
    hull: Math.round(base.hull * k.hull),
    sails: Math.round(base.sails * k.sails),
    crew: Math.round(base.crew * k.crew),
    maxSpeed: base.maxSpeed * k.maxSpeed,
    turnRate: base.turnRate * k.turnRate,
    reload: base.reload * k.reload,
    range: Math.round(base.range * k.range),
    volley: Math.round(base.volley * k.volley),
    mines: Math.max(0, base.mines + (role === "escort" ? 0 : l.stores.mines)),
    barrels: Math.max(0, base.barrels + (role === "escort" ? 0 : l.stores.barrels)),
  };
}

/** The shot her way of fighting reaches for at this distance (null: the common choice). */
export function tacticAmmo(t: Tactic, dist: number, stats: ClassStats, target: ShipState): Ammo | null {
  const within = (a: Ammo) => dist < ammoRange(stats, a) * 1.05;
  switch (t) {
    case "chain":
      return within("chain") && target.sails > 0 ? "chain" : null;
    case "grape":
    case "ram":
      return within("grape") ? "grape" : null;
    case "fire":
      return within("fire") && target.burning <= 0 ? "fire" : within("grape") ? "grape" : null;
    case "all":
      if (within("grape") && target.crew > 0) return "grape";
      if (within("chain") && target.speed > 3) return "chain";
      if (within("fire") && target.burning <= 0) return "fire";
      return null;
    default:
      return null;
  }
}

/**
 * A lord in a fight: the common gunnery (`aiDecide`), then her way of fighting — the shot she prefers, the ram driving
 * straight in, the mine-layer and the fire-raiser dropping their stores more freely.
 */
export function lordDecide(l: LordDef, ai: ShipState, stats: ClassStats, target: ShipState, world: World, halfLength: number): AiDecision {
  const dec = aiDecide(ai, stats, target, world, halfLength, BRAWL);
  const dist = Math.hypot(target.x - ai.x, target.z - ai.z);
  const pick = tacticAmmo(l.tactic, dist, stats, target);
  if (pick && !(pick !== ai.ammo && ai.ammoSince < 4)) dec.ammo = pick;
  const los = bearing(ai.x, ai.z, target.x, target.z);
  if (l.tactic === "ram" && dist > 14) {
    // straight at her, all sail, as long as the way ahead is clear water
    const f = forward(los);
    const clear = [1.4, 2.6, 4].every((k) => !world.land(ai.x + f.x * halfLength * k, ai.z + f.z * halfLength * k));
    if (clear) {
      dec.wheel = clamp(-angleDiff(los, ai.heading) * 2.4, -1, 1);
      dec.sail = 3 as SailLevel;
    }
  }
  if (ai.dropCooldown <= 0 && target.sinking === null && !dec.drop) {
    const astern = Math.abs(angleDiff(los, ai.heading + Math.PI)) < 0.9;
    if ((l.tactic === "mines" || l.tactic === "shoals" || l.tactic === "all") && ai.mines > 0 && astern && dist < 60) dec.drop = "mine";
    else if ((l.tactic === "fire" || l.tactic === "all") && ai.barrels > 0 && dist < 34) dec.drop = "barrel";
  }
  return dec;
}

/** Her company's way of fighting: escorts and the twin close in as she does. */
export const companyDecide = (ai: ShipState, stats: ClassStats, target: ShipState, world: World, halfLength: number) => aiDecide(ai, stats, target, world, halfLength, BRAWL);
