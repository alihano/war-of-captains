import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { getDb } from "@/lib/db/prisma";
import { publicCaptain, type PublicCaptain } from "@/lib/game/captain-name";
import { listClans, type ClanView } from "@/lib/game/clans";
import { GAME_CONFIG_V1 } from "@/game/config/v1";
import { seasonWeek } from "@/game/season";

/**
 * The game leaderboards: captains by the Diamonds they earned, clans by their members' total. Only captains in good
 * standing count (not banned or leaving), shown by their captain name. The numbers come from each captain's island on
 * the server (lib/game/island.ts), never from a browser.
 */

export const PAGE_SIZE = 50;

export const profileSchema = z.object({
  goldEarned: z.number().int().min(0).max(1e13),
  islandLevel: z.number().int().min(0).max(8),
  voyages: z.number().int().min(0).max(1_000_000),
  // the weekly race: this week's Diamonds and the week they belong to, and the total
  diamondsWeekNo: z.number().int().min(0).max(1000).optional(),
  diamondsWeek: z.number().int().min(0).max(2_000_000_000).optional(),
  diamondsTotal: z.number().int().min(0).max(1e13).optional(),
});

export async function saveProfile(userId: string, p: z.infer<typeof profileSchema>) {
  const data = {
    goldEarned: BigInt(p.goldEarned),
    islandLevel: p.islandLevel,
    voyages: p.voyages,
    ...(p.diamondsWeekNo !== undefined && p.diamondsWeek !== undefined ? { diamondsWeekNo: p.diamondsWeekNo, diamondsWeek: p.diamondsWeek } : {}),
    ...(p.diamondsTotal !== undefined ? { diamondsTotal: BigInt(p.diamondsTotal) } : {}),
  };
  await getDb().gameProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
}

/**
 * Every captain's score on a board: `own` is the SQL for a profile's Diamonds on this board. Only captains in good
 * standing count. Gives a `ranked` table: user_id, total, updated_at, rank (captains with a score above 0).
 */
function scoreSql(own: Prisma.Sql) {
  return Prisma.sql`
    WITH score AS (
      SELECT p.user_id, (${own})::bigint AS total, p.updated_at
      FROM game_profiles p JOIN users u ON u.id = p.user_id
      WHERE NOT u.is_banned AND u.deletion_requested_at IS NULL
    ),
    ranked AS (
      SELECT s.user_id, s.total, s.updated_at,
             ROW_NUMBER() OVER (ORDER BY s.total DESC, s.updated_at ASC, s.user_id ASC) AS rank
      FROM score s WHERE s.total > 0
    )`;
}

interface RankedRow {
  id: string;
  name: string;
  is_demo: boolean;
  total: bigint;
  rank: bigint;
  island_level: number;
  clan_tag: string | null;
}

async function rankedPage(own: Prisma.Sql, page: number) {
  return getDb().$queryRaw<RankedRow[]>`
    ${scoreSql(own)}
    SELECT u.id, u.name, u.is_demo, r.total, r.rank, p.island_level, c.tag AS clan_tag
    FROM ranked r
    JOIN users u ON u.id = r.user_id
    JOIN game_profiles p ON p.user_id = r.user_id
    LEFT JOIN clan_members m ON m.user_id = u.id
    LEFT JOIN clans c ON c.id = m.clan_id
    ORDER BY r.rank
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
}

async function rankedOne(own: Prisma.Sql, userId: string) {
  const [row] = await getDb().$queryRaw<{ total: bigint; rank: bigint }[]>`
    ${scoreSql(own)}
    SELECT total, rank FROM ranked WHERE user_id = ${userId}::uuid`;
  return row ? { total: Number(row.total), rank: Number(row.rank) } : null;
}

const ALL_TIME = Prisma.sql`p.diamonds_total`;
const weekSql = (week: number) => Prisma.sql`CASE WHEN p.diamonds_week_no = ${week} THEN p.diamonds_week ELSE 0 END`;

export interface PlayerEntry extends PublicCaptain {
  rank: number;
  /** Diamonds, all time. */
  diamonds: number;
  islandLevel: number;
  clanTag: string | null;
  isYou: boolean;
}

const entryOf = (r: RankedRow, viewerId?: string) => ({
  ...publicCaptain({ name: r.name, isDemo: r.is_demo }),
  rank: Number(r.rank),
  diamonds: Number(r.total),
  islandLevel: r.island_level,
  clanTag: r.clan_tag,
  isYou: r.id === viewerId,
});

export async function playerLeaderboard(page: number, viewerId?: string): Promise<PlayerEntry[]> {
  return (await rankedPage(ALL_TIME, page)).map((r) => entryOf(r, viewerId));
}

export async function clanLeaderboard(page: number): Promise<(ClanView & { rank: number })[]> {
  return (await listClans("", page)).map((c, i) => ({ ...c, rank: (page - 1) * 25 + i + 1 }));
}

/** The captain's own standing: their reported numbers and all-time Diamonds rank (null until they have a Diamond). */
export async function playerStanding(userId: string) {
  const p = await getDb().gameProfile.findUnique({ where: { userId } });
  if (!p) return { diamonds: 0, islandLevel: 0, voyages: 0, rank: null as number | null };
  const r = await rankedOne(ALL_TIME, userId);
  return { diamonds: r?.total ?? Number(p.diamondsTotal), islandLevel: p.islandLevel, voyages: p.voyages, rank: r?.rank ?? null };
}

// ---------------------------------------------------------------------------------------------- the weekly race

export interface WeeklyEntry extends PublicCaptain {
  rank: number;
  /** This week's Diamonds. */
  diamonds: number;
  clanTag: string | null;
  isYou: boolean;
}

export interface WeeklyBoard {
  week: number;
  phase: "before" | "running" | "over";
  endsAt: number;
  totalDiamonds: number;
  captains: number;
  entries: WeeklyEntry[];
  /** The viewer's own place this week (null when they have no Diamonds this week or aren't signed in). */
  you: { rank: number; diamonds: number } | null;
}

/** The weekly Diamond board: captains by the Diamonds they earned this week. */
export async function weeklyLeaderboard(page: number, viewerId?: string, now = Date.now()): Promise<WeeklyBoard> {
  const cfg = GAME_CONFIG_V1;
  const w = seasonWeek(cfg, now);
  const own = weekSql(w.week);
  const [tot] = await getDb().$queryRaw<{ total: bigint | null; captains: number }[]>`
    ${scoreSql(own)}
    SELECT COALESCE(SUM(total), 0)::bigint AS total, COUNT(*)::int AS captains FROM ranked`;
  const entries: WeeklyEntry[] = (await rankedPage(own, page)).map((r) => entryOf(r, viewerId));
  let you: WeeklyBoard["you"] = null;
  if (viewerId) {
    const r = await rankedOne(own, viewerId);
    if (r && r.total > 0) you = { rank: r.rank, diamonds: r.total };
  }
  return { week: w.week, phase: w.phase, endsAt: w.endsAt, totalDiamonds: Number(tot?.total ?? 0), captains: tot?.captains ?? 0, entries, you };
}
