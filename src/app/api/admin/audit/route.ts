import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/guard";
import { recentAudit } from "@/lib/admin/moderation";
import { jsonPrivate, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/** GET /api/admin/audit?userId= — recent append-only audit events. */
export const GET = withApi(async (req: NextRequest) => {
  await requireAdmin(req);
  const userId = req.nextUrl.searchParams.get("userId") ?? undefined;
  const valid = userId && z.uuid().safeParse(userId).success ? userId : undefined;
  return jsonPrivate({ ok: true, events: await recentAudit({ userId: valid, limit: 200 }) });
});
