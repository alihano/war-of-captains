import { runAfterResponse } from "@/lib/background";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/guard";
import { getDb } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { processWithdrawals, reviewWithdrawal, withdrawalsOpen } from "@/lib/game/withdrawals";
import { treasury } from "@/lib/stellar/gold";
import { assertSameOrigin, jsonPrivate, readJson, withApi } from "@/lib/http";

export const dynamic = "force-dynamic";

/** GET /api/admin/withdrawals — the treasury and the latest withdrawals (those waiting for review first). */
export const GET = withApi(async (req: NextRequest) => {
  await requireAdmin(req);
  const w = withdrawalsOpen();
  const { stellar } = getConfig();
  const balance = await treasury.balance().catch(() => null);
  const rows = await getDb().gameWithdrawal.findMany({ orderBy: [{ createdAt: "desc" }], take: 200, include: { user: { select: { name: true } } } });
  const order = (s: string) => (s === "review" ? 0 : s === "pending" || s === "sending" ? 1 : 2);
  rows.sort((a, b) => order(a.status) - order(b.status));
  return jsonPrivate({
    ok: true,
    open: w.open,
    reason: w.open ? null : w.reason,
    payout: stellar.treasuryAddress,
    payoutBalance: balance?.toString() ?? null,
    decimals: 0,
    explorer: stellar.explorer,
    withdrawals: rows.map((r) => ({ id: r.id, name: r.user.name, to: r.toAddress, gold: Number(r.gold), feeGold: Number(r.feeGold), amount: r.amount, status: r.status, txHash: r.txHash, note: r.note, at: r.createdAt.toISOString() })),
  });
});

/** POST /api/admin/withdrawals { id, action: approve | reject, note? } or { process: true } — the admin's decisions. */
export const POST = withApi(async (req: NextRequest) => {
  assertSameOrigin(req);
  await requireAdmin(req);
  const body = await readJson(req, z.union([z.object({ id: z.string().uuid(), action: z.enum(["approve", "reject"]), note: z.string().max(200).optional() }), z.object({ process: z.literal(true) })]));
  if ("process" in body) return jsonPrivate({ ok: true, ...(await processWithdrawals()) });
  await reviewWithdrawal(body.id, body.action, body.note ?? "");
  runAfterResponse(processWithdrawals);
  return jsonPrivate({ ok: true });
});
