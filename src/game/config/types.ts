/**
 * Shapes of the versioned game balance configuration. All amounts are integers in the smallest unit
 * (1 Gold, 1 plank of wood, 1 ration of food); durations are whole seconds; probabilities are basis points (10 000 = 100 %).
 * Gold, wood and food are off-chain play resources: non-transferable and never redeemable for money.
 */

// Only Gold, Wood and Food. Food comes from the Fishery and feeds pirate soldiers.
export const RESOURCE_IDS = ["gold", "wood", "food"] as const;
export type ResourceId = (typeof RESOURCE_IDS)[number];
export type Amounts = Partial<Record<ResourceId, number>>;

export const BUILDING_IDS = ["captains_house", "harbor", "shipyard", "vault", "fishery", "lumber_camp", "training_grounds", "marketplace", "repair_dock", "tavern", "lighthouse", "warehouse"] as const;
export type BuildingId = (typeof BUILDING_IDS)[number];

/** Cheapest first. The five in between sit halfway between their neighbours. */
export const SHIP_CLASS_IDS = ["dinghy", "xebec", "sloop", "war_galley", "brigantine", "junk", "galleon", "corsair_schooner", "ghost_vessel", "war_galleon", "man_o_war", "black_leviathan"] as const;
export type ShipClassId = (typeof SHIP_CLASS_IDS)[number];

export const SHIP_UPGRADE_IDS = ["hull", "sails", "cargo", "navigation"] as const;
export type ShipUpgradeId = (typeof SHIP_UPGRADE_IDS)[number];

/** Voyages last 2, 6, 8, 12 and 24 real hours. */
export const ROUTE_IDS = ["coastal_2h", "smugglers_6h", "open_sea_8h", "storm_coast_12h", "forgotten_isles_24h"] as const;
export type RouteId = (typeof ROUTE_IDS)[number];

/** The three kinds of pirate the Training Grounds trains: Deckhand, Able Seaman, Veteran. */
export const SOLDIER_KINDS = ["deckhand", "able", "veteran"] as const;
export type SoldierKind = (typeof SOLDIER_KINDS)[number];

export interface Requirement {
  /** Minimum island level (= Captain's House level). */
  islandLevel?: number;
  buildings?: Partial<Record<BuildingId, number>>;
}

export interface BuildingLevelDef {
  level: number;
  /** Cost to reach this level (level 1 = cost to construct). */
  cost: Amounts;
  buildSeconds: number;
  requires?: Requirement;
}

export interface BuildingDef {
  id: BuildingId;
  name: string;
  role: string;
  /** Built on every new island from the start (none are: the player builds every building's level 1). */
  starter: boolean;
  /** In the first playable slice (others are shown as locked plots). */
  inSlice: boolean;
  levels: BuildingLevelDef[];
}

export interface ShipClassDef {
  id: ShipClassId;
  name: string;
  blurb: string;
  requires: Requirement & { blueprint?: string };
  /** Price in Gold (and Wood). */
  cost: Amounts;
  /** The price in price units (`goldPerPriceUnit` Gold each): the ship's power and supplies follow it. */
  priceUnits: number;
  /** Pirate soldiers needed aboard to sail. */
  crew: number;
  /** Material units the hold can bring back per voyage (before cargo upgrades). */
  cargo: number;
  durability: number;
  /** Multiplier on route loot (Gold and materials), in basis points. */
  lootBp: number;
  /** Extra loot on 24 h voyages, in basis points of the base roll. */
  longVoyageBonusBp: number;
  /** Multiplier on route supply costs, in basis points. */
  supplyBp: number;
  /** Gold per durability point repaired. */
  repairGoldPerPoint: number;
  /** Max upgrade level per track (also capped by the shipyard level). */
  maxUpgradeLevel: number;
  /** Visual size class for the art pipeline. */
  art: "dinghy" | "sloop" | "brigantine" | "galleon" | "ghost";
}

export interface LootRange {
  min: number;
  max: number;
  /** Chance that this line drops at all (default 100 %). */
  chanceBp?: number;
}

export interface HazardDef {
  id: string;
  name: string;
  chanceBp: number;
  /** Loot kept, in basis points. */
  lootKeptBp: number;
  /** Extra durability lost. */
  extraWear: number;
  log: string;
}

export interface RouteDef {
  id: RouteId;
  name: string;
  region: string;
  durationSeconds: number;
  requires: Requirement;
  supplies: Amounts;
  /** Base durability lost on every voyage of this route. */
  wear: number;
  xp: number;
  loot: Partial<Record<ResourceId, LootRange>>;
  /** Chance of a collectible relic / a rare blueprint (basis points). */
  relicChanceBp: number;
  blueprintChanceBp: number;
  hazards: HazardDef[];
  /**
   * Anti-soft-lock: when the player cannot pay the supplies, the harbour master fronts basic rations — the
   * voyage costs nothing and this share of the loot is kept. Only on the beginner route.
   */
  rationsFallbackKeptBp?: number;
}

export interface GameConfig {
  version: number;
  /**
   * Reward pool: it starts with `start` Gold; every day `dailyReleaseBp` of what it holds is paid out, minute by minute,
   * to the ships at sea, shared by ship power. Every purchase is split into the pool (from the next day), a burn and the
   * treasury. Nothing is promised: a ship's Gold depends on the pool and on everyone's fleets.
   */
  rewardPool: { start: number; dailyReleaseBp: number; purchaseSplitBp: { pool: number; burn: number; treasury: number } };
  /**
   * Withdrawing Gold to a Stellar account costs a flat `bp` of the amount (0: no fee) — the same for every amount and
   * every withdrawal. Any fee goes to `to`.
   */
  claimTax: { bp: number; to: "pool" | "burn" | "treasury" };
  /**
   * For estimates: the pool is taken as steady — purchases refill what it releases — and the other players' ships at
   * sea as adding up to this much power (a Dinghy has about 1).
   */
  assumedNetworkPower: number;
  /** Moving a building to another spot on the island; decorations move free. */
  moveCost: Amounts;
  /**
   * Homes and decorations: the first `freeHomes` homes are free, every further home costs
   * `homeCost` (at most `maxHomes`); one well and one watchtower, free.
   */
  decor: { freeHomes: number; homeCost: Amounts; maxHomes: number; wells: number; watchtowers: number };
  /** Gold per price unit: building, port and ship prices are written in these units. */
  goldPerPriceUnit: number;
  /**
   * The weekly race: every `goldPerDiamond` Gold brought home (voyages, Sea Battle chests) also earns a Diamond.
   * Diamonds count for the week they were earned in — weeks of `weekDays` from `start`.
   */
  season: { start: string; weekDays: number; weeks: number; goldPerDiamond: number };
  /** Time the Shipyard takes to build an ordered ship (the first ship arrives at once). */
  shipBuildSeconds: number;
  /** `ship: null` — no free ship: on first opening the game the player picks and buys their first ship. */
  starter: { resources: Amounts; ship: ShipClassId | null };
  buildings: Record<BuildingId, BuildingDef>;
  /** Effects by building level (index 0 = level 1). */
  effects: {
    /** Every port berths this many ships (ports have no upgrade levels). */
    berthsPerPort: number;
    maxPortsByIslandLevel: number[];
    shipClassesByShipyardLevel: ShipClassId[][];
    goldCapacityByVaultLevel: number[];
    relicSlotsByVaultLevel: number[];
    /** Wood capacity; index 0 = no warehouse. */
    materialCapacityByWarehouseLevel: number[];
    /** Wood the Lumber Camp's yard can stack, by Lumber Camp level (the island stores whichever is larger). */
    woodCapacityByLumberLevel: number[];
    repairCostBpByRepairDockLevel: number[];
    /** Food the Fishery's boats bring in per game hour, by Fishery level. */
    catchPerHourByFisheryLevel: number[];
    /** Uncollected catch keeps piling up for at most this many hours. */
    catchCapHours: number;
    /** Food the island can store, by Fishery level. */
    foodCapacityByFisheryLevel: number[];
    /** Wood the Lumber Camp's woodcutters fell per game hour, by Lumber Camp level. */
    chopPerHourByLumberLevel: number[];
    /** Uncollected wood keeps piling up for at most this many hours. */
    chopCapHours: number;
  };
  /**
   * Pirate soldiers: every ship needs its crew of soldiers to sail. The Training Grounds trains them
   * over time — each new soldier eats `foodPerSoldier` Food from the store — up to its barracks capacity. Voyages cost
   * a few lives and wounds (chances per crew member, in basis points); the wounded are back after `healHours`.
   */
  soldiers: {
    foodPerSoldier: number;
    trainPerHourByTrainingLevel: number[];
    /**
     * Room for pirates: every home on the island houses `perHome` (the first ship's crew comes
     * with it). The Training Grounds' level sets how fast recruits are trained.
     */
    perHome: number;
    deathBp: number;
    hazardDeathBp: number;
    woundBp: number;
    hazardWoundBp: number;
    healHours: number;
    /**
     * The kinds of pirate: each trained directly at the Training Grounds from `trainingLevel` on, for
     * `foodX` times the Food and `timeX` times the time of a Deckhand. They are only stronger in the Sea Battle
     * (`battle`, 0 … 1: faster guns, quicker boarding, fewer hands lost to grapeshot), and the stronger they are the
     * harder they die: a voyage's death and wound chances are scaled by `casualtyBp`.
     */
    kinds: Record<SoldierKind, { name: string; plural: string; trainingLevel: number; foodX: number; timeX: number; casualtyBp: number; battle: number }>;
  };
  /**
   * Harbour market (NPC only — no player trading): buy building materials with Gold at a deliberately poor
   * rate, up to a daily limit that grows with the island level. A Gold sink that prevents material dead-ends.
   */
  market: { goldPerUnit: Partial<Record<"wood" | "food", number>>; dailyUnitsPerIslandLevel: number };
  /**
   * Soft daily cap on voyage Gold (UTC day, by island level, index 0 = level 1): Gold claimed above it is kept
   * at `aboveCapKeptBp`. Keeps always-online automation from out-earning normal play by an unbounded factor.
   */
  dailyGoldSoftCap: { byIslandLevel: number[]; aboveCapKeptBp: number };
  /** Each ship owned beyond `freeShips` makes the next ship this much more expensive (basis points). */
  fleetSurcharge: { freeShips: number; perShipBp: number };
  /** Gold returned when a ship is retired to free its berth, in basis points of its Gold price. */
  retireSalvageBp: number;
  /** Cost and build time of the n-th additional port (index 0 = second port). */
  extraPortCosts: { cost: Amounts; requires: Requirement; buildSeconds: number }[];
  ships: Record<ShipClassId, ShipClassDef>;
  /** Cost of upgrade level n (index 0 = level 1) for a ship class, before the class multiplier. */
  shipUpgradeCost: { base: Amounts[]; classBp: Record<ShipClassId, number> };
  /** Effect per upgrade level, in basis points. */
  shipUpgradeEffectBp: Record<ShipUpgradeId, number>;
  routes: Record<RouteId, RouteDef>;
  /** A captain's very first voyage comes home after this many seconds, whatever its route, so a new player sees one through. */
  tutorial: { durationSeconds: number };
}
