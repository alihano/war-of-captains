import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/guard";
import { getDb } from "@/lib/db/prisma";
import { GAME_CONFIG_V1 } from "@/game/config/v1";
import { seasonWeek } from "@/game/season";
import { jsonPrivate, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

interface Row {
  name: string;
  wallet_address: string;
  is_banned: boolean;
  diamonds_week: number;
  voyages: number;
  sources: { week?: number; voyages?: number; chests?: number; tribute?: number } | null;
}

/**
 * GET /api/admin/game-race — this week's top captains with where their Diamonds came from. Voyages are resolved on the
 * server; Sea Battle chests and harbour tribute are only capped per day, so a captain whose week is mostly chests and
 * tribute is worth a look ("check").
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireAdmin(req);
  const w = seasonWeek(GAME_CONFIG_V1, Date.now());
  const rows = await getDb().$queryRaw<Row[]>`
    SELECT u.name, u.wallet_address, u.is_banned, p.diamonds_week, p.voyages, i.state->'weekSources' AS sources
    FROM game_profiles p JOIN users u ON u.id = p.user_id LEFT JOIN game_islands i ON i.user_id = p.user_id
    WHERE p.diamonds_week_no = ${w.week} AND p.diamonds_week > 0
    ORDER BY p.diamonds_week DESC LIMIT 200`;
  return jsonPrivate({
    ok: true,
    week: w.week,
    phase: w.phase,
    captains: rows.map((r, i) => {
      const s = r.sources?.week === w.week ? r.sources : null;
      const battle = (s?.chests ?? 0) + (s?.tribute ?? 0);
      const share = r.diamonds_week > 0 ? battle / r.diamonds_week : 0;
      return {
        rank: i + 1,
        name: r.name,
        wallet: r.wallet_address,
        flagged: r.is_banned,
        diamonds: r.diamonds_week,
        voyagesSent: r.voyages,
        fromVoyages: s?.voyages ?? null,
        fromChests: s?.chests ?? null,
        fromTribute: s?.tribute ?? null,
        battleShare: Math.round(share * 100),
        check: share > 0.6 || r.is_banned,
      };
    }),
  });
});
