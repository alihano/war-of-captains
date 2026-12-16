"use client";

import { useEffect, useState } from "react";

interface Row {
  id: string;
  name: string;
  to: string;
  gold: number;
  feeGold: number;
  amount: string;
  status: string;
  txHash: string | null;
  note: string | null;
  at: string;
}
interface Data {
  open: boolean;
  reason: string | null;
  payout: string | null;
  payoutBalance: string | null;
  decimals: number;
  explorer: string | null;
  withdrawals: Row[];
}

const n = (x: number) => x.toLocaleString("en-US");

/**
 * Gold withdrawals for the admin: the treasury and what it holds, every withdrawal, and the ones above the review size
 * (or whose payout wasn't seen on the network) to approve or reject. Rejecting gives the Gold back.
 */
export function WithdrawalsPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/withdrawals", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as Data) : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [version]);

  async function act(body: object, key: string) {
    setBusy(key);
    setError(null);
    const r = await fetch("/api/admin/withdrawals", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!r?.ok) setError(((await r?.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? "Failed.");
    setBusy(null);
    setVersion((v) => v + 1);
  }

  if (!data) return <p className="mt-6 text-sm text-mist">{error ?? "Loading…"}</p>;
  return (
    <section className="mt-6 grid gap-4">
      <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
        <p className="font-semibold text-cream">Withdrawals {data.open ? "open" : "closed"}</p>
        {!data.open ? <p className="mt-1 text-mist">{data.reason} (set STELLAR_TREASURY_SECRET, and on mainnet WITHDRAW_LIMITS with &quot;open&quot;: true, in the server&apos;s .env)</p> : null}
        {data.payout ? (
          <p className="mt-1 text-mist">
            Treasury <span className="font-mono text-cream">{data.payout}</span>
            {data.payoutBalance !== null ? <> · holds {n(Number(data.payoutBalance))} Gold</> : null}
          </p>
        ) : null}
        <button type="button" className="mt-2 rounded border border-white/20 px-3 py-1 text-xs" disabled={!!busy} onClick={() => void act({ process: true }, "process")}>
          Process the queue now
        </button>
        {error ? <p className="mt-2 text-red-300">{error}</p> : null}
      </div>
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="bg-white/5 text-mist">
            <tr>
              <th className="p-2">When (UTC)</th>
              <th className="p-2">Captain</th>
              <th className="p-2">Gold</th>
              <th className="p-2">Fee</th>
              <th className="p-2">Status</th>
              <th className="p-2">Tx / note</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {data.withdrawals.map((w) => (
              <tr key={w.id} className="border-t border-white/5">
                <td className="p-2 whitespace-nowrap">{w.at.slice(5, 16).replace("T", " ")}</td>
                <td className="p-2">
                  {w.name} <span className="font-mono text-mist">{w.to.slice(0, 6)}…{w.to.slice(-4)}</span>
                </td>
                <td className="p-2">{n(w.gold)}</td>
                <td className="p-2">{n(w.feeGold)}</td>
                <td className={`p-2 font-semibold ${w.status === "review" ? "text-amber-300" : w.status === "sent" ? "text-emerald-300" : ""}`}>{w.status}</td>
                <td className="p-2">
                  {w.txHash && data.explorer ? (
                    <a className="underline" href={`${data.explorer}/tx/${w.txHash}`} target="_blank" rel="noreferrer">
                      {w.txHash.slice(0, 10)}…
                    </a>
                  ) : null}{" "}
                  <span className="text-mist">{w.note}</span>
                </td>
                <td className="p-2 whitespace-nowrap">
                  {w.status === "review" ? (
                    <>
                      {!w.txHash ? (
                        <button type="button" className="mr-1 rounded bg-emerald-700 px-2 py-0.5" disabled={!!busy} onClick={() => void act({ id: w.id, action: "approve" }, w.id)}>
                          Approve
                        </button>
                      ) : null}
                      <button type="button" className="rounded bg-red-800 px-2 py-0.5" disabled={!!busy} onClick={() => void act({ id: w.id, action: "reject" }, w.id)}>
                        Reject (refund)
                      </button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
            {!data.withdrawals.length ? (
              <tr>
                <td className="p-3 text-mist" colSpan={7}>
                  No withdrawals yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
