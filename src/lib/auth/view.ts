import "server-only";
import { isAdminSession, type SessionWithUser } from "@/lib/auth/session";

/** What the browser is allowed to know about its own session. */
export interface SessionView {
  /** The Stellar account this session proved. */
  wallet: { address: string } | null;
  captain: { id: string; name: string } | null;
  isAdmin: boolean;
}

export const EMPTY_SESSION_VIEW: SessionView = { wallet: null, captain: null, isAdmin: false };

export function buildSessionView(session: SessionWithUser | null): SessionView {
  if (!session) return EMPTY_SESSION_VIEW;
  return {
    wallet: session.walletAddress && session.walletVerifiedAt ? { address: session.walletAddress } : null,
    captain: session.user ? { id: session.user.id, name: session.user.name } : null,
    isAdmin: isAdminSession(session),
  };
}
