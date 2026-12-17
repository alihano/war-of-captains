"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSession } from "@/components/auth/session-context";
import type { SessionView } from "@/lib/auth/view";
import { api } from "@/lib/client/api";
import {
  connectFreighter,
  connectPasskeyAccount,
  createPasskeyAccount,
  restoreAccount,
  type PasskeyStep,
  type StellarAccount,
} from "@/lib/client/stellar";

interface StellarAccountValue {
  /** The account connected in this browser (it signs); null until connected or restored. */
  account: StellarAccount | null;
  restoring: boolean;
  /** Makes a passkey on this device, with a new Stellar account, and signs in with it. */
  createPasskey(onStep: (step: PasskeyStep) => void): Promise<SessionView>;
  /** Signs in with the passkey used last here, or with `another` one chosen on the device. */
  signInWithPasskey(another: boolean, onStep: (step: PasskeyStep) => void): Promise<SessionView>;
  useFreighter(): Promise<SessionView>;
  disconnect(): Promise<void>;
}

const Ctx = createContext<StellarAccountValue | null>(null);

export function useStellarAccount() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStellarAccount must be used inside <StellarAccountProvider>");
  return v;
}

interface Challenge {
  authEntry: string;
  validUntilLedger: number;
}

/**
 * Connects a Stellar account and signs in with it: the server hands out a one-time sign-in request, the account signs
 * it with a passkey or in Varial (free: nothing is submitted), and the server checks it on the network.
 */
export function StellarAccountProvider({ children }: { children: React.ReactNode }) {
  const { config, setSession, session } = useSession();
  const net = config.stellar;
  const [account, setAccount] = useState<StellarAccount | null>(null);
  const [restoring, setRestoring] = useState(true);

  useEffect(() => {
    let live = true;
    restoreAccount(net)
      .then((a) => live && setAccount(a))
      .finally(() => live && setRestoring(false));
    return () => {
      live = false;
    };
  }, [net]);

  const signIn = useCallback(
    async (a: StellarAccount): Promise<SessionView> => {
      setAccount(a);
      // already signed in with this account: nothing to sign
      if (session.wallet?.address === a.address) return session;
      const { challenge } = await api<{ challenge: Challenge }>("/api/auth/stellar/challenge", { json: { address: a.address } });
      const authEntry = await a.signAuthEntry(challenge.authEntry, challenge.validUntilLedger);
      const res = await api<{ session: SessionView }>("/api/auth/stellar/verify", { json: { authEntry } });
      setSession(res.session);
      return res.session;
    },
    [session, setSession],
  );

  const value = useMemo<StellarAccountValue>(
    () => ({
      account,
      restoring,
      createPasskey: async (onStep) => signIn(await createPasskeyAccount(net, onStep)),
      signInWithPasskey: async (another, onStep) => signIn(await connectPasskeyAccount(net, another, onStep)),
      useFreighter: async () => signIn(await connectFreighter(net)),
      disconnect: async () => {
        await account?.disconnect();
        setAccount(null);
      },
    }),
    [account, restoring, net, signIn],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
