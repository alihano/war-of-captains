import { CFG, decorCount, soldiersMax, type BuildKind, type GameState, type SliceBuilding } from "@/components/game/game-state";
import { shipStats } from "@/game/rules";
import { SOLDIER_KINDS } from "@/game/config/types";
import { CHEST, TRIBUTE_PER_DAY, TRIBUTE_PER_GUARD } from "@/game/battle/rules";
import { LORDS } from "@/game/battle/lords";
import { ATTACK_MS, HOLD_MS } from "@/game/battle/sites";

/**
 * The first-time guide: the quartermaster introduces the game, walks a new captain through their
 * first buildings and says what each one is for. Build steps are done when the island shows them; the welcome and the
 * last word are done once read. It never sends a ship on a voyage: the captain's first ship stays home for the Sea Battle. Progress lives with the island (`GameState.guide`).
 */
export type GuideProgress = NonNullable<GameState["guide"]>;

/** The Sea Battle page sets this when the captain sets sail; the island then marks the guide's battle step done. */
export const SAILED_KEY = "woc.guide.sailed";

/** What the guide points at: a card in the build menu, a dock button, or the Battle button. */
export type GuideTarget = { build: BuildKind | "house" } | { dock: "voyages" | "fleet" } | { battle: true } | null;

export interface GuideStep {
  id: string;
  /** Short name for the list of steps. */
  label: string;
  title: string;
  /** What it is for. */
  text: string;
  /** What to tap. */
  how?: string;
  target: GuideTarget;
  /** A page the step's button opens (instead of marking the step read). */
  go?: { href: string; label: string };
  /** Done when the island shows it; steps without it are done once read. */
  done?: (s: GameState) => boolean;
}

const built = (id: SliceBuilding) => (s: GameState) => s.buildings[id] >= 1 || s.construction?.building === id;
const how = (name: string) => `Tap Build, choose the ${name}, pick a spot on the island and tap Build here.`;
const building = (id: SliceBuilding & BuildKind, text: string): GuideStep => {
  const name = CFG.buildings[id].name;
  return { id, label: name, title: `Build the ${name}`, text, how: how(name), target: { build: id }, done: built(id) };
};

export const GUIDE_STEPS: GuideStep[] = [
  building(
    "captains_house",
    "The heart of your island: its level is your island level. Every other building needs it, and raising it later unlocks new building levels, longer voyages and more ports.",
  ),
  building("lumber_camp", "Woodcutters fell the timber that every build and upgrade needs. Wood piles up at the camp — tap the camp now and then to haul it to your store."),
  {
    id: "wood",
    label: "Haul wood",
    title: "Haul your first wood",
    text: `The woodcutters fell Wood every hour and stack it at the camp, up to ${CFG.effects.chopCapHours} hours' worth — then they stop until you haul it. Come back a few times a day so they never stand idle. A higher Lumber Camp cuts more.`,
    how: "Tap the Lumber Camp on the island, then tap Haul the wood to the village.",
    target: null,
    done: (s) => s.chopAt > s.createdAt,
  },
  building("fishery", "Fisherfolk land the catch: Food. The Training Grounds turn Food into new pirates. It stands on the shore, facing the sea."),
  {
    id: "fish",
    label: "Land the catch",
    title: "Bring the catch ashore",
    text: `The fisherfolk land Food every hour and keep it on the jetty, up to ${CFG.effects.catchCapHours} hours' worth. Food feeds your recruits: every new pirate eats Food when training starts. Your Food store has a limit too — a higher Fishery holds more.`,
    how: "Tap the Fishery on the island, then tap Bring the catch ashore.",
    target: null,
    done: (s) => s.catchAt > s.createdAt,
  },
  building("training_grounds", `Recruits drill here into pirates — every ship needs its crew to sail. Each recruit eats ${CFG.soldiers.foodPerSoldier} Food.`),
  {
    id: "homes",
    label: "Homes",
    title: "Place your first homes",
    text: `Every home houses ${CFG.soldiers.perHome} pirates: room for the crews of your next ships. Your first ${CFG.decor.freeHomes} homes are free and go up at once.`,
    how: "Tap Build, open Homes and place homes anywhere on the island until there is room for more pirates than you have (the pirates figure at the top shows how many / room).",
    target: { build: "house" },
    // done once training can go on: your first ship's crew alone can fill a home or two
    done: (s) => decorCount(s, "house") >= 1 && soldiersMax(s) > s.soldiers,
  },
  {
    id: "train",
    label: "Train pirates",
    title: "Train your first pirates",
    text: `Pirates train by themselves at the Training Grounds while there is Food in the store and room in your homes (${CFG.soldiers.perHome} a home). Choose who trains: Deckhands are quick and cheap, Able Seamen (Training Grounds level ${CFG.soldiers.kinds.able.trainingLevel}) and Veterans (level ${CFG.soldiers.kinds.veteran.trainingLevel}) cost more Food and time but die less on voyages and fight better in the Sea Battle.`,
    how: "Tap the Training Grounds on the island and, under Train, press \"Train these\" on Deckhands (Able Seamen from Training Grounds level 2, Veterans from level 4).",
    target: null,
    // the first ship's crew comes with it, so the step is done when the captain picks who trains
    done: (s) => s.trainKind !== undefined,
  },
  {
    id: "gold",
    label: "Gold",
    title: "Gold: brought in and earned",
    text: "Gold is a token on Stellar: 1 Gold token is 1 Gold in your Vault. Voyages and battles earn Gold too, with Diamonds — game Gold, which stays in the game. Gold pays for building upgrades, new ships, refits and supplies; the captains with the most Diamonds top the weekly leaderboard.",
    target: null,
  },
  building("shipyard", "Shipwrights build new ships and upgrade the ones you have. It stands on the shore, facing the sea."),
  building("vault", "Keeps your Gold safe: its level sets how much Gold your island can hold."),
  building("marketplace", "Traders sell Wood and Food for Gold when you run short — a daily allowance that grows with your island."),
  building("tavern", "Pirate clans meet here: found or join a clan and see where you stand on the leaderboards."),
  {
    id: "race",
    label: "Weekly race",
    title: "The weekly Diamond race",
    text: `Voyages and Sea Battle chests bring home Diamonds, and each week the captains with the most top the board. See where you stand at the Tavern's Leaderboard, under This week.`,
    target: null,
  },
  {
    id: "battle",
    label: "Sea Battle",
    title: "Last task: sail into the Sea Battle",
    text: `Sail one of your own ships into the Caribbean: hunt navy patrols of your own class, take on missions and the ${LORDS.length} pirate lords of the Black Tide. Sunk ships, missions and the harbours you take leave chests of Diamonds for the weekly race — up to ${CHEST.perDay} a day. Damage stays with your ship until you repair it with Diamonds and Wood.`,
    how: "Follow the arrow to the Battle map beside Build, choose your ship and tap Set sail. The Handbook (Guide → Handbook) has the controls.",
    target: { battle: true },
    go: { href: "/battle", label: "Open the sea chart" },
    // done once the captain has set sail in the Sea Battle: the battle page leaves word for the island (SAILED_KEY)
    done: (s) => (s.guide?.seen ?? []).includes("battle"),
  },
  {
    id: "done",
    label: "Ready to sail",
    title: "Your island is ready, Captain!",
    text: "Keep your ships sailing, haul wood and fish, train pirates, repair your hulls and raise the Captain's House to unlock new levels, longer voyages and more ports. Every Diamond counts in the week's race. Tap Guide at the top whenever you want to read this again — the Handbook there explains everything in detail.",
    target: null,
  },
];

/** The welcome: what the game is about, before the first step. */
export const GUIDE_INTRO = {
  title: "Ahoy, Captain!",
  lines: [
    "This island is yours to build: a Captain's House, woodcutters, fisherfolk, a shipyard and a town for your pirates.",
    "Your ships sail on voyages and come home with Gold, Diamonds, Wood and the odd relic; in the Sea Battle you win chests of Diamonds and Gold. Each week the captains with the most Diamonds top the leaderboard.",
    "Bring Gold tokens in from your Stellar account, one for one, to buy your ships, build and upgrade. The Gold you earn in the game is game Gold: it stays in the game.",
    "Pirates crew your ships: train them at the Training Grounds and give them homes.",
    "Raise your Captain's House to unlock bigger buildings, longer voyages and more ports, and join a clan at the Tavern.",
  ],
};

/**
 * The repair tip ("after the first damage, when they come into town, the guide says repair it and shows
 * where"): shown once a ship in harbour has lost a quarter of her hull, until the first repair (or once read).
 */
export const REPAIR_STEP: GuideStep = {
  id: "repair",
  label: "Repair",
  title: "Repair the damage",
  text: "One of your ships came home battered. A damaged ship carries her damage into the next voyage or battle — repair her to sail sound again. Repairs cost Diamonds and Wood (less with a Repair Dock).",
  how: "Tap Fleet, then Repair on the damaged ship.",
  target: { dock: "fleet" },
};
/** A ship in harbour that has lost a quarter or more of her hull. */
export const badlyDamaged = (s: GameState) =>
  s.ships.some((sh) => !sh.voyage && sh.durability < shipStats(CFG, sh.cls, sh.up).durability * 0.75);

export const guideStepDone = (s: GameState, step: GuideStep) => (step.done ? step.done(s) : (s.guide?.seen ?? []).includes(step.id));

/** The welcome is due on a new island until it is read or the guide is skipped. */
export const guideIntroDue = (s: GameState) => !!s.guide && !s.guide.off && !s.guide.seen.includes("intro");

/** The step to show now (once the first ship is chosen): the first one not done; null when the guide is off or finished. */
export function currentGuideStep(s: GameState): GuideStep | null {
  if (!s.guide || !s.ships.length) return null;
  // the repair tip comes first, once, whether or not the first steps are finished
  if (!s.guide.seen.includes(REPAIR_STEP.id) && badlyDamaged(s)) return REPAIR_STEP;
  if (s.guide.off) return null;
  return GUIDE_STEPS.find((st) => !guideStepDone(s, st)) ?? null;
}

/**
 * The captain's handbook ("the guide must explain how to train soldiers, catch fish, cut wood, the
 * battle and the missions"): every part of the game in a few lines, always open from the Guide button. Numbers come from
 * the game's config, so the text stays true when they change.
 */
export interface HandbookTopic {
  id: string;
  title: string;
  lines: string[];
}

const hours = (sec: number) => `${Math.round(sec / 3600)} h`;
const K = CFG.soldiers.kinds;

export const HANDBOOK: HandbookTopic[] = [
  {
    id: "island",
    title: "Your island and its level",
    lines: [
      "The Captain's House is the heart of your island: its level is your island level. Raising it unlocks higher levels of every other building, longer voyages and more ports.",
      "One building goes up at a time. Level 1 of each building costs no Gold and takes seconds; upgrades cost Gold and Wood and take longer.",
      "Tap Build to put up a building, a home or a decoration, then tap a spot on the island and Build here. Coastal buildings (Fishery, Shipyard, ports) turn to face the sea by themselves. Tap a building to see what it does, upgrade it or move it.",
    ],
  },
  {
    id: "wood",
    title: "Wood: the Lumber Camp",
    lines: [
      `The woodcutters fell Wood every hour and stack it at the camp, up to ${CFG.effects.chopCapHours} hours' worth. Then they stop until you haul it — come back a few times a day.`,
      "Tap the Lumber Camp, then Haul the wood to the village. Wood goes into your store, which has a limit — a higher Lumber Camp cuts more and holds more.",
      "Wood pays for buildings, upgrades and ships. Voyages bring Wood home too, and the Marketplace sells it when you run short.",
    ],
  },
  {
    id: "fish",
    title: "Food: the Fishery",
    lines: [
      `The fisherfolk land Food every hour and keep it on the jetty, up to ${CFG.effects.catchCapHours} hours' worth. Tap the Fishery, then Bring the catch ashore.`,
      "Food feeds your recruits: every new pirate eats Food when their training starts. Keep the store stocked so the Training Grounds never stop.",
      "A higher Fishery lands more. The Marketplace sells Food too.",
    ],
  },
  {
    id: "pirates",
    title: "Pirates: training and homes",
    lines: [
      `Every ship needs its crew to sail. Pirates live in homes — ${CFG.soldiers.perHome} to a home; your first ${CFG.decor.freeHomes} homes are free. Place more homes from Build → Homes when you need room.`,
      `The Training Grounds train pirates by themselves while there is Food and room: ${CFG.soldiers.trainPerHourByTrainingLevel[0]} an hour at level 1, more at higher levels. Each recruit eats ${CFG.soldiers.foodPerSoldier} Food (a Deckhand).`,
      `Three kinds — tap the Training Grounds and choose who trains: ${SOLDIER_KINDS.map((k) => `${K[k].name}${K[k].trainingLevel > 1 ? ` (from level ${K[k].trainingLevel}, ${K[k].foodX}× the Food and ${K[k].timeX}× the time)` : " (quick and cheap)"}`).join(", ")}.`,
      `The stronger the pirate, the harder to kill: Able Seamen are half as likely to die or be wounded on a voyage, Veterans a quarter. In the Sea Battle they reload faster, board faster and lose fewer hands. Deckhands board ships first, so your best stay ashore for battle.`,
      `Voyages cost a few pirates: some are wounded and back on their feet in ${CFG.soldiers.healHours} hours, a few don't come home — more when a storm or a navy patrol strikes.`,
    ],
  },
  {
    id: "voyages",
    title: "Voyages and treasure",
    lines: [
      `Tap Voyages (or a ship at the quay), choose a ship and a route, and send it. Routes: ${Object.values(CFG.routes).map((r) => `${r.name} ${hours(r.durationSeconds)}${r.requires.islandLevel ? ` (island level ${r.requires.islandLevel})` : ""}`).join(", ")}.`,
      "Voyages run in real time, even with the game closed. Supplies are paid when a ship sets sail; each route card shows the possible loot and the risks before you send it.",
      "When a ship is home, open its chest (Fleet or Voyages → Collect): Diamonds for the weekly race, Wood, now and then a relic or a rare blueprint. A dearer or better-refitted ship brings home more.",
      "Voyages wear the hull a little, battles more: repair your ships from the Fleet with Diamonds and Wood (a Repair Dock makes it cheaper), and refit them there (hull, sails, cargo, navigation — up to the Shipyard's level).",
    ],
  },
  {
    id: "ships",
    title: "Ships, the Shipyard and the Harbor",
    lines: [
      "Twelve ships, from the Dinghy to the Black Leviathan. A dearer ship carries a bigger crew and hold and earns more from each voyage. Every ship, the first one too, is bought with Gold at its price.",
      `The Shipyard builds new ships and refits the ones you have. Every ship needs a berth: each port berths ${CFG.effects.berthsPerPort} ships — build more ports on the shore from Build as your island grows; the Harbor shows your berths and ports.`,
    ],
  },
  {
    id: "gold",
    title: "Gold, the Vault and the Marketplace",
    lines: [
      "1 Gold token brought in is 1 Gold. You spend Gold on building upgrades, new ships, refits and supplies. Voyages, Sea Battle chests and harbour tribute pay Gold too, with the Diamonds: that Gold is game Gold — it can't be withdrawn. The Treasure Vault's level sets how much Gold your island can hold; a voyage's Gold that doesn't fit waits aboard.",
      "To bring Gold in, open the Vault and Deposit: send Gold tokens from the Stellar account you signed in with, and they are in your Vault once the transfer is confirmed. On testnet the Vault's faucet gives free test Gold once a day. Your island is kept on your account, on the server.",
      `The Marketplace sells Wood and Food for Gold, up to ${CFG.market.dailyUnitsPerIslandLevel} units a day per island level.`,
    ],
  },
  {
    id: "battle",
    title: "The Sea Battle",
    lines: [
      "Tap Battle beside Build. Choose one of your ships that is in harbour, tap a place on the chart — an island, the open sea or a pirate lord's lair — and Set sail. At sea, press M (or tap the map) to travel somewhere else in an instant, unless a ship is coming for you.",
      "Navy patrols sail your own class, and every mission ship's strength is a share of your class: a dearer ship never decides a fight. Raise the spyglass (Z) to see who is out there.",
      "The wind: a ship is fastest with the wind on her beam, a little slower running before it, and slowest heading into it.",
      "Damage stays with your ship: she sails home as battered as she is, and a ship that goes down comes home a wreck. Repair her on the island (Fleet → Repair) with Diamonds and Wood before she sails again.",
      "Controls: A / D steer · W / S set sail a step (hold for all the way) · Q fires to port, E to starboard, Space fires the side that bears · 1 / 2 / 3 / 4 choose the shot · F drops a mine · G a fire barrel · H a speed boost · M the map · drag to look round. On a phone, the wheel, the sails and the guns are on screen.",
      "Shot: round shot holes the hull · chain shot shreds sails and slows a ship · grapeshot cuts down her crew so she reloads slower · fire shot sets her ablaze. Mines drop astern; fire barrels leave burning oil on the sea.",
      `Treasure: a sunk navy ship, a finished mission, a beaten lord or a taken harbour leaves a chest floating — sail over it within ${CHEST.floatSeconds} seconds. It holds Diamonds for the weekly race, up to ${CHEST.maxDiamonds}, up to ${CHEST.perDay} chests a day, counted when you are back on the island.`,
    ],
  },
  {
    id: "missions",
    title: "Missions and the pirate lords",
    lines: [
      "Three missions are on the board at sea (press M and tap one): rob the Passenger Packet — make her strike her colours, then come alongside slowly and stay there to board her; attack the Treasure Galleon and her navy escort before she makes port; and attack the King's Ship with her escort, the hardest fight at sea.",
      `The Black Tide: ${LORDS.length} pirate lords, each holding a Tide Seal. Beat them one at a time — tap the skull on the chart to sail to the next lord's lair; each one has a trick, and the chart says how to win. Every seal you take shows on the board.`,
      `Take a harbour: every town and navy fort on the chart can be taken. Fire on its fort (your guns lay on it when it is in the arc of a broadside) and its guns answer, with the 1 to 3 ships that guard it. Bring the walls down and beat its guard, and it is yours, flying your flag, with a treasure chest. ${HOLD_MS[0] === 24 * 3_600_000 ? "A day" : `${HOLD_MS[0] / 3_600_000} hours`} later the crown sends ships to take it back: you are warned it is under attack, and a mark goes up over it. Get there within ${ATTACK_MS / 60_000} minutes and beat them to keep it; otherwise it is the crown's again. Some forts stand on a little island in front of the town.`,
      `Tribute: while you hold a harbour it pays ${TRIBUTE_PER_GUARD} Diamonds a day for each ship that guarded it (1 to 3), up to ${TRIBUTE_PER_DAY} a day from all your harbours together, banked when you are back on the island. It stops while the crown's ships attack it.`,
    ],
  },
  {
    id: "race",
    title: "The weekly Diamond race",
    lines: [
      "Every voyage brings Diamonds home, and so does every Sea Battle chest — from sinking navy ships, missions, the pirate lords and the harbours you take. They show in the top bar.",
      "Each of them pays game Gold as well (100 Gold a Diamond on chests and tribute): spend it on your island; it stays in the game and can't be withdrawn.",
      "Each week the captains with the most Diamonds that week top the board. The count starts again from zero every week.",
      "The Tavern's Leaderboard, under This week, shows every captain's Diamonds and the time left in the week.",
    ],
  },
  {
    id: "clans",
    title: "Clans and leaderboards",
    lines: [
      "Pirate clans meet at the Tavern: any registered captain can found a clan for free or join one, with up to 30 captains.",
      "Leaderboards: this week's Diamond race, the all-time standings and the clans by their members' total.",
    ],
  },
];
