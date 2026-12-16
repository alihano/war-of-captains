"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { GAME_CONFIG_V1 } from "@/game/config/v1";

interface Player {
  name: string | null;
  wallet: string;
  flagged: boolean;
  joined: string;
  active: string;
  deposited: number;
  deposits: number;
  withdrawn: number;
  withdrawals: number;
  spent: number;
  gold: number;
  diamonds: number;
  islandLevel: number;
  ships: Record<string, number>;
  bought: { at: number; text: string }[];
}
interface Data {
  totals: { players: number; depositors: number; withShips: number; ships: number; deposited: number; withdrawn: number; spent: number; held: number; heldEarned?: number };
  ours: number;
  players: Player[];
}

const n = (x: number) => x.toLocaleString("en-US");
const shipName = (cls: string) => GAME_CONFIG_V1.ships[cls as keyof typeof GAME_CONFIG_V1.ships]?.name ?? cls;
const when = (iso: string | number) => new Date(iso).toISOString().slice(5, 16).replace("T", " ");

/**
 * The game's players for the admin: totals, the Gold that is the game's own (deposited − withdrawn − still held by
 * players), and each captain with their ships and recent purchases.
 */
export function GamePlayersPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [onlyPaying, setOnlyPaying] = useState(false);

  const load = useCallback(() => {
    fetch("/api/admin/game-players", { cache: "no-store" })
      .then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d: Data) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    const t = window.setTimeout(load, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  if (!data) return <p className="mt-6 text-sm text-mist">{error ?? "Loading…"}</p>;
  const t = data.totals;
  const list = onlyPaying ? data.players.filter((p) => p.deposited > 0 || p.spent > 0) : data.players;
  const tiles: [string, string, string?][] = [
    ["Players", n(t.players), `${n(t.depositors)} deposited`],
    ["Ships bought", n(t.ships), `${n(t.withShips)} captains`],
    ["Deposited", `${n(t.deposited)} Gold`],
    ["Spent in the game", `${n(t.spent)} Gold`],
    ["Held by players", `${n(t.held)} Gold`, `${n(t.held - (t.heldEarned ?? 0))} deposited + ${n(t.heldEarned ?? 0)} earned in game (never withdrawn)`],
    ["Withdrawn", `${n(t.withdrawn)} Gold`],
    ["Ours", `${n(data.ours)} Gold`, "deposited − withdrawn − deposited Gold held"],
  ];
  return (
    <section className="mt-6">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-xs text-mist">{label}</p>
            <p className="mt-1 font-semibold text-cream">{value}</p>
            {sub ? <p className="text-[11px] text-mist">{sub}</p> : null}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-3 text-xs text-mist">
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" checked={onlyPaying} onChange={(e) => setOnlyPaying(e.target.checked)} /> Only captains who deposited or spent
        </label>
        <button type="button" className="btn btn-ghost btn-sm !min-h-0 !py-1" onClick={load}>
          Refresh
        </button>
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-left text-xs">
          <thead className="bg-white/5 text-mist">
            <tr>
              <th className="p-2">Captain</th>
              <th className="p-2">Deposited</th>
              <th className="p-2">Spent</th>
              <th className="p-2">Gold held</th>
              <th className="p-2">Withdrawn</th>
              <th className="p-2">Ships</th>
              <th className="p-2">Island</th>
              <th className="p-2">Diamonds</th>
              <th className="p-2">Last active (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <Fragment key={p.wallet}>
                <tr className="cursor-pointer border-t border-white/5 hover:bg-white/5" onClick={() => setOpen(open === p.wallet ? null : p.wallet)}>
                  <td className="p-2">
                    {p.name}{" "}
                    <span className="font-mono text-mist">
                      {p.wallet.slice(0, 6)}…{p.wallet.slice(-4)}
                    </span>
                    {p.flagged ? <span className="ml-1 font-semibold text-amber-300">banned</span> : null}
                  </td>
                  <td className="p-2">{p.deposited ? `${n(p.deposited)} (${p.deposits}×)` : "—"}</td>
                  <td className="p-2">{p.spent ? n(p.spent) : "—"}</td>
                  <td className="p-2">{p.gold ? n(p.gold) : "—"}</td>
                  <td className="p-2">{p.withdrawn ? `${n(p.withdrawn)} (${p.withdrawals}×)` : "—"}</td>
                  <td className="p-2">
                    {Object.keys(p.ships).length
                      ? Object.entries(p.ships)
                          .map(([cls, k]) => `${shipName(cls)}${k > 1 ? ` ×${k}` : ""}`)
                          .join(", ")
                      : "—"}
                  </td>
                  <td className="p-2">Lv {p.islandLevel}</td>
                  <td className="p-2">{p.diamonds ? n(p.diamonds) : "—"}</td>
                  <td className="p-2 text-mist">{when(p.active)}</td>
                </tr>
                {open === p.wallet ? (
                  <tr className="bg-white/[0.03]">
                    <td colSpan={9} className="p-3">
                      <p className="text-mist">
                        Account <span className="font-mono text-cream">{p.wallet}</span> · island since {when(p.joined)}
                      </p>
                      <p className="mt-2 font-semibold text-cream">Recent purchases and builds</p>
                      {p.bought.length ? (
                        <ul className="mt-1 space-y-0.5">
                          {p.bought.map((b, i) => (
                            <li key={i}>
                              <span className="text-mist">{when(b.at)}</span> {b.text}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1 text-mist">Nothing yet.</p>
                      )}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
            {!list.length ? (
              <tr>
                <td colSpan={9} className="p-3 text-mist">
                  No players yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] text-mist">Click a captain to see their account and recent purchases. 1 Gold token = 1 Gold. Admin accounts are left out.</p>
    </section>
  );
}
