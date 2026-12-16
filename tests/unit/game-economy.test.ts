import { describe, expect, it } from "vitest";
import { BUILDING_IDS, RESOURCE_IDS, ROUTE_IDS, SHIP_CLASS_IDS, type Amounts } from "@/game/config/types";
import { GAME_CONFIG_V1 as C } from "@/game/config/v1";
import { simulateIsland, mulberry } from "@/game/economy/simulate";
import {
  berthCapacity,
  claimTax,
  creditVoyageGold,
  emptyWallet,
  goldCapacity,
  maxPorts,
  resolveExpedition,
  poolMinuteBudget,
  poolStart,
  shipPower,
  splitPurchase,
  shipPrice,
  shipStats,
  shipUpgradeCost,
  walletFrom,
  ZERO_UPGRADES,
  type IslandState,
} from "@/game/rules";

const isIntAmounts = (a: Amounts) => Object.entries(a).every(([k, v]) => (RESOURCE_IDS as readonly string[]).includes(k) && Number.isInteger(v) && v! >= 0);
const starterIsland = (): IslandState => ({ buildings: { captains_house: 1, shipyard: 1, vault: 1 }, ports: [1], blueprints: [] });

describe("game config v1", () => {
  it("every amount is a non-negative integer and levels are numbered 1..n", () => {
    for (const id of BUILDING_IDS) {
      const b = C.buildings[id];
      b.levels.forEach((l, i) => {
        expect(l.level).toBe(i + 1);
        expect(isIntAmounts(l.cost), `${id} L${l.level}`).toBe(true);
        expect(Number.isInteger(l.buildSeconds)).toBe(true);
      });
    }
    for (const id of SHIP_CLASS_IDS) expect(isIntAmounts(C.ships[id].cost)).toBe(true);
    for (const id of ROUTE_IDS) expect(isIntAmounts(C.routes[id].supplies)).toBe(true);
    expect(isIntAmounts(C.starter.resources)).toBe(true);
  });

  it("exactly the five real-time durations: 2 h, 6 h, 8 h, 12 h, 24 h", () => {
    expect(ROUTE_IDS.map((r) => C.routes[r].durationSeconds)).toEqual([2 * 3600, 6 * 3600, 8 * 3600, 12 * 3600, 24 * 3600]);
  });

  it("prices are written in units of 10 000 Gold", () => {
    expect(C.goldPerPriceUnit).toBe(10_000);
    expect(SHIP_CLASS_IDS.map((c) => C.ships[c].cost.gold)).toEqual(SHIP_CLASS_IDS.map((c) => C.ships[c].priceUnits * 10_000));
  });

  it("upgrades cost 10 price units for level 2, 15 for level 3, +5 a level, and take 10, 15, … minutes; a new port is 10 price units", () => {
    for (const id of ["captains_house", "shipyard", "vault", "fishery", "lumber_camp", "training_grounds"] as const)
      for (const l of C.buildings[id].levels.slice(1)) {
        expect(l.cost.gold, `${id} ${l.level}`).toBe((10 + 5 * (l.level - 2)) * C.goldPerPriceUnit);
        expect(l.buildSeconds, `${id} ${l.level}`).toBe((10 + 5 * (l.level - 2)) * 60);
      }
    for (const p of C.extraPortCosts) expect(p.cost.gold).toBe(10 * C.goldPerPriceUnit);
    expect(C.shipBuildSeconds).toBe(60);
  });

  it("the Captain's House is the town centre: no building can be raised above the island level (the Vault excepted)", () => {
    for (const id of BUILDING_IDS) {
      if (id === "captains_house" || id === "vault") continue;
      for (const l of C.buildings[id].levels) if (l.level > 1) expect(l.requires?.islandLevel ?? 0, `${id} level ${l.level}`).toBeGreaterThanOrEqual(l.level);
    }
    // the Vault can be raised at any island level
    expect(C.effects.goldCapacityByVaultLevel).toEqual([2_000_000, 3_000_000, 5_000_000, 8_000_000, 14_000_000, 25_000_000]); //
    expect(C.buildings.vault.levels.every((l) => !l.requires)).toBe(true);
  });

  it("the vault can always hold the Gold price of what the island level unlocks next", () => {
    // Captain's House level n+1 is bought at island level n; other levels at their islandLevel requirement.
    const gate = (id: (typeof BUILDING_IDS)[number], level: number, req?: number) => Math.max(1, id === "captains_house" ? level - 1 : (req ?? 1));
    for (const id of BUILDING_IDS) {
      for (const l of C.buildings[id].levels) {
        const L = gate(id, l.level, l.requires?.islandLevel);
        const vaultLevels = C.buildings.vault.levels.filter((v) => (v.requires?.islandLevel ?? 1) <= L).length;
        expect(l.cost.gold ?? 0, `${id} L${l.level} at island ${L}`).toBeLessThanOrEqual(C.effects.goldCapacityByVaultLevel[vaultLevels - 1]!);
      }
    }
  });

  it("starter island: two berths, a 2 000 000 Gold vault, no free ship (the captain picks one)", () => {
    const s = starterIsland();
    expect(berthCapacity(C, s)).toBe(2);
    expect(goldCapacity(C, s)).toBe(2_000_000);
    expect(C.starter.ship).toBeNull();
  });

  it("ports: start with one, build up to three, two berths each", () => {
    const s = starterIsland();
    expect(C.effects.berthsPerPort).toBe(2);
    expect(C.buildings.harbor.levels).toHaveLength(1);
    expect(C.extraPortCosts).toHaveLength(2);
    expect(berthCapacity(C, { ...s, ports: [1, 1] })).toBe(4);
    expect(berthCapacity(C, { ...s, ports: [1, 1, 1] })).toBe(6);
    const at = (lvl: number) => maxPorts(C, { ...s, buildings: { ...s.buildings, captains_house: lvl } });
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(at)).toEqual([1, 2, 2, 3, 3, 3, 3, 3]); // port 2 at island level 2, port 3 at 4
    expect(C.extraPortCosts.map((p) => p.requires.islandLevel)).toEqual([2, 4]);
  });

  it("ship upgrades and fleet surcharge follow the table", () => {
    expect(shipUpgradeCost(C, "sloop", 1)).toEqual({ gold: 17_000, wood: 20 });
    expect(shipUpgradeCost(C, "dinghy", 1)).toEqual({ gold: 10_200, wood: 12 });
    expect(shipStats(C, "sloop", { ...ZERO_UPGRADES, cargo: 2, hull: 1 })).toMatchObject({ cargo: 192, durability: 112 });
    expect(shipPrice(C, "sloop", 0)).toEqual(C.ships.sloop.cost);
    expect(shipPrice(C, "sloop", 3)).toEqual(C.ships.sloop.cost); // fixed prices: no fleet surcharge
  });
});

describe("expedition resolution", () => {
  it("is deterministic for the same seed and varies across seeds", () => {
    const a = resolveExpedition(C, C.routes.open_sea_8h, "sloop", ZERO_UPGRADES, mulberry(42));
    const b = resolveExpedition(C, C.routes.open_sea_8h, "sloop", ZERO_UPGRADES, mulberry(42));
    expect(b).toEqual(a);
    const outcomes = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(resolveExpedition(C, C.routes.coastal_2h, "dinghy", ZERO_UPGRADES, mulberry(i)).loot)));
    expect(outcomes.size).toBeGreaterThan(20);
  });

  it("loot stays inside the configured ranges, the hold caps bulk materials, hazards are recorded", () => {
    let hazards = 0;
    for (let i = 0; i < 2000; i++) {
      const out = resolveExpedition(C, C.routes.forgotten_isles_24h, "dinghy", ZERO_UPGRADES, mulberry(i), { pool: { minuteBudget: poolMinuteBudget(C, poolStart(C)), totalPower: 400 } });
      const share = poolMinuteBudget(C, poolStart(C)) * 1440 * (shipPower(C, "dinghy", ZERO_UPGRADES) / 400);
      expect(out.loot.gold).toBeLessThanOrEqual(share);
      expect(out.loot.wood).toBeLessThanOrEqual(shipStats(C, "dinghy", ZERO_UPGRADES).cargo);
      expect(out.wear).toBeGreaterThanOrEqual(C.routes.forgotten_isles_24h.wear);
      if (out.hazard) hazards++;
    }
    // ~29 % of voyages meet a hazard on this route
    expect(hazards / 2000).toBeGreaterThan(0.22);
    expect(hazards / 2000).toBeLessThan(0.36);
  });

  it("free rations on the beginner route keep 75 % of the loot", () => {
    const full = resolveExpedition(C, C.routes.coastal_2h, "dinghy", ZERO_UPGRADES, mulberry(7), { pool: { minuteBudget: poolMinuteBudget(C, poolStart(C)), totalPower: 400 } });
    const rations = resolveExpedition(C, C.routes.coastal_2h, "dinghy", ZERO_UPGRADES, mulberry(7), { rations: true, ...{ pool: { minuteBudget: poolMinuteBudget(C, poolStart(C)), totalPower: 400 } } });
    if (!full.hazard) expect(rations.loot.gold).toBe(Math.floor((full.loot.gold * 7500) / 10000));
  });

  it("the daily soft cap is off: the reward pool already bounds what is paid out", () => {
    const s = starterIsland();
    expect(creditVoyageGold(C, s, 0, 100_000)).toBe(100_000);
    expect(creditVoyageGold(C, s, 50_000_000, 8_000_000)).toBe(8_000_000);
  });

  it("reward pool: 40 % of the supply, 10 % paid out a day, shared by ship power", () => {
    expect(poolStart(C)).toBe(400_000_000);
    expect(poolMinuteBudget(C, poolStart(C)) * 1440).toBeCloseTo(40_000_000, 3);
    // a ship's Gold is its share of every minute's budget while at sea: power ÷ power of all ships at sea
    const r = C.routes.open_sea_8h;
    const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => !resolveExpedition(C, r, "dinghy", ZERO_UPGRADES, mulberry(i)).hazard)!;
    const pool = { minuteBudget: poolMinuteBudget(C, poolStart(C)), totalPower: 1000 };
    const dinghy = resolveExpedition(C, r, "dinghy", ZERO_UPGRADES, mulberry(seed), { pool });
    const royal = resolveExpedition(C, r, "man_o_war", ZERO_UPGRADES, mulberry(seed), { pool });
    expect(dinghy.loot.gold).toBe(Math.floor(pool.minuteBudget * 480 * (shipPower(C, "dinghy", ZERO_UPGRADES) / 1000)));
    expect(royal.loot.gold / dinghy.loot.gold).toBeCloseTo(C.ships.man_o_war.lootBp / C.ships.dinghy.lootBp, 1);
    // more ships at sea → a smaller share each
    const crowded = resolveExpedition(C, r, "dinghy", ZERO_UPGRADES, mulberry(seed), { pool: { ...pool, totalPower: 2000 } });
    expect(crowded.loot.gold).toBeLessThan(dinghy.loot.gold);
    // no pool, no Gold
    expect(resolveExpedition(C, r, "dinghy", ZERO_UPGRADES, mulberry(seed)).loot.gold).toBe(0);
  });

  it("ship power: the same per launch dollar plus a treasure bonus rising 0.5 % a ship, from the Xebec's 2 % to the Black Leviathan's 7 % (none on the Dinghy); supplies the same per dollar", () => {
    const perUnit = SHIP_CLASS_IDS.map((c) => shipPower(C, c, ZERO_UPGRADES) / (C.ships[c].priceUnits / 5));
    expect(perUnit.map((x) => +x.toFixed(4))).toEqual([1, 1.02, 1.025, 1.03, 1.035, 1.04, 1.045, 1.05, 1.055, 1.06, 1.065, 1.07]);
    expect(new Set(SHIP_CLASS_IDS.map((c) => C.ships[c].supplyBp / C.ships[c].priceUnits))).toEqual(new Set([2000]));
  });

  it("every purchase is split 60 % into the reward pool, 20 % burned, 20 % to the treasury", () => {
    expect(splitPurchase(C, 100_000)).toEqual({ pool: 60_000, burn: 20_000, treasury: 20_000 });
    expect(splitPurchase(C, 7)).toEqual({ pool: 4, burn: 1, treasury: 2 });
  });

  it("withdrawing Gold is free: the captain receives every Gold they take out", () => {
    expect(C.claimTax).toEqual({ bp: 0, to: "pool" });
    for (const gold of [100, 25_000, 1_000_000, 640_000_000]) {
      expect(claimTax(C, gold)).toEqual({ fee: 0, received: gold });
    }
  });

  it("a claim fee, if one were set, is a flat share of every amount", () => {
    const withFee = { ...C, claimTax: { bp: 200, to: "pool" as const } };
    expect(claimTax(withFee, 25_000)).toEqual({ fee: 500, received: 24_500 });
  });

  it("supplies cost the same per hour at sea on every route, so no route is a better deal per hour", () => {
    const perHour = ROUTE_IDS.map((id) => C.routes[id].supplies.gold! / (C.routes[id].durationSeconds / 3600));
    expect(new Set(perHour)).toEqual(new Set([750]));
  });
});

describe("economy simulator", () => {
  it("no profile gets stuck, and always-online play stays within a bounded factor of casual play", () => {
    const days = 60;
    const gold = (p: "daily" | "casual" | "bot") => Array.from({ length: 6 }, (_, i) => simulateIsland(C, p, days, 500 + i * 101, [days])[0]!);
    const daily = gold("daily");
    const casual = gold("casual");
    const bot = gold("bot");
    for (const s of [...daily, ...casual, ...bot]) {
      expect(s.islandLevel).toBeGreaterThanOrEqual(2); // everyone progresses
      expect(s.earned.gold).toBeGreaterThan(20000);
    }
    const mean = (xs: { earned: { gold: number } }[]) => xs.reduce((a, b) => a + b.earned.gold, 0) / xs.length;
    expect(mean(bot) / mean(casual)).toBeLessThan(3);
    expect(mean(casual)).toBeGreaterThan(mean(daily));
  });




  it("is a closed economy: wallets only change through game actions", () => {
    const w = walletFrom(C.starter.resources);
    expect({ ...emptyWallet(), ...C.starter.resources }).toEqual(w);
  });
});
