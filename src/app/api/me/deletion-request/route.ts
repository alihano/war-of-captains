import type { NextRequest } from "next/server";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { getSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/prisma";
import { ApiError, assertSameOrigin, clientIp, enforceRateLimit, jsonPrivate, readJson, withApi } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ confirm: z.literal(true) });

/**
 * POST /api/me/deletion-request — the captain asks for their captain and data to be deleted.
 * An admin completes it (see /admin or `npm run admin`), which also removes the captain from the leaderboards.
 * Requests are audited.
 */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  enforceRateLimit("me-delete", clientIp(req), RATE_RULES.mutateIp);
  const session = await getSession(req);
  if (!session?.user) throw new ApiError(401, "not_registered", "Sign in first.");
  await readJson(req, bodySchema);
  let user = session.user;
  if (!user.deletionRequestedAt) {
    user = await getDb().user.update({ where: { id: user.id }, data: { deletionRequestedAt: new Date() } });
    await writeAudit({ action: "DELETION_REQUESTED", userId: user.id, actor: "user" });
  }
  return jsonPrivate({ ok: true, deletionRequested: Boolean(user.deletionRequestedAt) });
});
