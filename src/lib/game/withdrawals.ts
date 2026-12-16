import "server-only";
import { z } from "zod";
import { CFG } from "@/components/game/game-state";
import { getDb } from "@/lib/db/prisma";
import { ApiError } from "@/lib/http";
import { withIsland, type IslandUser } from "@/lib/game/island";
import { treasury, treasuryReady } from "@/lib/stellar/gold";

/**
 * Gold withdrawals. A captain takes Gold out as the Gold token:
 *
 *  - only to the Stellar account they signed in with (no address is ever typed, so a stolen session can't send it
 *    elsewhere);
 *  - the Gold leaves the island in the same transaction that records the withdrawal; a payout that fails comes back;
 *  - the flat claim fee (CFG.claimTax, now 0) is kept; the rest is sent by the treasury (STELLAR_TREASURY_SECRET);
 *  - limits: per withdrawal, per captain a day, for everyone a day, and the admin approves anything above a size;
 *  - a payout's transaction hash is saved BEFORE it is broadcast, so it is never sent twice. A Stellar transaction
 *    carries a deadline: one not on the network after its deadline can never land, so it goes back in the queue.
 *
 * Limits from WITHDRAW_LIMITS (JSON, all in Gold), e.g.
 *   WITHDRAW_LIMITS={"open":true,"minGold":1000,"maxGold":1000000,"userDailyGold":2000000,"totalDailyGold":20000000,"reviewAboveGold":500000}
 * Open by default on testnet; on mainnet only when WITHDRAW_LIMITS says open. Always closed without the treasury key.
 */
const limitsSchema = z.object({
  open: z.boolean().optional(),
  minGold: z.number().int().min(1).default(1_000),
  maxGold: z.number().int().min(1).default(1_000_000),
  userDailyGold: z.number().int().min(1).default(2_000_000),
  totalDailyGold: z.number().int().min(1).default(20_000_000),
  reviewAboveGold: z.number().int().min(1).default(500_000),
});
export type WithdrawLimits = z.infer<typeof limitsSchema>;

export function withdrawLimits(): WithdrawLimits {
  try {
    return limitsSchema.parse(JSON.parse(process.env.WITHDRAW_LIMITS || "{}"));
  } catch {
    return limitsSchema.parse({});
  }
}

/** Open only when everything a payout needs is there. */
export function withdrawalsOpen(): { open: true; limits: WithdrawLimits } | { open: false; reason: string } {
  const limits = withdrawLimits();
  const open = limits.open ?? process.env.STELLAR_NETWORK !== "mainnet";
  if (!open || !treasuryReady()) return { open: false, reason: "Withdrawals are closed for now." };
  return { open: true, limits };
}

export const FEE_BP = CFG.claimTax.bp;
/** What a withdrawal of `gold` sends: the fee kept and the Gold token amount sent. */
export function quoteWithdrawal(gold: number) {
  const g = BigInt(Math.floor(gold));
  const feeGold = (g * BigInt(FEE_BP) + 9_999n) / 10_000n;
  return { feeGold, amount: g - feeGold };
}

const DAY_MS = 86_400_000;
const LIVE = ["pending", "review", "sending", "sent"];

/** A captain asks to take `gold` out. Returns the island and the withdrawal. */
export async function requestWithdrawal(user: IslandUser, gold: number) {
  const w = withdrawalsOpen();
  if (!w.open) throw new ApiError(503, "withdrawals_closed", w.reason);
  const { limits } = w;
  const g = Math.floor(gold);
  if (!(g >= limits.minGold)) throw new ApiError(400, "withdraw_too_small", `The smallest withdrawal is ${limits.minGold.toLocaleString("en-US")} Gold.`);
  if (g > limits.maxGold) throw new ApiError(400, "withdraw_too_big", `At most ${limits.maxGold.toLocaleString("en-US")} Gold in one withdrawal.`);
  const since = new Date(Date.now() - DAY_MS);
  const db = getDb();
  const [mine, all] = await Promise.all([
    db.gameWithdrawal.aggregate({ _sum: { gold: true }, where: { userId: user.id, createdAt: { gte: since }, status: { in: LIVE } } }),
    db.gameWithdrawal.aggregate({ _sum: { gold: true }, where: { createdAt: { gte: since }, status: { in: LIVE } } }),
  ]);
  if (Number(mine._sum.gold ?? 0n) + g > limits.userDailyGold) {
    throw new ApiError(429, "withdraw_daily_limit", `You can withdraw up to ${limits.userDailyGold.toLocaleString("en-US")} Gold a day.`);
  }
  if (Number(all._sum.gold ?? 0n) + g > limits.totalDailyGold) {
    throw new ApiError(429, "withdraw_busy", "Today's withdrawals are full. Try again tomorrow.");
  }
  const q = quoteWithdrawal(g);
  if (q.amount <= 0n) throw new ApiError(400, "withdraw_too_small", "That's too little to send.");
  let id = "";
  const out = await withIsland(user, { type: "withdraw", gold: g }, {
    after: async (tx, result) => {
      if (!result?.ok) return;
      const row = await tx.gameWithdrawal.create({
        data: { userId: user.id, toAddress: user.walletAddress, gold: BigInt(g), amount: q.amount.toString(), feeGold: q.feeGold, status: g > limits.reviewAboveGold ? "review" : "pending" },
      });
      id = row.id;
    },
  });
  if (!out.result?.ok) throw new ApiError(400, "withdraw_refused", out.result && !out.result.ok ? out.result.error : "Not enough Gold.");
  return { out, id };
}

/** The Gold of a withdrawal that won't be paid goes back to its captain's island. */
async function refund(id: string, status: "failed" | "rejected", note: string) {
  const db = getDb();
  const row = await db.gameWithdrawal.findUnique({ where: { id }, include: { user: true } });
  if (!row || row.status === "failed" || row.status === "rejected" || row.status === "sent") return;
  await withIsland({ id: row.userId, walletAddress: row.user.walletAddress }, { type: "refund", gold: Number(row.gold), note }, {
    before: async (tx) => {
      // the status changes in the same transaction as the refund: a withdrawal is refunded once
      const n = await tx.gameWithdrawal.updateMany({ where: { id, status: row.status }, data: { status, note } });
      if (n.count !== 1) throw new ApiError(409, "withdraw_changed", "That withdrawal changed meanwhile.");
    },
  });
}

/** A sent payout's deadline (unix seconds), kept in its note so the queue knows when an unseen one can never land. */
const DEADLINE = /deadline:(\d+)/;

/**
 * Works through the queue: confirms payouts already sent, then pays the oldest waiting ones, one at a time. Each row
 * is claimed atomically (pending → sending), so two runs never take the same one. Safe to call often.
 */
export async function processWithdrawals(max = 10) {
  const w = withdrawalsOpen();
  if (!w.open) return { sent: 0 };
  const db = getDb();
  // 1) payouts already broadcast: their fate
  for (const row of await db.gameWithdrawal.findMany({ where: { status: "sending", txHash: { not: null } }, take: 20 })) {
    const st = await treasury.status(row.txHash!).catch(() => "unknown" as const);
    if (st === "success") await db.gameWithdrawal.update({ where: { id: row.id }, data: { status: "sent", note: null } });
    else if (st === "failed") await refund(row.id, "failed", "the payout transaction failed on the network");
    else {
      const deadline = Number(DEADLINE.exec(row.note ?? "")?.[1] ?? 0);
      // past its deadline (and a margin) and never seen: it can't land any more, so it is sent again
      if (deadline && Date.now() / 1000 > deadline + 120) {
        await db.gameWithdrawal.updateMany({ where: { id: row.id, status: "sending", txHash: row.txHash }, data: { status: "pending", txHash: null, note: "payout expired unsent, queued again" } });
      } else if (!deadline && Date.now() - row.updatedAt.getTime() > 15 * 60_000) {
        await db.gameWithdrawal.update({ where: { id: row.id }, data: { status: "review", note: "payout not seen on the network after 15 min — check the hash before approving again" } });
      }
    }
  }
  // a claimed one with no hash was never signed into a saved transaction (the hash is saved before any broadcast): it
  // goes back in the queue (the server stopped between the claim and the send)
  await db.gameWithdrawal.updateMany({ where: { status: "sending", txHash: null, updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } }, data: { status: "pending", note: "back in the queue after a restart" } });
  // 2) the waiting ones
  let sent = 0;
  for (let i = 0; i < max; i++) {
    const [row] = await db.$queryRaw<{ id: string; to_address: string; amount: string }[]>`
      UPDATE game_withdrawals SET status = 'sending', updated_at = now()
      WHERE id = (SELECT id FROM game_withdrawals WHERE status = 'pending' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, to_address, amount`;
    if (!row) break;
    const amount = BigInt(row.amount);
    try {
      if ((await treasury.balance()) < amount) {
        await db.gameWithdrawal.update({ where: { id: row.id }, data: { status: "pending", note: "waiting: the treasury is low" } });
        break;
      }
      const tx = await treasury.transfer(row.to_address, amount);
      // the hash is kept before the transaction is broadcast: it can never be sent twice
      await db.gameWithdrawal.update({ where: { id: row.id }, data: { txHash: tx.hash, note: `deadline:${tx.maxTime}` } });
      try {
        await tx.broadcast();
        sent++;
      } catch {
        // maybe it went, maybe not: the hash and the deadline decide on the next run
      }
    } catch (err) {
      // nothing was signed or saved: back in the queue
      await db.gameWithdrawal.update({ where: { id: row.id }, data: { status: "pending", note: `retrying: ${String((err as Error)?.message ?? err).slice(0, 200)}` } }).catch(() => undefined);
      break;
    }
  }
  return { sent };
}

/** The admin's decisions: approve (into the queue), reject (Gold back). */
export async function reviewWithdrawal(id: string, action: "approve" | "reject", note: string) {
  const db = getDb();
  if (action === "approve") {
    const n = await db.gameWithdrawal.updateMany({ where: { id, status: "review", txHash: null }, data: { status: "pending", note: note || "approved" } });
    if (n.count !== 1) throw new ApiError(409, "withdraw_not_reviewable", "Only a withdrawal under review that was never sent can be approved.");
    return;
  }
  await refund(id, "rejected", note || "rejected by the admin");
}
