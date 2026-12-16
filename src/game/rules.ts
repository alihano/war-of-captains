/**
 * Pure game rules on top of a versioned GameConfig. No I/O, no clocks, no randomness source of its own:
 * the server (and the economy simulator) pass state and an RNG in, and persist what comes out.
 */
import type { Amounts, BuildingId, GameConfig, HazardDef, ResourceId, RouteDef, ShipClassId, ShipUpgradeId, SoldierKind } from "./config/types";
import { RESOURCE_IDS } from "./config/types";

export type Wallet = Record<ResourceId, number>;
export type UpgradeLevels = Record<ShipUpgradeId, number>;

export const ZERO_UPGRADES: UpgradeLevels = { hull: 0, sails: 0, cargo: 0, navigation: 0 };

export function emptyWallet(): Wallet {
  return { gold: 0, wood: 0, food: 0 };
}

export function walletFrom(a: Amounts): Wallet {
  const w = emptyWallet();
  for (const k of RESOURCE_IDS) w[k] = a[k] ?? 0;
  return w;
}

export function canAfford(w: Wallet, cost: Amounts) {
  return RESOURCE_IDS.every((k) => w[k] >= (cost[k] ?? 0));
}

/** What is still missing to pay `cost` (empty when affordable). */
export function shortfall(w: Wallet, cost: Amounts): Amounts {
  const out: Amounts = {};
  for (const k of RESOURCE_IDS) {
    const miss = (cost[k] ?? 0) - w[k];
    if (miss > 0) out[k] = miss;
  }
  return out;
}

export function scaleAmounts(a: Amounts, bp: number): Amounts {
  const out: Amounts = {};
  for (const k of RESOURCE_IDS) if (a[k]) out[k] = Math.ceil((a[k]! * bp) / 10000);
  return out;
}

// ---------------------------------------------------------------------------------------------
// island & buildings
// ---------------------------------------------------------------------------------------------

export interface IslandState {
  buildings: Partial<Record<BuildingId, number>>;
  /** Level of each port (harbor) in build order; index 0 is the starter harbor. */
  ports: number[];
  blueprints?: string[];
  /** Homes on the island: each houses `soldiers.perHome` pirates. */
  homes?: number;
}

export const islandLevel = (s: IslandState) => s.buildings.captains_house ?? 1;

export function meets(cfg: GameConfig, s: IslandState, req: { islandLevel?: number; buildings?: Partial<Record<BuildingId, number>>; blueprint?: string } | undefined) {
  if (!req) return true;
  if (req.islandLevel && islandLevel(s) < req.islandLevel) return false;
  for (const [id, lvl] of Object.entries(req.buildings ?? {})) {
    const have = id === "harbor" ? Math.max(0, ...s.ports) : (s.buildings[id as BuildingId] ?? 0);
    if (have < (lvl ?? 0)) return false;
  }
  if (req.blueprint && !(s.blueprints ?? []).includes(req.blueprint)) return false;
  void cfg;
  return true;
}

export function berthCapacity(cfg: GameConfig, s: IslandState) {
  return s.ports.length * cfg.effects.berthsPerPort;
}

export function maxPorts(cfg: GameConfig, s: IslandState) {
  const t = cfg.effects.maxPortsByIslandLevel;
  return t[Math.min(t.length, islandLevel(s)) - 1] ?? 1;
}

/** Gold the island can hold. Before the Treasure Vault is built, the harbour master's strongbox holds as much as level 1. */
export function goldCapacity(cfg: GameConfig, s: IslandState) {
  const t = cfg.effects.goldCapacityByVaultLevel;
  return t[Math.max(1, Math.min(t.length, s.buildings.vault ?? 1)) - 1]!;
}

export function materialCapacity(cfg: GameConfig, s: IslandState) {
  return Math.max(cfg.effects.materialCapacityByWarehouseLevel[s.buildings.warehouse ?? 0]!, byLevel(cfg.effects.woodCapacityByLumberLevel, s.buildings.lumber_camp ?? 1));
}

const byLevel = (t: number[], level: number) => t[Math.max(0, Math.min(t.length, level) - 1)]!;
/** What a building turns out at its level — nothing while it is not built yet (level 0). */
const output = (t: number[], level: number) => (level < 1 ? 0 : byLevel(t, level));

/** Food landed per game hour by the Fishery. */
export const catchPerHour = (cfg: GameConfig, s: IslandState) => output(cfg.effects.catchPerHourByFisheryLevel, s.buildings.fishery ?? 1);
/** Most uncollected catch that can pile up. */
export const catchCap = (cfg: GameConfig, s: IslandState) => catchPerHour(cfg, s) * cfg.effects.catchCapHours;
export const foodCapacity = (cfg: GameConfig, s: IslandState) => byLevel(cfg.effects.foodCapacityByFisheryLevel, s.buildings.fishery ?? 1);
/** Room for pirates: every home houses `perHome`. */
export const soldierCap = (cfg: GameConfig, s: IslandState) => cfg.soldiers.perHome * (s.homes ?? 0);
/** Soldiers the Training Grounds trains per hour (each eats `foodPerSoldier` Food). */
export const trainPerHour = (cfg: GameConfig, s: IslandState) => output(cfg.soldiers.trainPerHourByTrainingLevel, s.buildings.training_grounds ?? 1);
/** Wood felled per game hour by the Lumber Camp. */
export const chopPerHour = (cfg: GameConfig, s: IslandState) => output(cfg.effects.chopPerHourByLumberLevel, s.buildings.lumber_camp ?? 1);
/** Most uncollected wood that can pile up at the camp. */
export const chopCap = (cfg: GameConfig, s: IslandState) => chopPerHour(cfg, s) * cfg.effects.chopCapHours;

/** Next level definition for a building (undefined when maxed). Harbor upgrades take a port index. */
export function nextBuildingLevel(cfg: GameConfig, s: IslandState, id: BuildingId, portIndex = 0) {
  const current = id === "harbor" ? (s.ports[portIndex] ?? 0) : (s.buildings[id] ?? 0);
  return cfg.buildings[id].levels[current];
}

export function shipClassesUnlocked(cfg: GameConfig, s: IslandState): ShipClassId[] {
  const t = cfg.effects.shipClassesByShipyardLevel;
  return t[Math.min(t.length, s.buildings.shipyard ?? 1) - 1] ?? [];
}

/** Gold price of buying `units` of a material at the harbour market (undefined if not sold). */
export function marketPrice(cfg: GameConfig, k: ResourceId, units: number) {
  const p = cfg.market.goldPerUnit[k as "wood" | "food"];
  return p === undefined ? undefined : p * units;
}

export function dailyGoldSoftCap(cfg: GameConfig, s: IslandState) {
  const t = cfg.dailyGoldSoftCap.byIslandLevel;
  return t[Math.max(1, Math.min(t.length, islandLevel(s))) - 1]!;
}

/** Voyage Gold actually credited, given how much voyage Gold was already claimed today (UTC). */
export function creditVoyageGold(cfg: GameConfig, s: IslandState, claimedToday: number, gold: number) {
  const cap = dailyGoldSoftCap(cfg, s);
  const under = Math.max(0, Math.min(gold, cap - claimedToday));
  const over = gold - under;
  return under + Math.floor((over * cfg.dailyGoldSoftCap.aboveCapKeptBp) / 10000);
}

/** Price of the next ship of a class, including the fleet-size surcharge. */
export function shipPrice(cfg: GameConfig, cls: ShipClassId, shipsOwned: number): Amounts {
  const extra = Math.max(0, shipsOwned + 1 - cfg.fleetSurcharge.freeShips);
  return scaleAmounts(cfg.ships[cls].cost, 10000 + extra * cfg.fleetSurcharge.perShipBp);
}

export function marketDailyLimit(cfg: GameConfig, s: IslandState) {
  return cfg.market.dailyUnitsPerIslandLevel * islandLevel(s);
}

// ---------------------------------------------------------------------------------------------
// ships
// ---------------------------------------------------------------------------------------------

export interface ShipStatsView {
  cargo: number;
  durability: number;
  lootBp: number;
  hazardBp: number;
  supplyBp: number;
}

export function shipStats(cfg: GameConfig, cls: ShipClassId, up: UpgradeLevels): ShipStatsView {
  const c = cfg.ships[cls];
  const e = cfg.shipUpgradeEffectBp;
  return {
    cargo: Math.floor((c.cargo * (10000 + up.cargo * e.cargo)) / 10000),
    durability: Math.floor((c.durability * (10000 + up.hull * e.hull)) / 10000),
    lootBp: Math.floor((c.lootBp * (10000 + up.sails * e.sails)) / 10000),
    hazardBp: Math.max(0, 10000 - up.navigation * e.navigation),
    supplyBp: c.supplyBp,
  };
}

export function shipUpgradeCost(cfg: GameConfig, cls: ShipClassId, toLevel: number): Amounts | undefined {
  const base = cfg.shipUpgradeCost.base[toLevel - 1];
  return base ? scaleAmounts(base, cfg.shipUpgradeCost.classBp[cls]) : undefined;
}

export function maxShipUpgradeLevel(cfg: GameConfig, s: IslandState, cls: ShipClassId) {
  return Math.min(cfg.ships[cls].maxUpgradeLevel, s.buildings.shipyard ?? 1);
}

export function suppliesFor(cfg: GameConfig, route: RouteDef, cls: ShipClassId): Amounts {
  return scaleAmounts(route.supplies, cfg.ships[cls].supplyBp);
}

/**
 * What a ship's repairs cost: Diamonds by her
 * class's rate (one per 1,000 of the old Gold rate a hull point) and Wood (0.3 a point), both less with a Repair Dock.
 */
export function repairCost(cfg: GameConfig, s: IslandState, cls: ShipClassId, missing: number) {
  const bp = cfg.effects.repairCostBpByRepairDockLevel[s.buildings.repair_dock ?? 0]!;
  if (missing <= 0) return { diamonds: 0, wood: 0 };
  return {
    //
    diamonds: Math.ceil((missing * cfg.ships[cls].repairGoldPerPoint * bp) / 10000 / 1000),
    wood: Math.ceil((missing * 0.3 * bp) / 10000),
  };
}

// ---------------------------------------------------------------------------------------------
// expedition resolution
// ---------------------------------------------------------------------------------------------

/** Uniform integers from a seeded or cryptographic source. */
export interface Rng {
  /** 0 … n-1 */
  int(n: number): number;
}

export interface ExpeditionOptions {
  /** Departed on the harbour master's free rations (beginner route only): loot is reduced. */
  rations?: boolean;
  /** Soldiers aboard (the ship's crew): each may be wounded or killed. */
  crew?: number;
  /** How many of the crew are Able Seamen and Veterans (the rest Deckhands): they are harder to kill. */
  crewMix?: { able: number; veteran: number };
  /**
   * The ship's share of the reward pool while it is at sea: the pool's minute budget and the power of all ships at
   * sea (this one included). Without it a voyage brings no Gold.
   */
  pool?: { minuteBudget: number; totalPower: number };
}

/** The reward pool at the start, in Gold. */
export const poolStart = (cfg: GameConfig) => cfg.rewardPool.start;

/** Gold the pool pays out per minute to all ships at sea: `dailyReleaseBp` of the pool a day, over 1 440 minutes. */
export const poolMinuteBudget = (cfg: GameConfig, pool: number) => (pool * cfg.rewardPool.dailyReleaseBp) / 10000 / 1440;

/** A ship's power at sea — its share of the reward pool — with refits (a Dinghy has 1; the same on every route). */
export function shipPower(cfg: GameConfig, cls: ShipClassId, up: UpgradeLevels) {
  return shipStats(cfg, cls, up).lootBp / 10000;
}

/** How a purchase's Gold is split: into the reward pool (from the next day), burned, and to the treasury. */
export function splitPurchase(cfg: GameConfig, gold: number) {
  const b = cfg.rewardPool.purchaseSplitBp;
  const pool = Math.floor((gold * b.pool) / 10000);
  const burn = Math.floor((gold * b.burn) / 10000);
  return { pool, burn, treasury: gold - pool - burn };
}

/** Withdrawing `gold` to a Stellar account: the flat fee (the same rate for every withdrawal) and what arrives. */
export function claimTax(cfg: GameConfig, gold: number) {
  const fee = Math.floor((gold * cfg.claimTax.bp) / 10000);
  return { fee, received: gold - fee };
}

export interface ExpeditionOutcome {
  hazard: Pick<HazardDef, "id" | "name" | "log"> | null;
  loot: Wallet;
  relic: boolean;
  blueprint: boolean;
  wear: number;
  xp: number;
  /** Materials dropped because the hold was full. */
  overflow: number;
  /** Crew lost and wounded on this voyage. */
  dead: number;
  wounded: number;
  /** The same by kind (absent on voyages from before the kinds). */
  deadBy?: Record<SoldierKind, number>;
  woundedBy?: Record<SoldierKind, number>;
}

/**
 * Resolves one voyage. Called once, at authoritative resolution time, with the config version the voyage
 * started under. Draw order is fixed so a stored seed replays to the same outcome.
 */
export function resolveExpedition(cfg: GameConfig, route: RouteDef, cls: ShipClassId, up: UpgradeLevels, rng: Rng, opts: ExpeditionOptions = {}): ExpeditionOutcome {
  const stats = shipStats(cfg, cls, up);
  // 1. hazard (navigation scales every hazard's chance down)
  let hazard: HazardDef | null = null;
  const roll = rng.int(10000);
  let acc = 0;
  for (const h of route.hazards) {
    acc += Math.floor((h.chanceBp * stats.hazardBp) / 10000);
    if (roll < acc) {
      hazard = h;
      break;
    }
  }
  const rationsBp = opts.rations ? (route.rationsFallbackKeptBp ?? 10000) : 10000;
  const hazardKeptBp = hazard ? hazard.lootKeptBp : 10000;
  const keptBp = Math.floor((hazardKeptBp * rationsBp) / 10000);
  const longBp = route.durationSeconds >= 24 * 3600 ? cfg.ships[cls].longVoyageBonusBp : 0;
  const scaleBp = Math.floor((stats.lootBp * (10000 + longBp)) / 10000);

  // 2. loot lines in a fixed order
  const loot = emptyWallet();
  for (const k of RESOURCE_IDS) {
    const line = route.loot[k];
    if (!line) continue;
    const drops = line.chanceBp === undefined || rng.int(10000) < line.chanceBp;
    const base = line.min + rng.int(line.max - line.min + 1);
    if (!drops) continue;
    const scaled = Math.floor((base * scaleBp) / 10000);
    loot[k] = Math.floor((scaled * keptBp) / 10000);
  }
  // the reward pool: the ship's share of every minute's budget while it is at sea (hazards and rations keep less)
  if (opts.pool && opts.pool.totalPower > 0) {
    const minutes = route.durationSeconds / 60;
    const share = shipPower(cfg, cls, up) / opts.pool.totalPower;
    loot.gold = Math.floor((opts.pool.minuteBudget * minutes * share * keptBp) / 10000);
  }
  // 3. the hold caps bulk cargo (wood)
  let overflow = 0;
  if (loot.wood > stats.cargo) {
    overflow = loot.wood - stats.cargo;
    loot.wood = stats.cargo;
  }
  // 4. rare finds
  const relic = rng.int(10000) < route.relicChanceBp && keptBp >= 5000;
  const blueprint = rng.int(10000) < route.blueprintChanceBp && keptBp >= 5000;
  // 5. casualties among the crew (rolled last so loot rolls stay the same)
  //
  let dead = 0;
  let wounded = 0;
  const so = cfg.soldiers;
  const deadBy: Record<SoldierKind, number> = { deckhand: 0, able: 0, veteran: 0 };
  const woundedBy: Record<SoldierKind, number> = { deckhand: 0, able: 0, veteran: 0 };
  const crew = opts.crew ?? 0;
  const vets = Math.min(crew, opts.crewMix?.veteran ?? 0);
  const ables = Math.min(crew - vets, opts.crewMix?.able ?? 0);
  for (let i = 0; i < crew; i++) {
    const kind: SoldierKind = i < vets ? "veteran" : i < vets + ables ? "able" : "deckhand";
    const scale = so.kinds?.[kind]?.casualtyBp ?? 10000;
    if (rng.int(10000) < ((hazard ? so.hazardDeathBp : so.deathBp) * scale) / 10000) {
      dead++;
      deadBy[kind]++;
    } else if (rng.int(10000) < ((hazard ? so.hazardWoundBp : so.woundBp) * scale) / 10000) {
      wounded++;
      woundedBy[kind]++;
    }
  }

  return {
    hazard: hazard ? { id: hazard.id, name: hazard.name, log: hazard.log } : null,
    loot,
    relic,
    blueprint,
    wear: route.wear + (hazard?.extraWear ?? 0),
    xp: route.xp,
    overflow,
    dead,
    wounded,
    deadBy,
    woundedBy,
  };
}

/** Expected Gold per voyage before hazards/caps (for UI ranges and balance docs). */
export function lootRange(cfg: GameConfig, route: RouteDef, cls: ShipClassId, up: UpgradeLevels, k: ResourceId) {
  const line = route.loot[k];
  if (!line) return null;
  const stats = shipStats(cfg, cls, up);
  const longBp = route.durationSeconds >= 24 * 3600 ? cfg.ships[cls].longVoyageBonusBp : 0;
  const scaleBp = Math.floor((stats.lootBp * (10000 + longBp)) / 10000);
  return { min: Math.floor((line.min * scaleBp) / 10000), max: Math.floor((line.max * scaleBp) / 10000), chanceBp: line.chanceBp ?? 10000 };
}
