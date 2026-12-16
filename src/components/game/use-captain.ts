"use client";

import { useCallback, useEffect, useState } from "react";

/** The signed-in captain as the game sees them (GET /api/game/me). */
export interface CaptainInfo {
  signedIn: boolean;
  /** The server couldn't be reached: the island plays on; clans and leaderboards wait. */
  offline?: boolean;
  captain?: { displayName: string };
  standing?: { diamonds: number; islandLevel: number; voyages: number; rank: number | null };
  clan?: { tag: string; role: "LEADER" | "OFFICER" | "MEMBER" } | null;
}

/** An API error's message, or a generic one. */
export async function apiError(res: Response) {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body.error?.message ?? "Something went wrong — please try again.";
  } catch {
    return "Something went wrong — please try again.";
  }
}

/**
 * Who is playing. The leaderboards' numbers come from the island kept on the server,
 * never from this browser.
 */
export function useCaptain() {
  const [info, setInfo] = useState<CaptainInfo | null>(null);
  // bumped to fetch the captain again (after joining, leaving or founding a clan)
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let live = true;
    fetch("/api/game/me", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as CaptainInfo) : { signedIn: false, offline: true }))
      .then((d) => live && setInfo(d))
      .catch(() => live && setInfo({ signedIn: false, offline: true }));
    return () => {
      live = false;
    };
  }, [version]);

  return { info, refresh };
}
