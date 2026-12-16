import type { Metadata } from "next";
import { Jersey_10 } from "next/font/google";
import { cookies } from "next/headers";
import { GameRoot } from "@/components/game/game-root";
import { AppProviders } from "@/components/providers/app-providers";
import { getSessionByToken, sessionCookieName } from "@/lib/auth/session";
import { buildSessionView, EMPTY_SESSION_VIEW, type SessionView } from "@/lib/auth/view";
import { getPublicConfig } from "@/lib/public-config";
import "./game.css";

// Jersey 10: a pixel face that stays legible at UI sizes (single weight — see .g-pixel in game.css)
const pixel = Jersey_10({ subsets: ["latin"], weight: "400", variable: "--font-pixel", display: "swap" });

export const metadata: Metadata = {
  title: "Play — War of Captains",
  description: "War of Captains: your own pirate island, ships and treasure voyages, played with Gold on Stellar.",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

/**
 * Game section (/play, /fleet, /expeditions, /shipyard, /vault, /harbors). The island stays mounted while these
 * routes change; each page only selects which panel is open.
 */
export default async function GameLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const cookieStore = await cookies();
  let session: SessionView = EMPTY_SESSION_VIEW;
  try {
    session = await getSessionByToken(cookieStore.get(sessionCookieName())?.value).then(buildSessionView);
  } catch (err) {
    console.error("[game] session failed:", err instanceof Error ? err.message : err);
  }
  return (
    <AppProviders initialSession={session} config={getPublicConfig()}>
      <div className={pixel.variable}>
        <GameRoot />
        {children}
      </div>
    </AppProviders>
  );
}
