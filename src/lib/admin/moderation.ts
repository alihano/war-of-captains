import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { writeAudit } from "@/lib/audit";
import { getDb } from "@/lib/db/prisma";
import { ApiError } from "@/lib/http";

/**
 * Admin actions shared by the admin API (/api/admin/*) and the CLI (npm run admin).
 *  - ban:    bar the captain from playing and hide them from the leaderboards (reversible: unban)
 *  - delete: hard-delete the captain's data (deletion requests)
 * Every action is audited with the acting admin.
 */

export const MODERATION_ACTIONS = ["ban", "unban", "delete"] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

export async function moderateUser(userId: string, action: ModerationAction, actor: string, note?: string) {
  const db = getDb();
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError(404, "user_not_found", "Captain not found.");
  const moderationNote = note?.slice(0, 500);
  // The free-text note lives on the user row (deleted with it); the audit only records that one exists.
  const metadata = { hasNote: Boolean(moderationNote) };

  switch (action) {
    case "ban":
      await db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: userId }, data: { isBanned: true, bannedAt: new Date(), moderationNote } });
        await tx.session.deleteMany({ where: { userId } });
        await writeAudit({ action: "ADMIN_BANNED", userId, actor, metadata }, tx);
      });
      break;
    case "unban":
      await db.user.update({ where: { id: userId }, data: { isBanned: false, bannedAt: null, moderationNote } });
      await writeAudit({ action: "ADMIN_UNBANNED", userId, actor, metadata });
      break;
    case "delete":
      await db.$transaction(async (tx) => {
        await tx.user.delete({ where: { id: userId } });
        await writeAudit({ action: "ADMIN_DELETED", userId, actor, metadata: { requested: Boolean(user.deletionRequestedAt) } }, tx);
      });
      break;
  }
}

export const USER_FILTERS = ["all", "banned", "deletion"] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

export async function listUsers(opts: { filter: UserFilter; q?: string; page: number; pageSize?: number }) {
  const pageSize = opts.pageSize ?? 50;
  const where: Prisma.UserWhereInput = {};
  if (opts.filter === "banned") where.isBanned = true;
  if (opts.filter === "deletion") where.deletionRequestedAt = { not: null };
  const q = opts.q?.trim();
  if (q) where.OR = [{ walletAddress: { startsWith: q.toUpperCase() } }, { name: { contains: q, mode: "insensitive" } }];
  const db = getDb();
  const [total, users] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (Math.max(1, opts.page) - 1) * pageSize,
      take: pageSize,
      include: { gameProfile: true },
    }),
  ]);
  return {
    total,
    page: Math.max(1, opts.page),
    pageSize,
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      walletAddress: u.walletAddress,
      joinedAt: u.createdAt.toISOString(),
      lastSeenAt: u.lastSeenAt.toISOString(),
      islandLevel: u.gameProfile?.islandLevel ?? 0,
      voyages: u.gameProfile?.voyages ?? 0,
      isBanned: u.isBanned,
      deletionRequested: Boolean(u.deletionRequestedAt),
      moderationNote: u.moderationNote,
      isDemo: u.isDemo,
    })),
  };
}

export async function recentAudit(opts: { userId?: string; limit?: number }) {
  const rows = await getDb().audit.findMany({
    where: opts.userId ? { userId: opts.userId } : {},
    orderBy: { id: "desc" },
    take: Math.min(opts.limit ?? 100, 500),
  });
  return rows.map((r) => ({ ...r, id: r.id.toString(), createdAt: r.createdAt.toISOString() }));
}
