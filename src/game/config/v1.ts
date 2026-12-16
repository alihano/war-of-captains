/**
 * GAME_CONFIG_V1 — the balance table (tuned with `npm run simulate:economy`).
 * Real-time voyages of 2 / 6 / 8 / 12 / 24 h and a game that can be finished within about a month for a player who
 * checks in twice a day. Prices are written in price units of 10 000 Gold: a new port 10; every building upgrade 10 for
 * level 2, 15 for level 3, then +5 a level; build times 10 min for level 2, 15 min for level 3, then +5 min a level;
 * ships 5 … 200. Wood costs are game materials on top.
 * Never edit a version that has run in production: copy it to V2, change values, and bump `version`.
 * Every amount is an integer in-game unit.
 */
import { SHIP_CLASS_IDS, type BuildingDef, type BuildingLevelDef, type GameConfig } from "./types";

const H = 3600;
const M = 60;

/** Gold per price unit. */
const GOLD_PER_UNIT = 10_000;
/** A price in Gold, from price units. */
const units = (n: number) => Math.round(n * GOLD_PER_UNIT);
// Supplies cost the same per hour at sea on every route: a Dinghy's 750 Gold an hour, scaled by
// the ship's `supplyBp`. With the reward pool also paid per minute at sea, no route is a better deal per hour — a
// captain picks the one that fits until they are back.
const SUPPLY_GOLD_PER_HOUR = 750;
const suppliesForHours = (hours: number) => ({ gold: SUPPLY_GOLD_PER_HOUR * hours });
// Ship power: every price unit buys the same power — a 5-unit Dinghy has 1 — plus a bonus per class, so a bigger ship
// always earns at least as much per unit. Supplies scale with the price (without the bonus): every unit of ship pays
// the same per hour at sea.
const perUnitBp = (priceUnits: number) => Math.round((priceUnits / 5) * 10000);
const power = (priceUnits: number, bonusBp: number) => Math.round((perUnitBp(priceUnits) * (10000 + bonusBp)) / 10000);

// A new island: only the island, the old lighthouse and a ruined harbour. The captain restores the
// harbour first, then picks a ship; every building's level 1 is built by the player — no Gold, a little Wood, 10 s
//.
const FIRST_BUILD = 10;

/**
 * Building levels. The Captain's House is the town centre: no other building can be raised above
 * it — level n needs island level n (the Captain's House's own levels pass `townCentre = false`).
 */
function levels(rows: [cost: BuildingLevelDef["cost"], seconds: number, islandLevel?: number][], townCentre = true): BuildingLevelDef[] {
  return rows.map(([cost, buildSeconds, islandLevel], i) => {
    const need = Math.max(islandLevel ?? 0, townCentre && i > 0 ? i + 1 : 0);
    return { level: i + 1, cost, buildSeconds, ...(need ? { requires: { islandLevel: need } } : {}) };
  });
}

const buildings: Record<BuildingDef["id"], BuildingDef> = {
  captains_house: {
    id: "captains_house",
    name: "Captain's House",
    role: "Profile and progression hub — its level is your island level.",
    starter: false,
    inSlice: true,
    levels: levels([
      [{ wood: 15 }, FIRST_BUILD],
      [{ gold: units(10), wood: 50 }, 10 * M],
      [{ gold: units(15), wood: 140 }, 15 * M],
      [{ gold: units(20), wood: 270 }, 20 * M],
      [{ gold: units(25), wood: 440 }, 25 * M],
      [{ gold: units(30), wood: 650 }, 30 * M],
      [{ gold: units(35), wood: 850 }, 35 * M],
      [{ gold: units(40), wood: 1000 }, 40 * M],
    ], false),
  },
  harbor: {
    id: "harbor",
    name: "Harbor",
    // every port berths exactly two ships; players start with one port and can build
    // up to three. Ports have no upgrade levels — capacity grows by building ports (`extraPortCosts`).
    role: "A port with two berths. Build up to three ports as your island grows.",
    starter: false,
    inSlice: true,
    levels: levels([[{}, FIRST_BUILD]]),
  },
  shipyard: {
    id: "shipyard",
    name: "Shipyard",
    role: "Builds and refits ships; its level unlocks ship classes and upgrade levels.",
    starter: false,
    inSlice: true,
    levels: levels([
      [{ wood: 15 }, FIRST_BUILD],
      [{ gold: units(10), wood: 90 }, 10 * M],
      [{ gold: units(15), wood: 210 }, 15 * M, 2],
      [{ gold: units(20), wood: 400 }, 20 * M, 3],
      [{ gold: units(25), wood: 640 }, 25 * M, 4],
      [{ gold: units(30), wood: 930 }, 30 * M, 5],
    ]),
  },
  vault: {
    id: "vault",
    name: "Treasure Vault",
    role: "Stores claimed loot and displays relics; its level sets how much Gold you can hold.",
    starter: false,
    inSlice: true,
    // not held back by the island level: a captain with a big ship raises the Vault right away
    levels: levels(
      [
        [{ wood: 10 }, FIRST_BUILD],
        [{ gold: units(10), wood: 50 }, 10 * M],
        [{ gold: units(15), wood: 130 }, 15 * M],
        [{ gold: units(20), wood: 250 }, 20 * M],
        [{ gold: units(25), wood: 450 }, 25 * M],
        [{ gold: units(30), wood: 690 }, 30 * M],
      ],
      false,
    ),
  },
  fishery: {
    id: "fishery",
    name: "Fishery",
    role: "Fishing boats bring in Food for your pirate soldiers; upgrades land bigger catches and store more.",
    starter: false,
    inSlice: true,
    levels: levels([
      [{ wood: 10 }, FIRST_BUILD],
      [{ gold: units(10), wood: 60 }, 10 * M],
      [{ gold: units(15), wood: 140 }, 15 * M, 2],
      [{ gold: units(20), wood: 260 }, 20 * M, 3],
      [{ gold: units(25), wood: 400 }, 25 * M, 4],
    ]),
  },
  lumber_camp: {
    id: "lumber_camp",
    name: "Lumber Camp",
    role: "Woodcutters fell trees in the western forest and bring Wood to the village; upgrades fell faster.",
    starter: false,
    inSlice: true,
    levels: levels([
      [{}, FIRST_BUILD],
      [{ gold: units(10) }, 10 * M],
      [{ gold: units(15), wood: 50 }, 15 * M, 2],
      [{ gold: units(20), wood: 90 }, 20 * M, 3],
      [{ gold: units(25), wood: 150 }, 25 * M, 4],
    ]),
  },
  training_grounds: {
    id: "training_grounds",
    name: "Training Grounds",
    role: "Trains the pirate soldiers who crew your ships; upgrades train them faster and house more.",
    starter: false,
    inSlice: true,
    levels: levels([
      [{ wood: 10 }, FIRST_BUILD],
      [{ gold: units(10), wood: 100 }, 10 * M, 2],
      [{ gold: units(15), wood: 210 }, 15 * M, 3],
      [{ gold: units(20), wood: 350 }, 20 * M, 4],
      [{ gold: units(25), wood: 540 }, 25 * M, 5],
    ]),
  },
  repair_dock: {
    id: "repair_dock",
    name: "Repair Dock",
    role: "Cheaper repairs for battered hulls.",
    starter: false,
    inSlice: false,
    levels: levels([
      [{ gold: units(10), wood: 180 }, 10 * M, 2],
      [{ gold: units(10), wood: 320 }, 10 * M, 3],
      [{ gold: units(15), wood: 580 }, 15 * M, 4],
      [{ gold: units(20), wood: 910 }, 20 * M, 5],
      [{ gold: units(25), wood: 1340 }, 25 * M, 6],
    ]),
  },
  // the captain places the Tavern and the Marketplace too; pirate clans meet at the Tavern, built from island level 1
  tavern: {
    id: "tavern",
    name: "Tavern",
    role: "Where pirate clans meet: found or join a clan, run it with your officers and see the leaderboards.",
    starter: false,
    inSlice: true,
    levels: levels([[{ wood: 10 }, FIRST_BUILD, 1]]),
  },
  marketplace: {
    id: "marketplace",
    name: "Marketplace",
    role: "Traders sell Wood and Food (fish) for Gold — one daily allowance that grows with your island level.",
    starter: false,
    inSlice: true,
    levels: levels([[{ wood: 10 }, FIRST_BUILD, 1]]),
  },
  lighthouse: {
    id: "lighthouse",
    name: "Lighthouse",
    role: "Guides your ships home through fog and storms (arrives in a later update).",
    starter: false,
    inSlice: false,
    levels: levels([
      [{ gold: units(10), wood: 280 }, 10 * M, 2],
      [{ gold: units(10), wood: 990 }, 10 * M, 4],
      [{ gold: units(15), wood: 1780 }, 15 * M, 6],
    ]),
  },
  warehouse: {
    id: "warehouse",
    name: "Warehouse",
    role: "Stores wood.",
    starter: false,
    inSlice: false,
    levels: levels([
      [{ gold: units(10), wood: 250 }, 10 * M, 3],
      [{ gold: units(10), wood: 500 }, 10 * M, 4],
      [{ gold: units(15), wood: 870 }, 15 * M, 5],
      [{ gold: units(20), wood: 1340 }, 20 * M, 6],
      [{ gold: units(25), wood: 1760 }, 25 * M, 7],
    ]),
  },
};

export const GAME_CONFIG_V1: GameConfig = {
  version: 1,
  goldPerPriceUnit: GOLD_PER_UNIT,
  // the weekly Diamond race: 1 Diamond per 100 Gold brought home
  season: {
    // the moment week 1 begins: NEXT_PUBLIC_SEASON_START in the server's .env at build time (an ISO date, UTC)
    start: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?Z$/.test(process.env.NEXT_PUBLIC_SEASON_START ?? "") ? process.env.NEXT_PUBLIC_SEASON_START! : "2026-12-14T00:00:00Z",
    weekDays: 7,
    weeks: 52,
    goldPerDiamond: 100,
  },
  // Reward pool: 400 million Gold to start; 10 % of the pool is paid out every day, minute by minute, to the ships at
  // sea by ship power; every purchase: 60 % → pool, 20 % burned, 20 % → treasury
  rewardPool: { start: 400_000_000, dailyReleaseBp: 1000, purchaseSplitBp: { pool: 6000, burn: 2000, treasury: 2000 } },
  // withdrawing Gold: no fee, the captain gets every Gold they take out
  claimTax: { bp: 0, to: "pool" },
  // for estimates: the other players' ships at sea add up to 400 power (≈ 400 Dinghies, or 5 Royal Man-o'-Wars)
  assumedNetworkPower: 400,
  // moving a building costs 1 unit; decorations move free
  moveCost: { gold: units(1) },
  // homes: the first five are free, more cost 5 units each; every home houses 10 pirates
  decor: { freeHomes: 5, homeCost: { gold: units(5) }, maxHomes: 40, wells: 1, watchtowers: 1 },
  // a ship ordered at the Shipyard is ready after this long
  shipBuildSeconds: 1 * M,
  // no free ship and no free Gold: the captain brings Gold in and buys their first ship; the start is wood and food only
  starter: { resources: { gold: 0, wood: 240, food: 180 }, ship: null },
  buildings,
  effects: {
    berthsPerPort: 2,
    // port 2 opens at island level 2, port 3 at level 4
    maxPortsByIslandLevel: [1, 2, 2, 3, 3, 3, 3, 3],
    // every ship can be bought at any Shipyard level; the Shipyard caps refit levels
    shipClassesByShipyardLevel: Array.from({ length: 6 }, () => [...SHIP_CLASS_IDS]),
    // the Vault's Gold capacity grows with its level
    goldCapacityByVaultLevel: [2_000_000, 3_000_000, 5_000_000, 8_000_000, 14_000_000, 25_000_000],
    relicSlotsByVaultLevel: [6, 12, 20, 30, 42, 56],
    materialCapacityByWarehouseLevel: [1500, 3000, 6000, 14000, 30000, 60000],
    woodCapacityByLumberLevel: [1500, 3500, 8000, 16000, 30000],
    repairCostBpByRepairDockLevel: [10000, 8500, 7200, 6000, 5000, 4200],
    catchPerHourByFisheryLevel: [24, 40, 60, 85, 115],
    catchCapHours: 8,
    foodCapacityByFisheryLevel: [600, 1200, 2400, 4500, 8000],
    chopPerHourByLumberLevel: [18, 30, 45, 65, 90],
    chopCapHours: 8,
  },
  // Ships sail only with their crew: 9 / 12 / 15 / 22 / 25 / 30 pirates, Dinghy … Royal Man-o'-War;
  // the first ship's crew comes with it. Casualties stay low: ~1 % die and ~3 % are wounded per voyage (4 % / 10 % when a
  // hazard strikes).
  soldiers: {
    foodPerSoldier: 15,
    trainPerHourByTrainingLevel: [1, 2, 3, 4, 6],
    // room: 10 pirates per home (five free homes: room for 50)
    perHome: 10,
    deathBp: 100,
    hazardDeathBp: 400,
    woundBp: 300,
    hazardWoundBp: 1000,
    healHours: 6,
    // three kinds: the stronger, the dearer and slower to train, and the harder to kill
    kinds: {
      deckhand: { name: "Deckhand", plural: "Deckhands", trainingLevel: 1, foodX: 1, timeX: 1, casualtyBp: 10000, battle: 0 },
      able: { name: "Able Seaman", plural: "Able Seamen", trainingLevel: 2, foodX: 2.5, timeX: 2, casualtyBp: 5000, battle: 0.5 },
      veteran: { name: "Veteran", plural: "Veterans", trainingLevel: 4, foodX: 5, timeX: 3, casualtyBp: 2500, battle: 1 },
    },
  },
  // the Marketplace: Gold buys Wood and Food (fish); one daily allowance for both
  market: { goldPerUnit: { wood: 600, food: 400 }, dailyUnitsPerIslandLevel: 150 },
  // off (100 % kept above the cap): it would cut big ships below their proportional earnings
  dailyGoldSoftCap: { byIslandLevel: [550000, 1000000, 1600000, 2500000, 3800000, 5400000, 7600000, 10000000], aboveCapKeptBp: 10000 },
  // no surcharge: ship prices are fixed
  fleetSurcharge: { freeShips: 3, perShipBp: 0 },
  retireSalvageBp: 2000,
  extraPortCosts: [
    { cost: { gold: units(10), wood: 320 }, requires: { islandLevel: 2 }, buildSeconds: 10 * M },
    { cost: { gold: units(10), wood: 580 }, requires: { islandLevel: 4 }, buildSeconds: 10 * M },
  ],
  // Twelve ships, each a different type, at 5 / 10 / 15 / 25 / 35 / 50 / 75 / 100 / 125 / 150 / 175 / 200 units; the
  // treasure bonus rises by 0.5 % a ship from the Xebec's 2 % to the Leviathan's 7 % (none on the Dinghy). Any ship can
  // be bought at any time (no Shipyard gate). Power and supplies follow the price (`power` and `perUnitBp` above).
  // `lootBp` is the ship's power — its share of the reward pool while at sea (×1 / 2.08 / 4.2 / 8.44 / 16.96 / 25.56) — and
  // its Wood multiplier (the hold caps Wood). `longVoyageBonusBp` adds Wood on 24 h voyages, not pool power.
  ships: {
    dinghy: {
      id: "dinghy",
      name: "Dinghy",
      blurb: "Cheap and nimble. A beginner's boat with a small hold.",
      requires: {},
      cost: { gold: units(5), wood: 50 },
      priceUnits: 5,
      crew: 9,
      cargo: 80,
      durability: 60,
      lootBp: power(5, 0),
      longVoyageBonusBp: 0,
      supplyBp: perUnitBp(5),
      repairGoldPerPoint: 200,
      maxUpgradeLevel: 3,
      art: "dinghy",
    },
    xebec: {
      id: "xebec",
      name: "Xebec",
      blurb: "A Barbary corsair's xebec: three lateen sails on raked masts and a beaked bow — fast and nimble.",
      requires: {},
      cost: { gold: units(10), wood: 100 },
      priceUnits: 10,
      crew: 10,
      cargo: 120,
      durability: 80,
      lootBp: power(10, 200),
      longVoyageBonusBp: 0,
      supplyBp: perUnitBp(10),
      repairGoldPerPoint: 250,
      maxUpgradeLevel: 3,
      art: "sloop",
    },
    sloop: {
      id: "sloop",
      name: "Sloop",
      blurb: "Quick and flexible, with moderate supply costs.",
      requires: {},
      cost: { gold: units(15), wood: 150 },
      priceUnits: 15,
      crew: 12,
      cargo: 160,
      durability: 100,
      lootBp: power(15, 250),
      longVoyageBonusBp: 0,
      supplyBp: perUnitBp(15),
      repairGoldPerPoint: 300,
      maxUpgradeLevel: 4,
      art: "sloop",
    },
    war_galley: {
      id: "war_galley",
      name: "War Galley",
      blurb: "A long, low galley with banks of oars and two square-rigged masts: she keeps moving when the wind drops.",
      requires: {},
      cost: { gold: units(25), wood: 300 },
      priceUnits: 25,
      crew: 13,
      cargo: 220,
      durability: 130,
      lootBp: power(25, 300),
      longVoyageBonusBp: 750,
      supplyBp: perUnitBp(25),
      repairGoldPerPoint: 350,
      maxUpgradeLevel: 4,
      art: "sloop",
    },
    brigantine: {
      id: "brigantine",
      name: "Brigantine",
      blurb: "A bigger hold, built for long voyages.",
      requires: {},
      cost: { gold: units(35), wood: 500 },
      priceUnits: 35,
      crew: 15,
      cargo: 280,
      durability: 160,
      lootBp: power(35, 350),
      longVoyageBonusBp: 1500,
      supplyBp: perUnitBp(35),
      repairGoldPerPoint: 400,
      maxUpgradeLevel: 5,
      art: "brigantine",
    },
    junk: {
      id: "junk",
      name: "Junk",
      blurb: "A South Seas war junk: ribbed sails, a towering stern and painted eyes to see the way.",
      requires: {},
      cost: { gold: units(50), wood: 850 },
      priceUnits: 50,
      crew: 18,
      cargo: 360,
      durability: 200,
      lootBp: power(50, 400),
      longVoyageBonusBp: 1250,
      supplyBp: perUnitBp(50),
      repairGoldPerPoint: 500,
      maxUpgradeLevel: 5,
      art: "brigantine",
    },
    galleon: {
      id: "galleon",
      name: "Galleon",
      blurb: "Huge hold and a prestigious silhouette — with upkeep to match.",
      requires: {},
      cost: { gold: units(75), wood: 1300 },
      priceUnits: 75,
      crew: 22,
      cargo: 450,
      durability: 240,
      lootBp: power(75, 450),
      longVoyageBonusBp: 1000,
      supplyBp: perUnitBp(75),
      repairGoldPerPoint: 600,
      maxUpgradeLevel: 5,
      art: "galleon",
    },
    corsair_schooner: {
      id: "corsair_schooner",
      name: "Corsair Schooner",
      blurb: "A long, low three-masted raider under great gaff sails, square topsails on her foremast: built to run down prizes.",
      requires: {},
      cost: { gold: units(100), wood: 2300 },
      priceUnits: 100,
      crew: 23,
      cargo: 520,
      durability: 260,
      lootBp: power(100, 500),
      longVoyageBonusBp: 1750,
      supplyBp: perUnitBp(100),
      repairGoldPerPoint: 650,
      maxUpgradeLevel: 5,
      art: "galleon",
    },
    ghost_vessel: {
      id: "ghost_vessel",
      name: "Ghost Vessel",
      blurb: "A spectral raider with a phantom crew — at its best on the long runs.",
      requires: {},
      cost: { gold: units(125), wood: 3500 },
      priceUnits: 125,
      crew: 25,
      cargo: 600,
      durability: 280,
      lootBp: power(125, 550),
      longVoyageBonusBp: 2500,
      supplyBp: perUnitBp(125),
      repairGoldPerPoint: 700,
      maxUpgradeLevel: 5,
      art: "ghost",
    },
    war_galleon: {
      id: "war_galleon",
      name: "War Galleon",
      blurb: "A towering four-masted war galleon: lateen mizzens, a spritsail under the bowsprit and two decks of guns.",
      requires: {},
      cost: { gold: units(150), wood: 4700 },
      priceUnits: 150,
      crew: 28,
      cargo: 700,
      durability: 320,
      lootBp: power(150, 600),
      longVoyageBonusBp: 2000,
      supplyBp: perUnitBp(150),
      repairGoldPerPoint: 750,
      maxUpgradeLevel: 5,
      art: "galleon",
    },
    man_o_war: {
      id: "man_o_war",
      name: "Royal Man-o'-War",
      blurb: "The king's own flagship: three gun decks, a vast hold, unmatched on every route.",
      requires: {},
      cost: { gold: units(175), wood: 6000 },
      priceUnits: 175,
      crew: 30,
      cargo: 800,
      durability: 360,
      lootBp: power(175, 650),
      longVoyageBonusBp: 1500,
      supplyBp: perUnitBp(175),
      repairGoldPerPoint: 800,
      maxUpgradeLevel: 5,
      art: "galleon",
    },
    black_leviathan: {
      id: "black_leviathan",
      name: "Black Leviathan",
      blurb: "A towering first-rate ship of the line: four gun decks, black sides banded in ochre, three great masts under a cloud of canvas. Nothing afloat is bigger.",
      requires: {},
      cost: { gold: units(200), wood: 9000 },
      priceUnits: 200,
      crew: 34,
      cargo: 1000,
      durability: 420,
      lootBp: power(200, 700),
      longVoyageBonusBp: 2000,
      supplyBp: perUnitBp(200),
      repairGoldPerPoint: 900,
      maxUpgradeLevel: 5,
      art: "galleon",
    },
  },
  shipUpgradeCost: {
    base: [
      { gold: 17000, wood: 20 },
      { gold: 44000, wood: 70 },
      { gold: 132000, wood: 190 },
      { gold: 330000, wood: 420 },
      { gold: 756000, wood: 840 },
    ],
    classBp: { dinghy: 6000, xebec: 8000, sloop: 10000, war_galley: 13000, brigantine: 16000, junk: 21000, galleon: 26000, corsair_schooner: 27000, ghost_vessel: 28000, war_galleon: 30000, man_o_war: 32000, black_leviathan: 35000 },
  },
  shipUpgradeEffectBp: { hull: 1200, sails: 400, cargo: 1000, navigation: 800 },
  // Real-time voyages: 2, 6, 8, 12 and 24 hours of real world time.
  routes: {
    coastal_2h: {
      id: "coastal_2h",
      name: "Coastal Treasure Run",
      region: "The Shallows",
      durationSeconds: 2 * H,
      requires: {},
      supplies: suppliesForHours(2),
      wear: 4,
      xp: 6,
      loot: {
        wood: { min: 16, max: 46 },
      },
      relicChanceBp: 50,
      blueprintChanceBp: 0,
      hazards: [
        { id: "squall", name: "Squall", chanceBp: 800, lootKeptBp: 8000, extraWear: 4, log: "A squall tore at the rigging; some cargo went overboard." },
        { id: "empty_cove", name: "Empty cove", chanceBp: 500, lootKeptBp: 2500, extraWear: 0, log: "The cove had been picked clean long ago." },
      ],
      rationsFallbackKeptBp: 7500,
    },
    smugglers_6h: {
      id: "smugglers_6h",
      name: "Smugglers' Cove Run",
      region: "Smugglers' Coves",
      durationSeconds: 6 * H,
      requires: {},
      supplies: suppliesForHours(6),
      wear: 9,
      xp: 16,
      loot: {
        wood: { min: 48, max: 135 },
      },
      relicChanceBp: 200,
      blueprintChanceBp: 0,
      hazards: [
        { id: "patrol", name: "Navy patrol", chanceBp: 1000, lootKeptBp: 7500, extraWear: 8, log: "A navy patrol gave chase; the crew dumped part of the cargo to get away." },
        { id: "empty_cache", name: "Empty cache", chanceBp: 500, lootKeptBp: 2500, extraWear: 0, log: "Someone had emptied the smugglers' cache first." },
      ],
    },
    open_sea_8h: {
      id: "open_sea_8h",
      name: "Open Sea Expedition",
      region: "The Wide Blue",
      durationSeconds: 8 * H,
      requires: {},
      supplies: suppliesForHours(8),
      wear: 12,
      xp: 24,
      loot: {
        wood: { min: 76, max: 215 },
      },
      relicChanceBp: 500,
      blueprintChanceBp: 50,
      hazards: [
        { id: "storm", name: "Storm", chanceBp: 1400, lootKeptBp: 7000, extraWear: 15, log: "A storm battered the hull; the crew saved what they could." },
        { id: "becalmed", name: "Becalmed", chanceBp: 600, lootKeptBp: 5000, extraWear: 0, log: "Dead calm for days — the crew rowed home with half a hold." },
        { id: "empty_wreck", name: "Empty wreck", chanceBp: 500, lootKeptBp: 2500, extraWear: 0, log: "The wreck on the chart was already stripped bare." },
      ],
    },
    storm_coast_12h: {
      id: "storm_coast_12h",
      name: "Storm Coast Voyage",
      region: "The Storm Coast",
      durationSeconds: 12 * H,
      requires: { islandLevel: 2 },
      supplies: suppliesForHours(12),
      wear: 18,
      xp: 40,
      loot: {
        wood: { min: 108, max: 297 },
      },
      relicChanceBp: 1000,
      blueprintChanceBp: 150,
      hazards: [
        { id: "gale", name: "Gale", chanceBp: 1700, lootKeptBp: 6800, extraWear: 20, log: "A gale drove the ship towards the rocks; the crew saved what they could." },
        { id: "reef", name: "Hidden reef", chanceBp: 500, lootKeptBp: 5000, extraWear: 30, log: "A hidden reef holed the hull — half the hold went to the fishes." },
        { id: "empty_bay", name: "Empty bay", chanceBp: 500, lootKeptBp: 2500, extraWear: 0, log: "The rumoured treasure bay held nothing but driftwood." },
      ],
    },
    forgotten_isles_24h: {
      id: "forgotten_isles_24h",
      name: "Forgotten Isles Voyage",
      region: "The Forgotten Isles",
      durationSeconds: 24 * H,
      requires: { islandLevel: 3 },
      supplies: suppliesForHours(24),
      wear: 28,
      xp: 80,
      loot: {
        wood: { min: 133, max: 361 },
      },
      relicChanceBp: 2500,
      blueprintChanceBp: 400,
      hazards: [
        { id: "tempest", name: "Tempest", chanceBp: 2000, lootKeptBp: 6500, extraWear: 25, log: "A tempest off the Forgotten Isles cost half the sails and part of the hold." },
        { id: "kraken", name: "Kraken sighting", chanceBp: 400, lootKeptBp: 3500, extraWear: 45, log: "Something vast rose beside the ship. The crew fled with what they held." },
        { id: "empty_isle", name: "Barren isle", chanceBp: 500, lootKeptBp: 2500, extraWear: 0, log: "The isle was barren — only a few coins in a rotten chest." },
      ],
    },
  },
  tutorial: { durationSeconds: 60 },
};
