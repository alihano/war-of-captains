import "server-only";
import { randomInt } from "node:crypto";
import { z } from "zod";
import * as G from "@/components/game/game-state";
import { ROUTE_IDS, SHIP_CLASS_IDS, SHIP_UPGRADE_IDS, SOLDIER_KINDS } from "@/game/config/types";
import { shipStats, type Rng } from "@/game/rules";
import { seasonWeek } from "@/game/season";
import type { Tx } from "@/lib/db/prisma";
import { getDb } from "@/lib/db/prisma";

/**
 * The captain's island on the server. The browser runs the same rules to show a change at once, but the island that
 * counts is this one: the server applies each action with
 * its own clock and its own dice (voyage outcomes, losses), keeps the result, and writes the leaderboards from it — so
 * no Diamond on a leaderboard was made up in a browser. What only the battle page can see (its chests, a held harbour's
 * tribute, the damage a ship took) is capped here at what an honest captain can bring home in a day.
 */

const serverRng: Rng = { int: (n) => randomInt(n) };

const shipId = z.string().min(1).max(24);
const spot = z.object({ c: z.number().int().min(-200).max(200), r: z.number().int().min(-200).max(200), rot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]) });
const buildKinds = G.SLICE_BUILDINGS.filter((b) => b !== "harbor") as [G.BuildKind, ...G.BuildKind[]];

/** What the browser may ask the server to do to the island. */
export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("send"), shipId, routeId: z.enum(ROUTE_IDS) }),
  z.object({ type: z.literal("claim"), shipId }),
  z.object({ type: z.literal("build"), cls: z.enum(SHIP_CLASS_IDS) }),
  z.object({ type: z.literal("chooseFirstShip"), cls: z.enum(SHIP_CLASS_IDS) }),
  z.object({ type: z.literal("upgrade"), building: z.enum(G.SLICE_BUILDINGS as [G.SliceBuilding, ...G.SliceBuilding[]]) }),
  z.object({ type: z.literal("buildPort") }),
  z.object({ type: z.literal("place"), kind: z.enum(buildKinds), spot }),
  z.object({ type: z.literal("placePort"), spot }),
  z.object({ type: z.literal("placeDecor"), kind: z.enum(G.DECOR_KINDS as [G.DecorKind, ...G.DecorKind[]]), spot }),
  z.object({ type: z.literal("removeDecor"), id: z.string().min(1).max(24) }),
  z.object({ type: z.literal("move"), id: z.string().min(1).max(24), spot }),
  z.object({ type: z.literal("repair"), shipId }),
  z.object({ type: z.literal("refit"), shipId, track: z.enum(SHIP_UPGRADE_IDS) }),
  z.object({ type: z.literal("collectCatch") }),
  z.object({ type: z.literal("collectWood") }),
  z.object({ type: z.literal("train"), kind: z.enum(SOLDIER_KINDS) }),
  z.object({ type: z.literal("buy"), res: z.enum(["wood", "food"]), units: z.number().int().min(1).max(1_000_000) }),
  z.object({ type: z.literal("setGuide"), guide: z.object({ seen: z.array(z.string().min(1).max(24)).max(80), off: z.boolean() }) }),
  // what the Sea Battle brought home (capped by the island's daily limits)
  z.object({ type: z.literal("bankChests"), diamonds: z.number().int().min(1).max(1_000_000) }),
  z.object({ type: z.literal("bankTribute"), diamonds: z.number().int().min(1).max(1_000_000) }),
  z.object({ type: z.literal("battleHulls"), hulls: z.record(z.string().min(1).max(24), z.number().min(0).max(1)) }),
  // development only (refused in production): test resources
  z.object({ type: z.literal("devGrant"), gold: z.number().int().min(0).max(100_000_000), wood: z.number().int().min(0).max(100_000_000), food: z.number().int().min(0).max(100_000_000) }),
]);
export type IslandAction = z.infer<typeof actionSchema>;
/** Actions only the server itself takes (a checked deposit, a withdrawal and its refund). */
type ServerAction = { type: "deposit"; gold: number } | { type: "withdraw"; gold: number } | { type: "refund"; gold: number; note: string };

function apply(s: G.GameState, a: IslandAction | ServerAction, now: number): G.Result {
  switch (a.type) {
    case "send":
      return G.startVoyage(s, a.shipId, a.routeId, now, serverRng);
    case "claim":
      return G.claimVoyage(s, a.shipId, now);
    case "build":
      return G.buildShip(s, a.cls, now);
    case "chooseFirstShip":
      return G.chooseFirstShip(s, a.cls, now);
    case "upgrade":
      return G.upgradeBuilding(s, a.building, now);
    case "buildPort":
      return G.buildPort(s, now);
    case "place":
      return G.placeBuilding(s, a.kind, a.spot, now);
    case "placePort":
      return G.placePort(s, a.spot, now);
    case "placeDecor":
      return G.placeDecor(s, a.kind, a.spot, now);
    case "removeDecor":
      return G.removeDecor(s, a.id);
    case "move":
      return G.moveBuilding(s, a.id, a.spot, now);
    case "repair":
      return G.repairShip(s, a.shipId, now);
    case "refit":
      return G.upgradeShip(s, a.shipId, a.track, now);
    case "collectCatch":
      return G.collectCatch(s, now);
    case "collectWood":
      return G.collectWood(s, now);
    case "train":
      return G.setTrainKind(s, a.kind, now);
    case "buy":
      return G.buyGoods(s, a.res, a.units, now);
    case "setGuide":
      return { ok: true, state: { ...s, guide: a.guide } };
    case "bankChests":
      return G.bankBattleChests(s, a.diamonds, now);
    case "bankTribute":
      return G.bankTribute(s, a.diamonds, now);
    case "battleHulls": {
      // a battle can only take hull away: a report of more hull than she has is ignored (no free repairs)
      const lower: Record<string, number> = {};
      for (const [id, left] of Object.entries(a.hulls)) {
        const sh = s.ships.find((x) => x.id === id);
        if (!sh) continue;
        const max = shipStats(G.CFG, sh.cls, sh.up).durability;
        if (max > 0 && left < sh.durability / max) lower[id] = left;
      }
      return Object.keys(lower).length ? G.applyBattleHulls(s, lower, now) : { ok: false, error: "No damage to bring home." };
    }
    case "devGrant": {
      if (process.env.NODE_ENV === "production") return { ok: false, error: "Not available." };
      return { ok: true, state: { ...s, wallet: { gold: s.wallet.gold + a.gold, wood: s.wallet.wood + a.wood, food: s.wallet.food + a.food } } };
    }
    case "deposit":
      return G.depositGold(s, a.gold, now);
    case "withdraw":
      return G.withdrawGold(s, a.gold, now);
    case "refund":
      return G.refundGold(s, a.gold, a.note, now);
  }
}

export interface IslandUser {
  id: string;
  walletAddress: string;
}

export interface IslandOutcome {
  state: G.GameState;
  rev: number;
  result: G.Result | null;
}

/**
 * Loads the captain's island (a new one the first time), brings it up to `now`, applies `action` if any, keeps the
 * result and writes the leaderboards from it. `before` runs first in the same transaction (a deposit's record).
 */
export async function withIsland(
  user: IslandUser,
  action: IslandAction | ServerAction | null,
  opts: { now?: number; before?: (tx: Tx) => Promise<void>; after?: (tx: Tx, result: G.Result | null) => Promise<void> } = {},
): Promise<IslandOutcome> {
  const now = opts.now ?? Date.now();
  return getDb().$transaction(async (tx) => {
    if (opts.before) await opts.before(tx);
    await tx.$executeRaw`
      INSERT INTO game_islands (user_id, state, rev, updated_at)
      VALUES (${user.id}::uuid, ${JSON.stringify(G.newGameState(now))}::jsonb, 0, now())
      ON CONFLICT (user_id) DO NOTHING`;
    const [row] = await tx.$queryRaw<{ state: unknown; rev: number }[]>`SELECT state, rev FROM game_islands WHERE user_id = ${user.id}::uuid FOR UPDATE`;
    let s = G.restoreSave(row!.state) ?? G.newGameState(now);
    s = G.settle(s, now);
    const result = action ? apply(s, action, now) : null;
    // deposited Gold is spent first: the earned Gold left is never more than the Gold held
    const next = G.settleEarnedGold(result?.ok ? result.state : s);
    const rev = row!.rev + 1;
    await tx.$executeRaw`UPDATE game_islands SET state = ${JSON.stringify(next)}::jsonb, rev = ${rev}, updated_at = now() WHERE user_id = ${user.id}::uuid`;
    await writeProfile(tx, user.id, next, now);
    // (a withdrawal's record is written in the same transaction, only when the Gold really left the island)
    if (opts.after) await opts.after(tx, result);
    return { state: next, rev, result };
  });
}

/** The leaderboards' numbers, from the server's island. */
async function writeProfile(tx: Tx, userId: string, s: G.GameState, now: number) {
  const data = {
    goldEarned: BigInt(Math.max(0, Math.floor(s.goldEarned))),
    islandLevel: Math.max(0, Math.min(8, G.level(s))),
    voyages: s.voyages,
    diamondsWeekNo: seasonWeek(G.CFG, now).week,
    diamondsWeek: Math.max(0, Math.min(2_000_000_000, G.weekDiamondsOf(s, now))),
    diamondsTotal: BigInt(Math.max(0, Math.floor(s.diamondsEarned ?? s.diamonds ?? 0))),
  };
  await tx.gameProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

/** The island as the browser gets it: the state, its revision and the server's clock. */
export const islandView = (o: IslandOutcome, now = Date.now()) => ({ state: o.state, rev: o.rev, now });
