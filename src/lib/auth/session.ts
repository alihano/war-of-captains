import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import type { Session, User } from "@/generated/prisma/client";
import { getDb, type Tx } from "@/lib/db/prisma";
import { getConfig } from "@/lib/env";
import { randomToken, sha256Hex } from "@/lib/security/crypto";

/**
 * Server-side sessions.
 *  - Cookie: opaque 256-bit random token, HttpOnly, SameSite=Lax, Secure + `__Host-` prefix on https.
 *  - DB stores only SHA-256(token), so a database leak does not leak live sessions.
 *  - Sessions without a captain are short-lived; sessions bound to a captain last longer. The token
 *    is rotated whenever privilege changes (sign-in, joining) to defeat session fixation.
 */

export const ANON_SESSION_TTL_MS = 6 * 60 * 60 * 1000;
export const USER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 10 * 60 * 1000;

export type SessionWithUser = Session & { user: User | null };

export function sessionCookieName(): string {
  return getConfig().cookieSecure ? "__Host-woc_session" : "woc_session";
}

function isTokenShape(value: string | undefined): value is string {
  return Boolean(value && /^[A-Za-z0-9_-]{43}$/.test(value));
}

/** Loads the current, unexpired session (or null). Never creates one. */
export async function getSession(req: NextRequest): Promise<SessionWithUser | null> {
  return getSessionByToken(req.cookies.get(sessionCookieName())?.value);
}

/** Same as getSession, for server components that read the cookie via next/headers. */
export async function getSessionByToken(token: string | undefined): Promise<SessionWithUser | null> {
  if (!isTokenShape(token)) return null;
  const db = getDb();
  const session = await db.session.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { user: true } });
  if (!session) return null;
  const now = Date.now();
  if (session.expiresAt.getTime() <= now) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (now - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } }).catch(() => {});
    if (session.userId) {
      await db.user.update({ where: { id: session.userId }, data: { lastSeenAt: new Date(now) } }).catch(() => {});
    }
  }
  return session;
}

export interface IssuedSession {
  session: SessionWithUser;
  /** New raw token to set on the response, if one was issued. */
  token?: string;
}

/** Returns the current session, creating an anonymous one if needed. */
export async function getOrCreateSession(req: NextRequest): Promise<IssuedSession> {
  const existing = await getSession(req);
  if (existing) return { session: existing };
  const token = randomToken(32);
  const session = await getDb().session.create({
    data: { tokenHash: sha256Hex(token), expiresAt: new Date(Date.now() + ANON_SESSION_TTL_MS) },
    include: { user: true },
  });
  return { session, token };
}

/**
 * Issues a fresh token for an existing session (privilege change) and optionally binds it to a
 * user, extending its lifetime. Returns the new raw token.
 */
export async function rotateSession(sessionId: string, opts: { userId?: string } = {}, tx?: Tx): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + (opts.userId ? USER_SESSION_TTL_MS : ANON_SESSION_TTL_MS));
  await (tx ?? getDb()).session.update({
    where: { id: sessionId },
    data: { tokenHash: sha256Hex(token), expiresAt, ...(opts.userId ? { userId: opts.userId } : {}) },
  });
  return { token, expiresAt };
}

export async function destroySession(sessionId: string) {
  await getDb().session.deleteMany({ where: { id: sessionId } });
}

export function setSessionCookie(res: NextResponse, token: string, expiresAt: Date) {
  res.cookies.set({
    name: sessionCookieName(),
    value: token,
    httpOnly: true,
    secure: getConfig().cookieSecure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    priority: "high",
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set({
    name: sessionCookieName(),
    value: "",
    httpOnly: true,
    secure: getConfig().cookieSecure,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

const ADMIN_FRESHNESS_MS = 12 * 60 * 60 * 1000;

/** Admin = a Stellar account proven in this session within 12h AND on the ADMIN_WALLET_ADDRESSES allowlist. */
export function isAdminSession(session: Pick<Session, "walletAddress" | "walletVerifiedAt"> | null): boolean {
  if (!session?.walletAddress || !session.walletVerifiedAt) return false;
  if (Date.now() - session.walletVerifiedAt.getTime() > ADMIN_FRESHNESS_MS) return false;
  return getConfig().adminWallets.has(session.walletAddress);
}
