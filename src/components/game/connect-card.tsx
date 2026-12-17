"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/auth/session-context";
import { useStellarAccount } from "@/components/auth/stellar-account";
import { SpinnerIcon } from "@/components/ui/icons";
import type { SessionView } from "@/lib/auth/view";
import { api, ClientApiError } from "@/lib/client/api";
import { passkeysSupported, rememberedPasskey } from "@/lib/client/passkey";
import { stellarErrorMessage, type PasskeyStep } from "@/lib/client/stellar";
import { shortAddress } from "@/lib/shared/format";

const STEPS: Record<PasskeyStep, string> = {
  create: "Follow your device's prompt to make your passkey…",
  open: "Opening your Stellar account (about 10 seconds)…",
  choose: "Choose your War of Captains passkey…",
  sign: "Confirm with your passkey to sign in…",
};

const never = () => () => undefined;

/**
 * Sign in to play: with a passkey (made on this device in a moment: no extension, no seed phrase, no fees) or with
 * Varial. Signing is free: nothing is submitted. The captain's island is kept on their account, then straight to the
 * game.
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

  // what this browser can do and which passkey it used last are known only in the browser (re-read on every render)
  const passkeys = useSyncExternalStore(never, passkeysSupported, () => true) && config.passkeys;
  const remembered = useSyncExternalStore(never, () => rememberedPasskey() !== null, () => false);
  const createPasskey = () => run(STEPS.create, () => stellar.createPasskey((s) => setBusy(STEPS[s])));
  const signInWithPasskey = (another: boolean) => run(another ? STEPS.choose : STEPS.sign, () => stellar.signInWithPasskey(another, (s) => setBusy(STEPS[s])));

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
            {passkeys ? (
              <>
                {remembered ? (
                  <button type="button" className="btn btn-gold w-full" disabled={!!busy} onClick={() => void signInWithPasskey(false)}>
                    Sign in with your passkey
                  </button>
                ) : null}
                <button type="button" className={`btn w-full ${remembered ? "btn-ghost" : "btn-gold"}`} disabled={!!busy} onClick={() => void createPasskey()}>
                  New captain with a passkey
                </button>
                <button type="button" className="btn btn-ghost w-full" disabled={!!busy} onClick={() => void signInWithPasskey(true)}>
                  {remembered ? "Use another passkey" : "I have a passkey"}
                </button>
                <p className="pb-2 pt-1 text-xs text-mist">
                  Your fingerprint, face or PIN is your key: no wallet, no seed phrase, no fees. Your device asks twice, once to make the
                  passkey and once to sign in.
                </p>
              </>
            ) : null}
            <button type="button" className={`btn w-full ${passkeys ? "btn-ghost" : "btn-gold"}`} disabled={!!busy} onClick={() => void run("Check Varial…", () => stellar.useFreighter())}>
              Sign in with Varial
            </button>
            <p className="pt-1 text-xs text-mist">
              Prefer a wallet?{" "}
              <a href="https://www.freighter.app/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-cream">
                Install Varial
              </a>{" "}
              (formerly Freighter){testnet ? ", create an account and switch it to Testnet" : ""}.
            </p>
          </>
        )}
        {busy ? (
          <p className="flex items-center justify-center gap-2 text-sm text-cream" role="status">
            <SpinnerIcon className="size-4 shrink-0" /> {busy}
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-[#ff8a7a]" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <a href="/play" className="mt-6 inline-block text-xs text-mist underline underline-offset-2 hover:text-cream">
        Back to the game
      </a>
    </div>
  );
}
