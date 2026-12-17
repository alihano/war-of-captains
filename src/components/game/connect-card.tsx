"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/auth/session-context";
import { useStellarAccount } from "@/components/auth/stellar-account";
import { SpinnerIcon } from "@/components/ui/icons";
import type { SessionView } from "@/lib/auth/view";
import { api, ClientApiError } from "@/lib/client/api";
import { stellarErrorMessage } from "@/lib/client/stellar";
import { shortAddress } from "@/lib/shared/format";

/**
 * Sign in to play with Varial (formerly Freighter). Signing is free: nothing is submitted. The captain's island is kept
 * on their account, then straight to the game.
 */
export function ConnectCard() {
  const { session, setSession, config } = useSession();
  const router = useRouter();
  const stellar = useStellarAccount();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session.captain) router.replace("/play");
  }, [session.captain, router]);

  async function join() {
    const res = await api<{ session: SessionView }>("/api/game/join", { json: {} });
    setSession(res.session);
  }

  async function run(label: string, connect: () => Promise<SessionView>) {
    setBusy(label);
    setError(null);
    try {
      const s = await connect();
      if (!s.captain) {
        setBusy("Setting up your island…");
        await join();
      }
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : stellarErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const testnet = config.stellar.network === "testnet";
  const verified = session.wallet?.address ?? null;

  return (
    <div className="panel ornate mx-auto max-w-md p-6 text-center sm:p-8">
      <p className="kicker">War of Captains{testnet ? " · Testnet" : ""}</p>
      <h1 className="mt-1 font-display text-3xl font-bold tracking-wide text-cream">Sign in to play</h1>
      <p className="mt-2 text-sm text-mist">
        Your island, ships and Gold are kept on your Stellar account. Signing in is free: nothing is sent and no fee is paid.
      </p>

      <div className="mt-6 space-y-2">
        {session.captain ? (
          <p className="flex items-center justify-center gap-2 text-sm text-cream">
            <SpinnerIcon className="size-4" /> Setting sail…
          </p>
        ) : verified ? (
          <button type="button" className="btn btn-gold w-full" disabled={!!busy} onClick={() => void run("Setting up your island…", async () => session)}>
            {busy ? <SpinnerIcon className="size-4" /> : null}
            Play as {shortAddress(verified)}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-gold w-full" disabled={!!busy} onClick={() => void run("Check Varial…", () => stellar.useFreighter())}>
              {busy === "Check Varial…" ? <SpinnerIcon className="size-4" /> : null}
              Sign in with Varial
            </button>
            <p className="pt-1 text-xs text-mist">
              No wallet yet?{" "}
              <a href="https://www.freighter.app/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-cream">
                Install Varial
              </a>{" "}
              (formerly Freighter){testnet ? ", create an account and switch it to Testnet" : ""}.
            </p>
          </>
        )}
        {busy ? <p className="text-sm text-cream">{busy}</p> : null}
        {error ? <p className="text-sm text-[#ff8a7a]">{error}</p> : null}
      </div>

      <a href="/play" className="mt-6 inline-block text-xs text-mist underline underline-offset-2 hover:text-cream">
        Back to the game
      </a>
    </div>
  );
}
