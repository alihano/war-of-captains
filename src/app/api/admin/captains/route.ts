import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/guard";
import { listUsers, moderateUser, MODERATION_ACTIONS, USER_FILTERS } from "@/lib/admin/moderation";
import { assertSameOrigin, jsonPrivate, readJson, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/** GET /api/admin/captains?filter=&q=&page= — the captains, newest first. */
export const GET = withApi(async (req: NextRequest) => {
  await requireAdmin(req);
  const p = req.nextUrl.searchParams;
  const filter = z.enum(USER_FILTERS).catch("all").parse(p.get("filter") ?? "all");
  const page = z.coerce.number().int().min(1).max(10_000).catch(1).parse(p.get("page") ?? "1");
  const q = (p.get("q") ?? "").slice(0, 64);
  return jsonPrivate({ ok: true, ...(await listUsers({ filter, q, page })) });
});

/** POST /api/admin/captains { id, action: ban | unban | delete, note? } */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  const { actor } = await requireAdmin(req);
  const { id, action, note } = await readJson(req, z.object({ id: z.uuid(), action: z.enum(MODERATION_ACTIONS), note: z.string().max(500).optional() }));
  await moderateUser(id, action, actor, note);
  return jsonPrivate({ ok: true });
});
