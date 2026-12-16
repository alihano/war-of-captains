import type { NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/prisma";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

async function requireCaptain(req: NextRequest) {
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in first.");
  return session.user;
}

const view = (u: { id: string; name: string; walletAddress: string; createdAt: Date; deletionRequestedAt: Date | null }) => ({
  id: u.id,
  name: u.name,
  address: u.walletAddress,
  joinedAt: u.createdAt.toISOString(),
  deletionRequested: Boolean(u.deletionRequestedAt),
});

/** GET /api/me — the signed-in captain's own profile. */
export const GET = withApi(async (req: NextRequest) => {
  enforceRateLimit("me", clientIp(req), RATE_RULES.privateReadIp);
  return jsonPrivate({ ok: true, captain: view(await requireCaptain(req)) });
});

const patchSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9 #'._-]+$/, "Use letters, numbers, spaces and # ' . _ - only."),
});

/** PATCH /api/me — renames the captain (the name shown on leaderboards and clan rosters). */
export const PATCH = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("me-update", clientIp(req), RATE_RULES.mutateIp);
  const user = await requireCaptain(req);
  const { name } = await readJson(req, patchSchema);
  if (name === user.name) return jsonPrivate({ ok: true, captain: view(user) });
  const updated = await getDb().user.update({ where: { id: user.id }, data: { name } });
  await writeAudit({ action: "NAME_CHANGED", userId: user.id, actor: "user" });
  return jsonPrivate({ ok: true, captain: view(updated) });
});
