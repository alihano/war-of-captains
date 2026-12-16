import "server-only";
import type { NextRequest } from "next/server";
import { getSession, isAdminSession } from "@/lib/auth/session";
import { ApiError, clientIp, enforceRateLimit } from "@/lib/http";
import { RATE_RULES } from "@/lib/security/rate-limit";

/**
 * Admin access = this session proved (signed in, within 12 h) control of a Stellar account listed in
 * ADMIN_WALLET_ADDRESSES. No query flags, headers or client state can grant it.
 */
export async function requireAdmin(req: NextRequest) {
  enforceRateLimit("admin", clientIp(req), RATE_RULES.adminIp);
  const session = await getSession(req);
  if (!session || !isAdminSession(session)) {
    throw new ApiError(403, "forbidden", "Admin access requires signing in with an allowlisted account.");
  }
  return { session, actor: `admin:${session.walletAddress}` };
}
