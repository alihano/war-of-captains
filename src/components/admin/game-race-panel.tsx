"use client";

import { useEffect, useState } from "react";

interface Captain {
  rank: number;
  name: string;
  wallet: string;
  flagged: boolean;
  diamonds: number;
  voyagesSent: number;
  fromVoyages: number | null;
  fromChests: number | null;
  fromTribute: number | null;
  battleShare: number;
  check: boolean;
}
const n = (x: number | null) => (x === null ? "—" : x.toLocaleString("en-US"));

/**
 * This week's Diamond race for the admin: the top captains and where their Diamonds came from. Voyages are the
 * server's; chests and tribute come from the browser (capped a day), so a week mostly made of them is marked to check.
 */
export function GameRacePanel() {
  const [data, setData] = useState<{ week: number; phase: string; captains: Captain[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/admin/game-race", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);
  if (!data) return <p className="mt-6 text-sm text-mist">{error ?? "Loading…"}</p>;
  return (
    <section className="mt-6">
      <p className="text-sm text-mist">
        Week {data.week} ({data.phase}). Rows marked <span className="text-amber-300">check</span> earned most of their Diamonds from Sea Battle chests and harbour tribute (only capped
        a day, not checked by the server) or are flagged: look at them before trusting the ranking.
      </p>
      <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="bg-white/5 text-mist">
            <tr>
              <th className="p-2">#</th>
              <th className="p-2">Captain</th>
              <th className="p-2">Diamonds</th>
              <th className="p-2">Voyages</th>
              <th className="p-2">Chests</th>
              <th className="p-2">Tribute</th>
              <th className="p-2">Battle share</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {data.captains.map((c) => (
              <tr key={c.wallet} className="border-t border-white/5">
                <td className="p-2">{c.rank}</td>
                <td className="p-2">
                  {c.name} <span className="font-mono text-mist">{c.wallet.slice(0, 6)}…{c.wallet.slice(-4)}</span>
                </td>
                <td className="p-2">{n(c.diamonds)}</td>
                <td className="p-2">
                  {n(c.fromVoyages)} <span className="text-mist">({c.voyagesSent} sent)</span>
                </td>
                <td className="p-2">{n(c.fromChests)}</td>
                <td className="p-2">{n(c.fromTribute)}</td>
                <td className="p-2">{c.battleShare} %</td>
                <td className="p-2 font-semibold text-amber-300">{c.check ? (c.flagged ? "flagged" : "check") : ""}</td>
              </tr>
            ))}
            {!data.captains.length ? (
              <tr>
                <td className="p-3 text-mist" colSpan={9}>
                  No Diamonds yet this week.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  );
}
