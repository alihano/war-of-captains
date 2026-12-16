import "server-only";
import { z } from "zod";
import type { ClanRole } from "@/generated/prisma/client";
import { getDb, uniqueViolationTarget, type Tx } from "@/lib/db/prisma";
import { ApiError } from "@/lib/http";
import { publicCaptain, type PublicCaptain } from "@/lib/game/captain-name";
import { hmacHex } from "@/lib/security/crypto";

/**
 * Pirate clans: any captain can found a clan for free; up to 30 members; one clan per captain. Roles: the LEADER runs
 * the clan (settings, promotions, kicks, handing over), OFFICERS can remove members, MEMBERS sail. A clan's score is
 * the Diamonds its members earned (see `leaderboard.ts`).
 */

export const CLAN_MAX_MEMBERS = 30;
/** Preset flags the clans pick from (index into this list). */
export const CLAN_FLAGS = 12;

// names visible to everyone: a short reserved / offensive list (admins can still rename or disband)
const BLOCKED = ["admin", "moderator", "official", "warofcaptains", "support", "staff", "nazi", "hitler", "fuck", "shit", "cunt", "nigger", "faggot", "rape", "porn"];
const blocked = (s: string) => {
  const flat = s.toLowerCase().replace(/[^a-z0-9]/g, "");
  return BLOCKED.some((w) => flat.includes(w));
};
const clean = (s: string) => s.normalize("NFKC").replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯]/g, "").replace(/\s+/g, " ").trim();

export const clanNameSchema = z
  .string()
  .transform(clean)
  .pipe(
    z
      .string()
      .min(3, "Clan names are 3–24 characters.")
      .max(24, "Clan names are 3–24 characters.")
      .regex(/^[\p{L}\p{N}][\p{L}\p{N} '\-]*$/u, "Use letters, numbers, spaces, ' and -.")
      .refine((s) => !blocked(s), "Please choose another name."),
  );
export const clanTagSchema = z
  .string()
  .transform((s) => s.trim().toUpperCase())
  .pipe(
    z
      .string()
      .regex(/^[A-Z0-9]{3,5}$/, "Tags are 3–5 letters or numbers.")
      .refine((s) => !blocked(s), "Please choose another tag."),
  );
export const clanDescriptionSchema = z
  .string()
  .transform(clean)
  .pipe(
    z
      .string()
      .max(160, "Keep the description under 160 characters.")
      .refine((s) => !/(https?:\/\/|www\.|t\.me\/|discord\.gg)/i.test(s), "Links are not allowed in clan descriptions.")
      .refine((s) => !blocked(s), "Please choose another description."),
  );
export const clanFlagSchema = z.number().int().min(0).max(CLAN_FLAGS - 1);

export const createClanSchema = z.object({
  name: clanNameSchema,
  tag: clanTagSchema,
  description: clanDescriptionSchema.default(""),
  flag: clanFlagSchema.default(0),
  isOpen: z.boolean().default(true),
});
export const updateClanSchema = z.object({
  description: clanDescriptionSchema.optional(),
  flag: clanFlagSchema.optional(),
  isOpen: z.boolean().optional(),
});
export const MEMBER_ACTIONS = ["promote", "demote", "kick", "make_leader"] as const;
export type MemberAction = (typeof MEMBER_ACTIONS)[number];

/** A member's public key in clan listings: lets the leader act on them without exposing the account id. */
export const memberKey = (userId: string) => hmacHex("clan-member", userId).slice(0, 24);

export interface ClanMemberView extends PublicCaptain {
  key: string;
  role: ClanRole;
  /** Diamonds earned, all time. */
  diamonds: number;
  islandLevel: number;
  joinedAt: string;
  isYou: boolean;
}

export interface ClanView {
  tag: string;
  name: string;
  description: string;
  flag: number;
  isOpen: boolean;
  members: number;
  maxMembers: number;
  /** The Diamonds the members earned, in total. */
  score: number;
  createdAt: string;
}

/** Locks the clan row for the rest of the transaction (joins and leaves can't race past the member limit). */
async function lockClan(tx: Tx, clanId: string) {
  await tx.$queryRaw`SELECT id FROM clans WHERE id = ${clanId}::uuid FOR UPDATE`;
}

export function clanView(c: { tag: string; name: string; description: string; flag: number; isOpen: boolean; createdAt: Date }, members: number, score: number): ClanView {
  return { tag: c.tag, name: c.name, description: c.description, flag: c.flag, isOpen: c.isOpen, members, maxMembers: CLAN_MAX_MEMBERS, score, createdAt: c.createdAt.toISOString() };
}

async function findClan(tag: string) {
  const parsed = clanTagSchema.safeParse(tag);
  if (!parsed.success) throw new ApiError(404, "clan_not_found", "That clan doesn't exist.");
  const clan = await getDb().clan.findUnique({ where: { tag: parsed.data } });
  if (!clan) throw new ApiError(404, "clan_not_found", "That clan doesn't exist.");
  return clan;
}

/** A clan with its members, shown by their captain names. */
export async function getClan(tag: string, viewerId?: string) {
  const clan = await findClan(tag);
  const rows = await getDb().clanMember.findMany({
    where: { clanId: clan.id },
    include: { user: { include: { gameProfile: true } } },
    orderBy: [{ joinedAt: "asc" }],
  });
  const order: Record<ClanRole, number> = { LEADER: 0, OFFICER: 1, MEMBER: 2 };
  const members: ClanMemberView[] = rows
    .map((m) => {
      const shown = !m.user.isBanned && !m.user.deletionRequestedAt;
      return {
        ...publicCaptain(m.user),
        key: memberKey(m.userId),
        role: m.role,
        diamonds: shown ? Number(m.user.gameProfile?.diamondsTotal ?? 0) : 0,
        islandLevel: m.user.gameProfile?.islandLevel ?? 0,
        joinedAt: m.joinedAt.toISOString(),
        isYou: m.userId === viewerId,
      };
    })
    .sort((a, b) => order[a.role] - order[b.role] || b.diamonds - a.diamonds);
  const score = members.reduce((a, m) => a + m.diamonds, 0);
  return { clan: clanView(clan, members.length, score), members };
}

/** Clans to browse: by score, optionally filtered by name or tag. */
export async function listClans(query: string, page: number) {
  const q = clean(query).slice(0, 24);
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const size = 25;
  const rows = await getDb().$queryRaw<{ id: string; tag: string; name: string; description: string; flag: number; is_open: boolean; created_at: Date; members: number; score: bigint }[]>`
    SELECT c.id, c.tag, c.name, c.description, c.flag, c.is_open, c.created_at,
           COUNT(m.user_id)::int AS members,
           COALESCE(SUM(CASE WHEN NOT u.is_banned AND u.deletion_requested_at IS NULL THEN p.diamonds_total ELSE 0 END), 0)::bigint AS score
    FROM clans c
    LEFT JOIN clan_members m ON m.clan_id = c.id
    LEFT JOIN users u ON u.id = m.user_id
    LEFT JOIN game_profiles p ON p.user_id = m.user_id
    WHERE ${q} = '' OR c.name ILIKE ${like} OR c.tag ILIKE ${like}
    GROUP BY c.id
    ORDER BY score DESC, members DESC, c.created_at ASC, c.id ASC
    LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return rows.map((r) => clanView({ tag: r.tag, name: r.name, description: r.description, flag: r.flag, isOpen: r.is_open, createdAt: r.created_at }, r.members, Number(r.score)));
}

/** The captain's clan and role, if any. */
export async function myClan(userId: string) {
  const m = await getDb().clanMember.findUnique({ where: { userId }, include: { clan: true } });
  return m ? { tag: m.clan.tag, role: m.role } : null;
}

/** Founds a clan (free): the founder becomes its leader. */
export async function createClan(userId: string, input: z.infer<typeof createClanSchema>) {
  try {
    return await getDb().$transaction(async (tx) => {
      if (await tx.clanMember.findUnique({ where: { userId } })) throw new ApiError(409, "already_in_clan", "Leave your clan before founding a new one.");
      if (await tx.clan.findUnique({ where: { tag: input.tag } })) throw new ApiError(409, "tag_taken", "That tag is taken — choose another.");
      if (await tx.clan.findUnique({ where: { nameKey: input.name.toLowerCase() } })) throw new ApiError(409, "name_taken", "That clan name is taken — choose another.");
      const clan = await tx.clan.create({ data: { name: input.name, nameKey: input.name.toLowerCase(), tag: input.tag, description: input.description, flag: input.flag, isOpen: input.isOpen } });
      await tx.clanMember.create({ data: { userId, clanId: clan.id, role: "LEADER" } });
      return clan.tag;
    });
  } catch (err) {
    // a race with another captain founding the same name / tag, or this captain joining a clan meanwhile
    if (uniqueViolationTarget(err)) throw new ApiError(409, "clan_conflict", "That name or tag was just taken, or you joined a clan — try again.");
    throw err;
  }
}

export async function joinClan(userId: string, tag: string) {
  const clan = await findClan(tag);
  try {
    await getDb().$transaction(async (tx) => {
      await lockClan(tx, clan.id);
      if (await tx.clanMember.findUnique({ where: { userId } })) throw new ApiError(409, "already_in_clan", "Leave your clan before joining another.");
      const fresh = await tx.clan.findUnique({ where: { id: clan.id } });
      if (!fresh) throw new ApiError(404, "clan_not_found", "That clan doesn't exist.");
      if (!fresh.isOpen) throw new ApiError(403, "clan_closed", "This clan isn't taking new members.");
      if ((await tx.clanMember.count({ where: { clanId: clan.id } })) >= CLAN_MAX_MEMBERS) throw new ApiError(409, "clan_full", `This clan is full (${CLAN_MAX_MEMBERS} captains).`);
      await tx.clanMember.create({ data: { userId, clanId: clan.id, role: "MEMBER" } });
    });
  } catch (err) {
    if (uniqueViolationTarget(err)) throw new ApiError(409, "already_in_clan", "Leave your clan before joining another.");
    throw err;
  }
}

/** Leaves the clan. A leader hands over to the longest-serving officer (else member); the last captain out disbands it. */
export async function leaveClan(userId: string) {
  await getDb().$transaction(async (tx) => {
    const me = await tx.clanMember.findUnique({ where: { userId } });
    if (!me) throw new ApiError(404, "not_in_clan", "You're not in a clan.");
    await lockClan(tx, me.clanId);
    await tx.clanMember.delete({ where: { userId } });
    if (me.role !== "LEADER") return;
    const next =
      (await tx.clanMember.findFirst({ where: { clanId: me.clanId, role: "OFFICER" }, orderBy: [{ joinedAt: "asc" }, { userId: "asc" }] })) ??
      (await tx.clanMember.findFirst({ where: { clanId: me.clanId }, orderBy: [{ joinedAt: "asc" }, { userId: "asc" }] }));
    if (next) await tx.clanMember.update({ where: { userId: next.userId }, data: { role: "LEADER" } });
    else await tx.clan.delete({ where: { id: me.clanId } });
  });
}

/** The leader changes the clan's description, flag or whether it takes new members. */
export async function updateClan(userId: string, tag: string, patch: z.infer<typeof updateClanSchema>) {
  const clan = await findClan(tag);
  const me = await getDb().clanMember.findUnique({ where: { userId } });
  if (!me || me.clanId !== clan.id || me.role !== "LEADER") throw new ApiError(403, "not_leader", "Only the clan's leader can change it.");
  await getDb().clan.update({ where: { id: clan.id }, data: patch });
}

/**
 * Acts on a member: the leader promotes members to officers, demotes officers, removes anyone and can hand the clan
 * over (`make_leader`, the old leader becomes an officer); officers can remove members.
 */
export async function memberAction(actorId: string, tag: string, key: string, action: MemberAction) {
  const clan = await findClan(tag);
  await getDb().$transaction(async (tx) => {
    await lockClan(tx, clan.id);
    const me = await tx.clanMember.findUnique({ where: { userId: actorId } });
    if (!me || me.clanId !== clan.id) throw new ApiError(403, "not_in_this_clan", "You're not in this clan.");
    const members = await tx.clanMember.findMany({ where: { clanId: clan.id } });
    const target = members.find((m) => memberKey(m.userId) === key);
    if (!target) throw new ApiError(404, "member_not_found", "That captain isn't in this clan.");
    if (target.userId === actorId) throw new ApiError(400, "not_yourself", "Use Leave to leave your clan.");
    const leader = me.role === "LEADER";
    const allowed =
      (action === "kick" && (leader || (me.role === "OFFICER" && target.role === "MEMBER"))) ||
      (action === "promote" && leader && target.role === "MEMBER") ||
      (action === "demote" && leader && target.role === "OFFICER") ||
      (action === "make_leader" && leader);
    if (!allowed) throw new ApiError(403, "not_allowed", "You can't do that in this clan.");
    if (action === "kick") await tx.clanMember.delete({ where: { userId: target.userId } });
    else if (action === "promote") await tx.clanMember.update({ where: { userId: target.userId }, data: { role: "OFFICER" } });
    else if (action === "demote") await tx.clanMember.update({ where: { userId: target.userId }, data: { role: "MEMBER" } });
    else {
      // hand over: the old leader steps down first (one leader per clan is a database rule)
      await tx.clanMember.update({ where: { userId: actorId }, data: { role: "OFFICER" } });
      await tx.clanMember.update({ where: { userId: target.userId }, data: { role: "LEADER" } });
    }
  });
}
