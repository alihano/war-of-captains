import type { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin/guard";
import { getDb } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { jsonPrivate, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

interface Row {
  name: string;
  wallet_address: string;
  is_banned: boolean;
  joined: Date;
  active: Date;
  gold: string | null;
  earned: string | null;
  spent: string | null;
  house: number | null;
  ships: { cls?: string }[] | null;
  log: { at: number; text: string; kind: string }[] | null;
  diamonds: string | null;
  deposited: string;
  deposits: number;
  withdrawn: string;
  withdrawals: number;
}

/**
 * GET /api/admin/game-players — who plays and what they bought: every captain with an island, the Gold token they
 * brought in and took out, the Gold they spent and still hold, their ships and recent purchases — and the totals, with
 * the part of the deposits that is no longer owed to anyone.
 */
export const GET = withApi(async (req: NextRequest) => {
  await requireAdmin(req);
  const rows = await getDb().$queryRaw<Row[]>`
    SELECT u.name, u.wallet_address, u.is_banned, i.created_at AS joined, i.updated_at AS active,
           i.state->'wallet'->>'gold' AS gold, i.state->>'earnedGold' AS earned, i.state->>'spentGold' AS spent, (i.state->'buildings'->>'captains_house')::int AS house,
           i.state->'ships' AS ships, i.state->'log' AS log, p.diamonds_total::text AS diamonds,
           coalesce(d.gold, 0)::text AS deposited, coalesce(d.n, 0)::int AS deposits,
           coalesce(w.gold, 0)::text AS withdrawn, coalesce(w.n, 0)::int AS withdrawals
    FROM game_islands i
    JOIN users u ON u.id = i.user_id
    LEFT JOIN game_profiles p ON p.user_id = i.user_id
    LEFT JOIN (SELECT user_id, sum(gold) AS gold, count(*) AS n FROM game_deposits GROUP BY user_id) d ON d.user_id = i.user_id
    LEFT JOIN (SELECT user_id, sum(gold) AS gold, count(*) AS n FROM game_withdrawals WHERE status IN ('pending', 'review', 'sending', 'sent') GROUP BY user_id) w ON w.user_id = i.user_id
    ORDER BY coalesce(d.gold, 0) DESC, i.updated_at DESC`;
  const num = (v: string | null) => Number(v ?? 0) || 0;
  // the admins' own test islands are left out of the list and the totals
  const admins = getConfig().adminWallets;
  const players = rows.filter((r) => !admins.has(r.wallet_address)).map((r) => {
    const ships: Record<string, number> = {};
    for (const s of r.ships ?? []) if (s?.cls) ships[s.cls] = (ships[s.cls] ?? 0) + 1;
    const bought = (r.log ?? []).filter((l) => l.kind === "ship" || l.kind === "build").slice(-8).reverse();
    return {
      name: r.name,
      wallet: r.wallet_address,
      flagged: r.is_banned,
      joined: r.joined.toISOString(),
      active: r.active.toISOString(),
      deposited: num(r.deposited),
      deposits: r.deposits,
      withdrawn: num(r.withdrawn),
      withdrawals: r.withdrawals,
      spent: num(r.spent),
      gold: num(r.gold),
      // Gold the game paid is held but never withdrawn: only the rest is deposited Gold owed back
      earnedGold: Math.min(num(r.earned), num(r.gold)),
      diamonds: num(r.diamonds),
      islandLevel: r.house ?? 0,
      ships,
      bought: bought.map((l) => ({ at: l.at, text: l.text })),
    };
  });
  const sum = (k: "deposited" | "withdrawn" | "spent" | "gold" | "earnedGold") => players.reduce((a, p) => a + p[k], 0);
  const totals = {
    players: players.length,
    depositors: players.filter((p) => p.deposited > 0).length,
    withShips: players.filter((p) => Object.keys(p.ships).length > 0).length,
    ships: players.reduce((a, p) => a + Object.values(p.ships).reduce((x, y) => x + y, 0), 0),
    deposited: sum("deposited"),
    withdrawn: sum("withdrawn"),
    spent: sum("spent"),
    held: sum("gold"),
    heldEarned: sum("earnedGold"),
  };
  return jsonPrivate({ ok: true, totals, ours: totals.deposited - totals.withdrawn - (totals.held - totals.heldEarned), players });
});
