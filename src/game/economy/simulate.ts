/**
 * Headless economy simulator (balance tool, not part of the live game). Plays one island for N days with a
 * login schedule and a sensible greedy policy, using the same rules as the server (src/game/rules.ts).
 * Single player, closed economy: nothing flows between players, so results never depend on new sign-ups.
 */
import type { Amounts, BuildingId, GameConfig, RouteDef, RouteId, ShipClassId, ShipUpgradeId } from "../config/types";
import { RESOURCE_IDS, ROUTE_IDS, SHIP_CLASS_IDS, SHIP_UPGRADE_IDS } from "../config/types";
import {
  berthCapacity,
  canAfford,
  catchCap,
  catchPerHour,
  chopCap,
  chopPerHour,
  creditVoyageGold,
  emptyWallet,
  foodCapacity,
  goldCapacity,
  islandLevel,
  materialCapacity,
  marketDailyLimit,
  marketPrice,
  maxPorts,
  poolMinuteBudget,
  poolStart,
  shipPower,
  maxShipUpgradeLevel,
  meets,
  nextBuildingLevel,
  repairCost,
  resolveExpedition,
  shortfall,
  shipClassesUnlocked,
  shipPrice,
  shipStats,
  shipUpgradeCost,
  soldierCap,
  suppliesFor,
  trainPerHour,
  walletFrom,
  ZERO_UPGRADES,
  type IslandState,
  type Rng,
  type UpgradeLevels,
  type Wallet,
} from "../rules";

export type ProfileId = "daily" | "casual" | "dedicated" | "bot";

export const PROFILES: Record<ProfileId, { label: string; loginHours: number[] }> = {
  daily: { label: "Daily (1 check-in / day)", loginHours: [19] },
  casual: { label: "Casual (2 check-ins / day)", loginHours: [8, 20] },
  dedicated: { label: "Dedicated (5 check-ins / day)", loginHours: [8, 12, 16, 20, 23] },
  bot: { label: "Exploit / bot (every hour, perfect play)", loginHours: Array.from({ length: 24 }, (_, i) => i) },
};

export function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n) => Math.floor(next() * n) };
}

interface SimShip {
  cls: ShipClassId;
  up: UpgradeLevels;
  durability: number;
  /** Hour the current voyage returns (null = in harbour). */
  backAt: number | null;
  /** Soldiers aboard on the current voyage. */
  crew: number;
  /** The ship's power at sea on the current voyage. */
  power: number;
  outcome: ReturnType<typeof resolveExpedition> | null;
}

export interface Snapshot {
  day: number;
  islandLevel: number;
  ports: number;
  berths: number;
  ships: Partial<Record<ShipClassId, number>>;
  wallet: Wallet;
  earned: Wallet;
  spent: { buildings: number; ships: number; upgrades: number; supplies: number; repairs: number; market: number };
  /** Living pirate soldiers, and the crew lost / wounded on voyages so far. */
  soldiers: number;
  dead: number;
  wounded: number;
  /** Homes on the island (five free, more bought at $5 when the crews need room). */
  homes: number;
  /** Loot lost because storage was full at claim time. */
  wasted: Wallet;
  /** Voyage Gold not credited because of the daily soft cap. */
  capped: number;
  voyages: Record<RouteId, number>;
  rationVoyages: number;
  relics: number;
  blueprints: number;
  buildings: Partial<Record<BuildingId, number>>;
  /** First day each ship class was owned. */
  firstClassDay: Partial<Record<ShipClassId, number>>;
  /** First day each island level was reached. */
  firstLevelDay: Record<number, number>;
  /** "Finished": top island level and every port built (first day, if reached). */
  finishDay?: number;
  /** Finished and every building of the playable game at its top level. */
  completeDay?: number;
}

/** Buildings of the playable game. Other buildings (repair dock, tavern, lighthouse, warehouse) are not on the path. */
const PLAYABLE: BuildingId[] = ["captains_house", "shipyard", "vault", "fishery", "lumber_camp", "training_grounds"];

const HOUR = 3600;
/** A check-in lasts this long (hours): constructions that finish meanwhile are completed and the next one started. */
const SESSION_HOURS = 10 / 60;
const CLASS_ORDER: ShipClassId[] = [...SHIP_CLASS_IDS];

/** `firstShip`: the ship the player starts with; the baseline is the cheapest, the Dinghy. */
/**
 * The reward pool is taken as steady at its starting size (purchases refill what it releases) and the other players'
 * ships at sea as `networkPower` (default: the game's assumption).
 */
export function simulateIsland(cfg: GameConfig, profile: ProfileId, days: number, seed: number, snapshotDays: number[], firstShip: ShipClassId = cfg.starter.ship ?? "dinghy", networkPower = cfg.assumedNetworkPower): Snapshot[] {
  const rng = mulberry(seed);
  const logins = new Set(PROFILES[profile].loginHours);
  const island: IslandState = { buildings: { captains_house: 1, shipyard: 1, vault: 1, fishery: 1, lumber_camp: 1, training_grounds: 1 }, ports: [1], blueprints: [] };
  const wallet = walletFrom(cfg.starter.resources);
  /** Gold that didn't fit in the Vault waits aboard — never lost; it comes ashore when there is room. */
  let aboard = 0;
  /** Room for pirates: the player places every home the island level allows. */
  // homes: the five free ones at once, more bought ($5 each) when the crews need room
  let homes = cfg.decor.freeHomes;
  const crewRoom = () => soldierCap(cfg, { ...island, homes });
  // a new island builds every building's level 1 first: no Gold, a little Wood, 10 s
  for (const id of Object.keys(island.buildings) as BuildingId[]) wallet.wood -= cfg.buildings[id].levels[0]!.cost.wood ?? 0;
  const earned = emptyWallet();
  const wasted = emptyWallet();
  const spent = { buildings: 0, ships: 0, upgrades: 0, supplies: 0, repairs: 0, market: 0 };
  const voyages = Object.fromEntries(ROUTE_IDS.map((r) => [r, 0])) as Record<RouteId, number>;
  let rationVoyages = 0;
  const ships: SimShip[] = [newShip(firstShip)];
  const firstClassDay: Partial<Record<ShipClassId, number>> = { [firstShip]: 0 };
  const firstLevelDay: Record<number, number> = { 1: 0 };
  let relics = 0;
  let blueprints = 0;
  let construction = null as { id: BuildingId; port: number; doneAt: number } | null;
  let marketDay = -1;
  let marketBought = 0;
  let goldDay = -1;
  let goldToday = 0;
  let capped = 0;
  let soldiers = cfg.ships[firstShip].crew;
  let dead = 0;
  let woundedTotal = 0;
  let infirmary: { n: number; healAt: number }[] = [];
  let producedAt = 0;
  let finishDay: number | undefined;
  let completeDay: number | undefined;
  const snapshots: Snapshot[] = [];
  let now = 0;

  for (let hour = 0; hour < days * 24; hour++) {
    now = hour;
    if (construction && construction.doneAt <= hour) finishConstruction();
    barracks();
    if (logins.has(hour % 24)) {
      claim();
      unload();
      produce();
      repair();
      spend();
      unload();
      // short builds (a few minutes) finish while the player is still on the island
      for (let guard = 0; guard < 10 && construction && construction.doneAt <= hour + SESSION_HOURS; guard++) {
        finishConstruction();
        spend();
      }
      dispatch();
    }
    if (finishDay === undefined && finished()) finishDay = Math.ceil((hour + 1) / 24);
    if (finishDay !== undefined && completeDay === undefined && PLAYABLE.every((b) => (island.buildings[b] ?? 0) >= cfg.buildings[b].levels.length)) completeDay = Math.ceil((hour + 1) / 24);
    const day = (hour + 1) / 24;
    if (snapshotDays.includes(day)) snapshots.push(snapshot(day));
  }
  return snapshots;

  function finished() {
    return islandLevel(island) >= cfg.buildings.captains_house.levels.length && island.ports.length >= 1 + cfg.extraPortCosts.length;
  }

  function newShip(cls: ShipClassId): SimShip {
    return { cls, up: { ...ZERO_UPGRADES }, durability: cfg.ships[cls].durability, backAt: null, crew: 0, power: 0, outcome: null };
  }

  function pay(cost: Amounts, bucket: keyof typeof spent) {
    for (const k of RESOURCE_IDS) wallet[k] -= cost[k] ?? 0;
    spent[bucket] += cost.gold ?? 0;
  }

  function finishConstruction() {
    const c = construction!;
    if (c.id === "harbor") {
      if (c.port >= island.ports.length) island.ports.push(1);
      else island.ports[c.port]! += 1;
    } else island.buildings[c.id] = (island.buildings[c.id] ?? 0) + 1;
    if (c.id === "captains_house") firstLevelDay[islandLevel(island)] ??= Math.floor(now / 24);
    construction = null;
  }

  function unload() {
    const take = Math.min(aboard, Math.max(0, goldCapacity(cfg, island) - wallet.gold));
    aboard -= take;
    wallet.gold += take;
  }

  function claim() {
    const goldCap = goldCapacity(cfg, island);
    const matCap = materialCapacity(cfg, island);
    for (const s of ships) {
      if (s.backAt === null || s.backAt > now || !s.outcome) continue;
      const out = s.outcome;
      const day = Math.floor(now / 24);
      if (day !== goldDay) {
        goldDay = day;
        goldToday = 0;
      }
      const credited = creditVoyageGold(cfg, island, goldToday, out.loot.gold);
      capped += out.loot.gold - credited;
      goldToday += out.loot.gold;
      out.loot.gold = credited;
      for (const k of RESOURCE_IDS) {
        const cap = k === "gold" ? goldCap : k === "wood" ? matCap : foodCapacity(cfg, island);
        const add = Math.min(Math.max(0, cap - wallet[k]), out.loot[k]);
        wallet[k] += add;
        earned[k] += k === "gold" ? out.loot.gold : add;
        if (k === "gold") aboard += out.loot.gold - add;
        else wasted[k] += out.loot[k] - add;
      }
      if (out.relic) relics++;
      if (out.blueprint) {
        blueprints++;
        if (!island.blueprints!.includes("ghost_vessel")) island.blueprints!.push("ghost_vessel");
      }
      s.durability = Math.max(0, s.durability - out.wear);
      soldiers -= out.dead;
      dead += out.dead;
      woundedTotal += out.wounded;
      if (out.wounded) infirmary.push({ n: out.wounded, healAt: now + cfg.soldiers.healHours });
      s.backAt = null;
      s.outcome = null;
    }
  }

  /** Collects what the Lumber Camp felled and the Fishery caught since the last check-in (each piles up to its cap). */
  function produce() {
    const hours = now - producedAt;
    producedAt = now;
    const lines = [
      ["wood", Math.min(chopCap(cfg, island), chopPerHour(cfg, island) * hours), materialCapacity(cfg, island)],
      ["food", Math.min(catchCap(cfg, island), catchPerHour(cfg, island) * hours), foodCapacity(cfg, island)],
    ] as const;
    for (const [k, made, cap] of lines) {
      const add = Math.min(Math.max(0, cap - wallet[k]), Math.floor(made));
      wallet[k] += add;
      earned[k] += add;
    }
  }

  /** One hour at the barracks: the wounded heal, the Training Grounds trains soldiers from the Food in store. */
  function barracks() {
    infirmary = infirmary.filter((w) => w.healAt > now);
    const k = Math.max(0, Math.min(trainPerHour(cfg, island), crewRoom() - soldiers, Math.floor(wallet.food / cfg.soldiers.foodPerSoldier)));
    soldiers += k;
    wallet.food -= k * cfg.soldiers.foodPerSoldier;
  }

  function fleetCrew() {
    return ships.reduce((a, s) => a + cfg.ships[s.cls].crew, 0);
  }
  function readySoldiers() {
    return soldiers - ships.reduce((a, s) => a + (s.backAt !== null ? s.crew : 0), 0) - infirmary.reduce((a, w) => a + w.n, 0);
  }

  function repair() {
    for (const s of ships) {
      if (s.backAt !== null) continue;
      const max = shipStats(cfg, s.cls, s.up).durability;
      if (s.durability >= max * 0.6) continue;
      // repairs cost Diamonds and Wood: the simulation tracks the Wood (Diamonds are the race's)
      const cost = repairCost(cfg, island, s.cls, max - s.durability);
      if (wallet.wood >= cost.wood) {
        pay({ wood: cost.wood }, "repairs");
        s.durability = max;
      }
    }
  }

  /** Gold kept back for the next round of supplies and repairs. */
  function reserve() {
    let supplies = 0;
    let repairs = 0;
    for (const s of ships) {
      const best = bestRoute(s);
      if (best) supplies += suppliesFor(cfg, best, s.cls).gold ?? 0;
      // (repairs take no Gold)
      repairs += 0;
    }
    // Gold waiting aboard pays supplies; and never hold back more than half the Vault (it must still be raised)
    return Math.min(Math.max(0, supplies - aboard) + repairs, Math.floor(goldCapacity(cfg, island) * 0.5));
  }

  function affordable(cost: Amounts, keep = reserve()) {
    return canAfford(wallet, cost) && wallet.gold - (cost.gold ?? 0) >= keep;
  }

  function spend() {
    for (let guard = 0; guard < 30 && spendOnce(); guard++);
  }

  /**
   * Buys towards a material shortfall at the harbour market with spare Gold, within the daily limit (partial
   * buys accumulate over days). True when the shortfall is now fully covered.
   */
  function buyShortfall(cost: Amounts, keep: number): boolean {
    const day = Math.floor(now / 24);
    if (day !== marketDay) {
      marketDay = day;
      marketBought = 0;
    }
    const miss = shortfall(wallet, cost);
    if (miss.food) return false;
    let spare = wallet.gold - (cost.gold ?? 0) - keep;
    for (const k of ["wood"] as const) {
      const need = miss[k] ?? 0;
      const unit = marketPrice(cfg, k, 1);
      if (!need || unit === undefined) continue;
      const units = Math.max(0, Math.min(need, marketDailyLimit(cfg, island) - marketBought, Math.floor(spare / unit)));
      if (!units) continue;
      wallet[k] += units;
      wallet.gold -= units * unit;
      spare -= units * unit;
      spent.market += units * unit;
      marketBought += units;
    }
    return canAfford(wallet, cost);
  }

  function spendOnce(): boolean {
    const keep = reserve();
    const unlocked = shipClassesUnlocked(cfg, island).filter((c) => meets(cfg, island, cfg.ships[c].requires));
    const price = (c: ShipClassId, owned: number) => shipPrice(cfg, c, owned);
    /** The best class the Gold buys right now, keeping the reserve (plus `extra`). */
    const bestAffordable = (owned: number, extra = 0, crewFreed = 0) =>
      [...CLASS_ORDER].reverse().find((c) => unlocked.includes(c) && affordable(price(c, owned), keep + extra) && fleetCrew() - crewFreed + cfg.ships[c].crew <= crewRoom());
    const freeBerths = berthCapacity(cfg, island) - ships.length;
    // room for the next crew: buy a home ($5) when the fleet's crews plus the biggest open class's wouldn't fit
    const nextCrew = Math.max(...unlocked.map((c) => cfg.ships[c].crew));
    if (homes < cfg.decor.maxHomes && fleetCrew() + nextCrew > crewRoom() && affordable(cfg.decor.homeCost, keep)) {
      pay(cfg.decor.homeCost, "buildings");
      homes++;
      return true;
    }
    const house = nextBuildingLevel(cfg, island, "captains_house");
    const houseGold = house && meets(cfg, island, house.requires) ? (house.cost.gold ?? 0) : 0;
    // a) ships: fill a free berth with the best affordable class
    if (freeBerths > 0) {
      const pick = bestAffordable(ships.length);
      if (pick) {
        pay(price(pick, ships.length), "ships");
        ships.push(newShip(pick));
        firstClassDay[pick] ??= Math.floor(now / 24);
        return true;
      }
    } else {
      // retire the weakest idle ship for a better class — only with Gold to spare beyond the next Captain's House
      // level (progress first)
      const idle = ships.filter((s) => s.backAt === null).sort((a, b) => CLASS_ORDER.indexOf(a.cls) - CLASS_ORDER.indexOf(b.cls))[0];
      const pick = idle ? bestAffordable(ships.length - 1, houseGold, cfg.ships[idle.cls].crew) : undefined;
      if (idle && pick && CLASS_ORDER.indexOf(pick) > CLASS_ORDER.indexOf(idle.cls)) {
        const salvage = Math.floor(((cfg.ships[idle.cls].cost.gold ?? 0) * cfg.retireSalvageBp) / 10000);
        ships.splice(ships.indexOf(idle), 1);
        wallet.gold += salvage;
        pay(price(pick, ships.length), "ships");
        ships.push(newShip(pick));
        firstClassDay[pick] ??= Math.floor(now / 24);
        return true;
      }
    }
    // b) one construction at a time, by priority
    if (!construction) {
      const plan: { id: BuildingId; port: number }[] = [];
      const nextClassAt = cfg.effects.shipClassesByShipyardLevel.findIndex((cs) => cs.some((c) => !unlocked.includes(c) && c !== "ghost_vessel")) + 1;
      if (nextClassAt > 0) plan.push({ id: "shipyard", port: 0 });
      // faster training when the crews are short of pirates
      if (soldiers < fleetCrew()) plan.push({ id: "training_grounds", port: 0 });
      // a new port as soon as the island allows one (two more berths)
      if (island.ports.length < maxPorts(cfg, island)) plan.push({ id: "harbor", port: island.ports.length });
      plan.push({ id: "captains_house", port: 0 });
      plan.push({ id: "lumber_camp", port: 0 }, { id: "training_grounds", port: 0 }, { id: "fishery", port: 0 });
      if (wallet.gold > goldCapacity(cfg, island) * 0.8) plan.unshift({ id: "vault", port: 0 });
      plan.push({ id: "vault", port: 0 });
      plan.push({ id: "shipyard", port: 0 });
      for (const p of plan) {
        let def: { cost: Amounts; buildSeconds: number; requires?: Parameters<typeof meets>[2] } | undefined;
        if (p.id === "harbor" && p.port >= island.ports.length) {
          const extra = cfg.extraPortCosts[island.ports.length - 1];
          if (!extra) continue;
          def = { cost: extra.cost, buildSeconds: extra.buildSeconds, requires: extra.requires };
        } else def = nextBuildingLevel(cfg, island, p.id, p.port);
        if (!def || !meets(cfg, island, def.requires)) continue;
        // the vault must be able to hold the price
        if ((def.cost.gold ?? 0) > goldCapacity(cfg, island)) {
          const v = nextBuildingLevel(cfg, island, "vault");
          if (v && meets(cfg, island, v.requires) && affordable(v.cost, keep)) {
            pay(v.cost, "buildings");
            construction = { id: "vault", port: 0, doneAt: now + v.buildSeconds / HOUR };
            return true;
          }
          continue;
        }
        // the wood yard must be able to stack the price
        if ((def.cost.wood ?? 0) > materialCapacity(cfg, island)) {
          const l = nextBuildingLevel(cfg, island, "lumber_camp");
          if (l && meets(cfg, island, l.requires) && affordable(l.cost, keep)) {
            pay(l.cost, "buildings");
            construction = { id: "lumber_camp", port: 0, doneAt: now + l.buildSeconds / HOUR };
            return true;
          }
          continue;
        }
        if (!affordable(def.cost, keep) && !buyShortfall(def.cost, keep)) continue;
        if (!affordable(def.cost, keep)) continue;
        pay(def.cost, "buildings");
        construction = { id: p.id, port: p.port, doneAt: now + def.buildSeconds / HOUR };
        return true;
      }
    }
    // c) ship upgrades with what is left above a healthy buffer — but progress comes first: the Gold for the next
    //    Captain's House level, port or better ship (whichever is cheapest) stays in the vault
    const goals: number[] = [];
    if (houseGold) goals.push(houseGold);
    const port = cfg.extraPortCosts[island.ports.length - 1];
    if (port && island.ports.length < maxPorts(cfg, island)) goals.push(port.cost.gold ?? 0);
    const worst = [...ships].sort((a, b) => CLASS_ORDER.indexOf(a.cls) - CLASS_ORDER.indexOf(b.cls))[0];
    const better = worst ? CLASS_ORDER[CLASS_ORDER.indexOf(worst.cls) + 1] : undefined;
    if (better) goals.push(price(better, ships.length - 1).gold ?? 0);
    const saving = goals.length ? Math.min(...goals) : 0;
    const buffer = keep + Math.max(saving, Math.floor(goldCapacity(cfg, island) * 0.12));
    for (const s of [...ships].sort((a, b) => CLASS_ORDER.indexOf(b.cls) - CLASS_ORDER.indexOf(a.cls))) {
      for (const t of SHIP_UPGRADE_IDS as readonly ShipUpgradeId[]) {
        const to = s.up[t] + 1;
        if (to > maxShipUpgradeLevel(cfg, island, s.cls)) continue;
        const cost = shipUpgradeCost(cfg, s.cls, to);
        if (!cost || !affordable(cost, buffer)) continue;
        pay(cost, "upgrades");
        s.up[t] = to;
        if (t === "hull") s.durability = shipStats(cfg, s.cls, s.up).durability;
        return true;
      }
    }
    return false;
  }

  /** Hours from now until the player's first check-in at or after a voyage of `hours` comes home. */
  function waitFor(hours: number) {
    const h = Math.ceil(hours);
    for (let d = 0; d < 24; d++) if (logins.has((now + h + d) % 24)) return h + d;
    return h + 24;
  }

  /** Unlocked routes, best first: what earns the most per hour of real waiting time until the ship can be re-sent. */
  function rankedRoutes(s: SimShip): RouteDef[] {
    const scored: { r: RouteDef; score: number }[] = [];
    for (const r of Object.values(cfg.routes)) {
      if (!meets(cfg, island, r.requires)) continue;
      const hours = r.durationSeconds / HOUR;
      const wait = waitFor(hours);
      // the ship's expected share of the reward pool over the voyage (what the hazards leave), less its supplies
      const power = shipPower(cfg, s.cls, s.up);
      const kept = r.hazards.reduce((k, h) => k - (h.chanceBp * (10000 - h.lootKeptBp)) / 1e8, 1);
      const gold = (poolMinuteBudget(cfg, poolStart(cfg)) * (r.durationSeconds / 60) * power * kept) / (networkPower + power);
      const value = gold - (suppliesFor(cfg, r, s.cls).gold ?? 0) + r.relicChanceBp / 10;
      scored.push({ r, score: value / Math.max(hours, wait) });
    }
    return scored.sort((a, b) => b.score - a.score).map((x) => x.r);
  }

  function bestRoute(s: SimShip): RouteDef | null {
    return rankedRoutes(s)[0] ?? null;
  }

  function dispatch() {
    for (const s of ships) {
      if (s.backAt !== null) continue;
      const crew = cfg.ships[s.cls].crew;
      if (readySoldiers() < crew) continue; // no crew, no voyage
      const worstWear = (x: RouteDef) => x.wear + Math.max(0, ...x.hazards.map((h) => h.extraWear));
      // the best route this hull can survive and the crew can supply; else the beginner run on free rations
      // supplies the Vault can't cover come out of the Gold waiting aboard
      const purse = { ...wallet, gold: wallet.gold + aboard };
      let r = rankedRoutes(s).find((x) => s.durability > worstWear(x) && canAfford(purse, suppliesFor(cfg, x, s.cls))) ?? null;
      let rations = false;
      if (r) {
        const short = Math.max(0, (suppliesFor(cfg, r, s.cls).gold ?? 0) - wallet.gold);
        aboard -= short;
        wallet.gold += short;
        pay(suppliesFor(cfg, r, s.cls), "supplies");
      }
      else {
        r = Object.values(cfg.routes).find((x) => x.rationsFallbackKeptBp !== undefined && meets(cfg, island, x.requires) && s.durability > worstWear(x)) ?? null;
        if (!r) continue;
        rations = true;
        rationVoyages++;
      }
      const power = shipPower(cfg, s.cls, s.up);
      const atSea = ships.reduce((a, x) => a + (x.backAt !== null ? x.power : 0), 0);
      s.backAt = now + r.durationSeconds / HOUR;
      s.crew = crew;
      s.power = power;
      voyages[r.id]++;
      s.outcome = resolveExpedition(cfg, r, s.cls, s.up, rng, { rations, crew, pool: { minuteBudget: poolMinuteBudget(cfg, poolStart(cfg)), totalPower: networkPower + atSea + power } });
    }
  }

  function snapshot(day: number): Snapshot {
    const byClass: Partial<Record<ShipClassId, number>> = {};
    for (const s of ships) byClass[s.cls] = (byClass[s.cls] ?? 0) + 1;
    return {
      day,
      islandLevel: islandLevel(island),
      ports: island.ports.length,
      berths: berthCapacity(cfg, island),
      ships: byClass,
      wallet: { ...wallet },
      earned: { ...earned },
      spent: { ...spent },
      soldiers,
      dead,
      wounded: woundedTotal,
      homes,
      wasted: { ...wasted },
      capped,
      voyages: { ...voyages },
      rationVoyages,
      relics,
      blueprints,
      buildings: { ...island.buildings, harbor: Math.max(...island.ports) },
      firstClassDay: { ...firstClassDay },
      firstLevelDay: { ...firstLevelDay },
      finishDay,
      completeDay,
    };
  }
}
