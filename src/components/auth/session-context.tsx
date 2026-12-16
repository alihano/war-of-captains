"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { SessionView } from "@/lib/auth/view";
import { api } from "@/lib/client/api";
import type { PublicConfig } from "@/lib/public-config";

interface SessionContextValue {
  session: SessionView;
  setSession: (s: SessionView) => void;
  refresh: () => Promise<SessionView>;
  signOut: () => Promise<void>;
  config: PublicConfig;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}

/** Holds the server-verified session view. Initial value is rendered on the server (no flash). */
export function SessionProvider({
  initial,
  config,
  children,
}: {
  initial: SessionView;
  config: PublicConfig;
  children: React.ReactNode;
}) {
  const [session, setSession] = useState<SessionView>(initial);

  const refresh = useCallback(async () => {
    const res = await api<{ session: SessionView }>("/api/auth/session");
    setSession(res.session);
    return res.session;
  }, []);

  const signOut = useCallback(async () => {
    await api("/api/auth/signout", { method: "POST", json: {} });
    setSession({ wallet: null, captain: null, isAdmin: false });
  }, []);

  const value = useMemo(() => ({ session, setSession, refresh, signOut, config }), [session, refresh, signOut, config]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
