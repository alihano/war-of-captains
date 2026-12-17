import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ConnectCard } from "@/components/game/connect-card";
import { SiteHeader } from "@/components/home/site-header";
import { AppProviders } from "@/components/providers/app-providers";
import { getSessionByToken, sessionCookieName } from "@/lib/auth/session";
import { buildSessionView, EMPTY_SESSION_VIEW, type SessionView } from "@/lib/auth/view";
import { getPublicConfig } from "@/lib/public-config";

export const metadata: Metadata = {
  title: "Sign in — War of Captains",
  description: "Sign in with a passkey or Varial to play War of Captains on Stellar.",
  robots: { index: false },
};

export const dynamic = "force-dynamic";

/** /connect — sign in with a Stellar account, then back to the game. */
export default async function ConnectPage() {
  const cookieStore = await cookies();
  const config = getPublicConfig();
  let session: SessionView = EMPTY_SESSION_VIEW;
  try {
    session = await getSessionByToken(cookieStore.get(sessionCookieName())?.value).then(buildSessionView);
  } catch (err) {
    console.error("[connect] session failed:", err instanceof Error ? err.message : err);
  }
  return (
    <AppProviders initialSession={session} config={config}>
      <SiteHeader />
      <main className="sea-bg flex min-h-screen items-center justify-center bg-abyss px-4 pb-12 pt-24">
        <ConnectCard />
      </main>
    </AppProviders>
  );
}
