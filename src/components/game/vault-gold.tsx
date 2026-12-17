"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/auth/session-context";
import { useStellarAccount } from "@/components/auth/stellar-account";
import { fmt } from "@/components/game/ui";
import type { IslandReply, IslandGame } from "@/components/game/use-island-game";
import { goldBalance, stellarErrorMessage } from "@/lib/client/stellar";
import { shortAddress } from "@/lib/shared/format";

interface WithdrawInfo {
  open: boolean;
  reason?: string;
  feeBp: number;
  minGold?: number;
  maxGold?: number;
  userDailyGold?: number;
  explorer?: string;
  withdrawals: { id: string; gold: number; feeGold: number; amount: string; status: string; txHash: string | null; at: string }[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errorOf = (body: unknown, fallback: string): string =>
  (body && typeof body === "object" && "error" in body ? (body as { error?: { message?: string } }).error?.message : undefined) || fallback;

/**
 * Gold on Stellar: the Gold token in the captain's own account, brought into the Vault (a transfer to the game's
 * treasury, credited once the network has it) and taken out again (sent by the treasury, less the claim fee if one is set). On
 * testnet the faucet gives test Gold once a day.
 */
export function VaultGold({ game }: { game: IslandGame }) {
  const { config, session } = useSession();
  const stellar = useStellarAccount();
  const net = config.stellar;
  const testnet = net.network === "testnet";
  const [balance, setBalance] = useState<bigint | null>(null);
  const [amount, setAmount] = useState("");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [wd, setWd] = useState<WithdrawInfo | null>(null);
  const live = useRef(true);

  const account = stellar.account && stellar.account.address === session.wallet?.address ? stellar.account : null;
  const address = session.wallet?.address ?? null;

  const refresh = useCallback(async () => {
    if (!address) return;
    goldBalance(net, address)
      .then((b) => live.current && setBalance(b))
      .catch(() => live.current && setBalance(null));
    fetch("/api/game/withdraw", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<WithdrawInfo>) : null))
      .then((d) => live.current && d && setWd(d))
      .catch(() => undefined);
  }, [address, net]);

  useEffect(() => {
    live.current = true;
    void refresh();
    return () => {
      live.current = false;
    };
  }, [refresh]);

  if (game.mode !== "server" || !address) {
    return <p className="mt-2 text-xs opacity-80">Sign in with your Stellar account to bring Gold in and take it out: Gold is kept on your account.</p>;
  }

  async function credit(hash: string) {
    for (let i = 0; i < 40 && live.current; i++) {
      setBusy(i === 0 ? "Checking the transaction…" : "Waiting for the network…");
      const res = await fetch("/api/game/deposit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ txHash: hash }) }).catch(() => null);
      if (!res || res.status === 202) {
        await sleep(3000);
        continue;
      }
      const body = (await res.json().catch(() => null)) as (IslandReply & { credited: number; already?: boolean }) | null;
      setBusy(null);
      if (res.ok && body && "state" in body) {
        game.adopt(body);
        setDone(body.already ? "That deposit was already in your Vault." : `+${fmt(body.credited)} Gold in your Vault.`);
        setAmount("");
        void refresh();
        return;
      }
      setError(errorOf(body, "The deposit couldn't be checked. Please try again."));
      return;
    }
    setBusy(null);
    setError(`Not on the network yet. Transaction: ${hash}`);
  }

  async function deposit() {
    if (!account) return;
    const n = BigInt(Math.floor(Number(amount)));
    if (n <= 0n) return;
    setError(null);
    setDone(null);
    try {
      setBusy(account.kind === "passkey" ? "Confirm with your passkey…" : "Confirm in Varial…");
      const hash = await account.sendGold(net.treasuryAddress, n);
      await credit(hash);
    } catch (err) {
      setBusy(null);
      setError(stellarErrorMessage(err));
    }
  }

  async function faucet() {
    setError(null);
    setDone(null);
    setBusy("Minting test Gold to your account…");
    try {
      const res = await fetch("/api/game/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const body = (await res.json().catch(() => null)) as { gold?: number } | null;
      if (!res.ok) throw new Error(errorOf(body, "The faucet didn't answer."));
      // the mint lands in a ledger or two
      await sleep(6000);
      setDone(`+${fmt(body?.gold ?? 0)} test Gold in your Stellar account. Bring it into the Vault below.`);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The faucet didn't answer.");
    } finally {
      setBusy(null);
    }
  }

  async function withdraw() {
    const g = Math.floor(Number(out));
    if (!(g > 0)) return;
    setError(null);
    setDone(null);
    setBusy("Sending your withdrawal…");
    try {
      const res = await fetch("/api/game/withdraw", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ gold: g }) });
      const body = (await res.json().catch(() => null)) as IslandReply | null;
      if (!res.ok || !body || !("state" in body)) throw new Error(errorOf(body, "The withdrawal didn't go through."));
      game.adopt(body);
      setOut("");
      setDone("Withdrawal on its way to your Stellar account.");
      await sleep(6000);
      void refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The withdrawal didn't go through.");
    } finally {
      setBusy(null);
    }
  }

  const fee = wd ? wd.feeBp / 100 : 0;
  const want = Math.floor(Number(amount));
  return (
    <div className="mt-2 space-y-2 rounded border border-[#b89a5c] bg-[#f8ecd2]/60 p-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span>
          Stellar account <span className="font-mono">{shortAddress(address)}</span>
        </span>
        <span className="g-num">{balance === null ? "…" : `${fmt(Number(balance))} Gold`}</span>
      </div>

      {testnet ? (
        <button type="button" className="g-btn w-full text-sm" disabled={!!busy} onClick={() => void faucet()}>
          Get test Gold (once a day)
        </button>
      ) : null}

      <div>
        <p className="text-sm font-semibold">Bring Gold in</p>
        {account ? (
          <div className="mt-1 flex gap-1.5">
            <input
              inputMode="numeric"
              className="min-w-0 flex-1 rounded border border-[#b89a5c] bg-white/80 px-2 py-1 text-sm"
              placeholder="Amount of Gold"
              aria-label="Amount of Gold to bring in"
              value={amount}
              disabled={!!busy}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))}
            />
            <button type="button" className="g-btn px-3 text-sm" disabled={!!busy || !(want > 0) || (balance !== null && BigInt(want) > balance)} onClick={() => void deposit()}>
              Deposit
            </button>
          </div>
        ) : (
          <p className="text-xs opacity-80">
            {stellar.restoring ? "Connecting your account…" : (
              <>
                Reconnect your account to send Gold: <a className="underline" href="/connect">sign in again</a>.
              </>
            )}
          </p>
        )}
      </div>

      <div>
        <p className="text-sm font-semibold">Take Gold out</p>
        {wd?.open ? (
          <>
            <div className="mt-1 flex gap-1.5">
              <input
                inputMode="numeric"
                className="min-w-0 flex-1 rounded border border-[#b89a5c] bg-white/80 px-2 py-1 text-sm"
                placeholder={`From ${fmt(wd.minGold ?? 0)} Gold`}
                aria-label="Amount of Gold to withdraw"
                value={out}
                disabled={!!busy}
                onChange={(e) => setOut(e.target.value.replace(/[^0-9]/g, ""))}
              />
              <button type="button" className="g-btn px-3 text-sm" disabled={!!busy || !(Number(out) > 0)} onClick={() => void withdraw()}>
                Withdraw
              </button>
            </div>
            <p className="mt-1 text-xs opacity-80">
              {fee > 0 ? `Sent to the account you signed in with, less a ${fee} % fee.` : "Sent in full to the account you signed in with, no fee."} Up to {fmt(wd.userDailyGold ?? 0)} Gold a day. Gold earned in the game stays in the game.
            </p>
          </>
        ) : (
          <p className="text-xs opacity-80">{wd?.reason ?? "Withdrawals are closed for now."}</p>
        )}
        {wd?.withdrawals.length ? (
          <ul className="mt-1 space-y-0.5 text-xs">
            {wd.withdrawals.slice(0, 5).map((w) => (
              <li key={w.id} className="flex justify-between gap-2">
                <span>
                  {fmt(w.gold)} Gold · {w.status}
                </span>
                {w.txHash && wd.explorer ? (
                  <a className="underline" href={`${wd.explorer}/tx/${w.txHash}`} target="_blank" rel="noreferrer">
                    view
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {busy ? <p className="text-xs font-semibold">{busy}</p> : null}
      {done ? <p className="text-xs font-semibold text-[#2f6b2a]">{done}</p> : null}
      {error ? <p className="break-all text-xs text-[#8a2a1a]">{error}</p> : null}
    </div>
  );
}
