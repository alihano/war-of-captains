"use client";

/**
 * Pirate clans and the leaderboards: captains found clans for free (up to 30 members) and rank by
 * the Diamonds they earned; clans rank by their members' total. Clans need a signed-in captain; the leaderboards
 * are open to everyone.
 */
import { DiamondIcon } from "@/components/game/diamond-art";
import { timeLeft } from "@/game/season";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CaptainInfo } from "@/components/game/use-captain";
import { apiError } from "@/components/game/use-captain";
import { fmt, Icon } from "@/components/game/ui";

type Role = "LEADER" | "OFFICER" | "MEMBER";
interface Clan {
  tag: string;
  name: string;
  description: string;
  flag: number;
  isOpen: boolean;
  members: number;
  maxMembers: number;
  score: number;
  rank?: number;
}
interface Member {
  key: string;
  displayName: string;
  role: Role;
  diamonds: number;
  islandLevel: number;
  isYou: boolean;
}
interface Player {
  rank: number;
  displayName: string;
  diamonds: number;
  islandLevel: number;
  clanTag: string | null;
  isYou: boolean;
}

/** The preset clan flags: field and emblem colours. */
const FLAGS: [string, string][] = [
  ["#151515", "#f1ede2"],
  ["#8e1b13", "#f6d36b"],
  ["#1e2f6b", "#f2c14e"],
  ["#1f4a5a", "#efe4cc"],
  ["#3c6e47", "#f1ede2"],
  ["#5a1f5e", "#f6d36b"],
  ["#c4532d", "#151515"],
  ["#f1ede2", "#8e1b13"],
  ["#0b2a35", "#3cc4cf"],
  ["#6b4322", "#f6d36b"],
  ["#2b2f33", "#e2483b"],
  ["#d7a640", "#3a2412"],
];

export function ClanFlag({ flag, size = 28 }: { flag: number; size?: number }) {
  const [field, mark] = FLAGS[flag % FLAGS.length]!;
  return (
    <svg width={size} height={size * 0.75} viewBox="0 0 32 24" aria-hidden className="shrink-0 drop-shadow">
      <path d="M1 1h30l-4 11 4 11H1z" fill={field} stroke="#3a2412" strokeWidth="1.5" />
      <circle cx="13" cy="10" r="4.6" fill={mark} />
      <rect x="10.2" y="13" width="5.6" height="3" rx="0.8" fill={mark} />
      <path d="M6 18l14-4M6 14l14 4" stroke={mark} strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="11.4" cy="9.6" r="1.1" fill={field} />
      <circle cx="14.6" cy="9.6" r="1.1" fill={field} />
    </svg>
  );
}

const ROLE: Record<Role, string> = { LEADER: "Leader", OFFICER: "Officer", MEMBER: "Member" };
const medal = (rank: number) => (rank === 1 ? "#f2c14e" : rank === 2 ? "#c9d2d8" : rank === 3 ? "#d08a4e" : null);

function Rank({ rank }: { rank: number }) {
  const m = medal(rank);
  return (
    <span className="g-num grid size-7 shrink-0 place-items-center rounded-full text-xs" style={{ background: m ?? "rgb(107 67 34 / 0.15)", color: m ? "#3a2412" : undefined }}>
      {rank}
    </span>
  );
}

async function send(path: string, method: string, body?: unknown) {
  const res = await fetch(path, { method, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new Error(await apiError(res));
  return res.json();
}

export function ClansPanel({ captain, onChanged, toast }: { captain: CaptainInfo | null; onChanged: () => void; toast: (text: string, tone?: "ok" | "warn") => void }) {
  const [tab, setTab] = useState<"board" | "clan">("board");
  return (
    <div>
      <div className="mb-3 grid grid-cols-2 gap-1 rounded bg-[#6b4322]/15 p-1" role="tablist" aria-label="Clans and leaderboards">
        {(
          [
            ["board", "Leaderboard"],
            ["clan", captain?.clan ? `Your clan [${captain.clan.tag}]` : "Clans"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`rounded px-2 py-1.5 text-sm font-semibold ${tab === id ? "bg-[#6b4322] text-[#f8ecd2]" : "hover:bg-[#d9bf84]"}`} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === "board" ? <Leaderboard captain={captain} /> : <ClanTab captain={captain} onChanged={onChanged} toast={toast} />}
      <p className="mt-4 text-[11px] opacity-70">Every captain&apos;s island is kept on the server: the leaderboards count only the Diamonds the server saw them earn.</p>
    </div>
  );
}

function Leaderboard({ captain }: { captain: CaptainInfo | null }) {
  // the weekly Diamond race first, then all-time Diamonds and clans
  const [type, setType] = useState<"weekly" | "players" | "clans">("weekly");
  const [rows, setRows] = useState<(Player | Clan)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (type === "weekly") return;
    let live = true;
    fetch(`/api/game/leaderboard?type=${type}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { entries: (Player | Clan)[] }) : Promise.reject(new Error(await apiError(r)))))
      .then((b) => live && setRows(b.entries))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [type]);
  const s = captain?.standing;
  return (
    <section aria-label="Leaderboard">
      <div className="mb-2 flex gap-1">
        {(
          [
            ["weekly", "This week"],
            ["players", "All-time Diamonds"],
            ["clans", "Clans"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={type === id}
            className={`rounded-full px-3 py-1 text-xs font-semibold ${type === id ? "bg-[#d7a640] text-[#2a1a10]" : "bg-[#6b4322]/10 hover:bg-[#d9bf84]"}`}
            onClick={() => {
              if (id === type) return;
              setRows(null);
              setError(null);
              setType(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {type === "weekly" ? <WeeklyRace captain={captain} /> : null}
      {type !== "weekly" && captain?.signedIn && s ? (
        <p className="mb-2 rounded bg-[#d7a640]/25 px-2 py-1.5 text-xs">
          You: <b>{s.rank ? `#${s.rank}` : "not ranked yet"}</b> · {fmt(s.diamonds)} Diamonds earned
        </p>
      ) : null}
      {type !== "weekly" && error ? <p className="text-sm text-[#8a2a1a]">{error}</p> : null}
      {type !== "weekly" && !rows && !error ? <p className="text-sm opacity-70">Loading…</p> : null}
      {type !== "weekly" && rows && !rows.length ? <p className="text-sm opacity-80">{type === "players" ? "No captain has earned a Diamond yet — be the first." : "No clans yet — found the first one."}</p> : null}
      <ol className="grid gap-1">
        {(type === "weekly" ? [] : rows)?.map((r) =>
          type === "players" ? (
            <li key={`${(r as Player).rank}`} className={`flex items-center gap-2 rounded px-2 py-1.5 ${(r as Player).isYou ? "bg-[#d7a640]/30 ring-1 ring-[#d7a640]" : "bg-[#f8ecd2]/60"}`}>
              <Rank rank={(r as Player).rank} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {(r as Player).displayName} {(r as Player).isYou ? <span className="text-xs opacity-70">(you)</span> : null}
                </span>
                <span className="text-[11px] opacity-70">
                  Island Lv {(r as Player).islandLevel}
                  {(r as Player).clanTag ? ` · [${(r as Player).clanTag}]` : ""}
                </span>
              </span>
              <span className="g-num inline-flex items-center gap-1 text-sm">
                {fmt((r as Player).diamonds)} <DiamondIcon className="size-3.5" />
              </span>
            </li>
          ) : (
            <li key={(r as Clan).tag} className="flex items-center gap-2 rounded bg-[#f8ecd2]/60 px-2 py-1.5">
              <Rank rank={(r as Clan).rank ?? 0} />
              <ClanFlag flag={(r as Clan).flag} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  [{(r as Clan).tag}] {(r as Clan).name}
                </span>
                <span className="text-[11px] opacity-70">
                  {(r as Clan).members}/{(r as Clan).maxMembers} captains
                </span>
              </span>
              <span className="g-num text-sm">{fmt((r as Clan).score)}</span>
            </li>
          ),
        )}
      </ol>
      {type === "players" && rows?.length ? <p className="mt-1 text-right text-[11px] opacity-60">Diamonds earned, all time</p> : null}
    </section>
  );
}

function ClanTab({ captain, onChanged, toast }: { captain: CaptainInfo | null; onChanged: () => void; toast: (text: string, tone?: "ok" | "warn") => void }) {
  if (!captain) return <p className="text-sm opacity-70">Loading…</p>;
  if (captain.offline) return <p className="rounded bg-[#f8ecd2]/60 p-3 text-sm">Clans can&apos;t be reached right now. Your island is safe in this browser — try again in a moment.</p>;
  if (!captain.signedIn)
    return (
      <div className="rounded border border-[#b89a5c]/60 bg-[#f8ecd2]/60 p-3 text-sm">
        <p className="g-pixel font-semibold">Clans need a captain&apos;s account</p>
        <p className="mt-1">Connect your wallet to play with an account, then come back to found or join a clan.</p>
        <Link href="/" className="g-btn mt-3 inline-flex items-center justify-center px-4">
          Go to sign-in
        </Link>
      </div>
    );
  return captain.clan ? <MyClan tag={captain.clan.tag} onChanged={onChanged} toast={toast} /> : <NoClan onChanged={onChanged} toast={toast} />;
}

function NoClan({ onChanged, toast }: { onChanged: () => void; toast: (text: string, tone?: "ok" | "warn") => void }) {
  const [q, setQ] = useState("");
  const [clans, setClans] = useState<Clan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", tag: "", description: "", flag: 0, isOpen: true });
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      fetch(`/api/game/clans?q=${encodeURIComponent(q)}`)
        .then(async (r) => (r.ok ? ((await r.json()) as { clans: Clan[] }) : { clans: [] }))
        .then((b) => live && setClans(b.clans))
        .catch(() => live && setClans([]));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "warn");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-4">
      <section aria-label="Find a clan">
        <h3 className="g-pixel mb-2 text-sm font-semibold uppercase tracking-wider text-[#6b4322]">Find a clan</h3>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or tag" maxLength={24} className="w-full rounded border border-[#b89a5c] bg-[#fffaf0] px-2 py-1.5 text-sm" aria-label="Search clans" />
        <ul className="mt-2 grid gap-1">
          {clans === null ? <li className="text-sm opacity-70">Loading…</li> : null}
          {clans?.length === 0 ? <li className="text-sm opacity-80">No clans found.</li> : null}
          {clans?.map((c) => {
            const full = c.members >= c.maxMembers;
            return (
              <li key={c.tag} className="flex items-center gap-2 rounded bg-[#f8ecd2]/60 px-2 py-1.5">
                <ClanFlag flag={c.flag} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    [{c.tag}] {c.name}
                  </span>
                  <span className="block truncate text-[11px] opacity-70">
                    {c.members}/{c.maxMembers} · {fmt(c.score)} Diamonds{c.description ? ` · ${c.description}` : ""}
                  </span>
                </span>
                <button type="button" className="g-btn px-3 text-xs" disabled={busy || full || !c.isOpen} onClick={() => act(() => send(`/api/game/clans/${c.tag}/join`, "POST"), `Welcome aboard [${c.tag}]!`)}>
                  {!c.isOpen ? "Closed" : full ? "Full" : "Join"}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-label="Found a clan">
        <h3 className="g-pixel mb-2 text-sm font-semibold uppercase tracking-wider text-[#6b4322]">Found a clan · free</h3>
        <form
          className="grid gap-2 rounded border border-[#b89a5c]/60 bg-[#f8ecd2]/60 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => send("/api/game/clans", "POST", form), `Clan [${form.tag.toUpperCase()}] founded — you're its leader.`);
          }}
        >
          <label className="text-xs font-semibold">
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required minLength={3} maxLength={24} className="mt-0.5 w-full rounded border border-[#b89a5c] bg-[#fffaf0] px-2 py-1.5 text-sm font-normal" placeholder="Salty Dogs" />
          </label>
          <label className="text-xs font-semibold">
            Tag (3–5 letters or numbers)
            <input value={form.tag} onChange={(e) => setForm({ ...form, tag: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} required minLength={3} maxLength={5} className="mt-0.5 w-full rounded border border-[#b89a5c] bg-[#fffaf0] px-2 py-1.5 font-mono text-sm font-normal uppercase" placeholder="SALT" />
          </label>
          <label className="text-xs font-semibold">
            Description (optional)
            <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={160} className="mt-0.5 w-full rounded border border-[#b89a5c] bg-[#fffaf0] px-2 py-1.5 text-sm font-normal" placeholder="We sail at dawn." />
          </label>
          <fieldset>
            <legend className="text-xs font-semibold">Flag</legend>
            <div className="mt-1 grid grid-cols-6 gap-1">
              {FLAGS.map((_, i) => (
                <button key={i} type="button" aria-label={`Flag ${i + 1}`} aria-pressed={form.flag === i} className={`grid place-items-center rounded p-1 ${form.flag === i ? "bg-[#d7a640] ring-2 ring-[#6b4322]" : "bg-[#6b4322]/10 hover:bg-[#d9bf84]"}`} onClick={() => setForm({ ...form, flag: i })}>
                  <ClanFlag flag={i} size={26} />
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input type="checkbox" checked={form.isOpen} onChange={(e) => setForm({ ...form, isOpen: e.target.checked })} /> Anyone can join
          </label>
          <button type="submit" className="g-btn px-3" disabled={busy}>
            Found the clan
          </button>
        </form>
      </section>
    </div>
  );
}

function MyClan({ tag, onChanged, toast }: { tag: string; onChanged: () => void; toast: (text: string, tone?: "ok" | "warn") => void }) {
  const [data, setData] = useState<{ clan: Clan; members: Member[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ description: string; flag: number; isOpen: boolean } | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // bumped after every action: the clan is fetched again
  const [version, setVersion] = useState(0);
  const load = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let live = true;
    fetch(`/api/game/clans/${tag}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as { clan: Clan; members: Member[] }) : null))
      .then((d) => live && d && setData(d))
      .catch(() => {
        // keep what we have
      });
    return () => {
      live = false;
    };
  }, [tag, version]);
  const act = async (fn: () => Promise<unknown>, ok: string, after: () => void = load) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      after();
    } catch (e) {
      toast((e as Error).message, "warn");
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <p className="text-sm opacity-70">Loading…</p>;
  const me = data.members.find((m) => m.isYou);
  const leader = me?.role === "LEADER";
  const officer = me?.role === "OFFICER";
  const { clan } = data;
  return (
    <div className="grid gap-3">
      <section className="rounded border border-[#b89a5c]/60 bg-[#f8ecd2]/70 p-3" aria-label="Your clan">
        <div className="flex items-center gap-3">
          <ClanFlag flag={clan.flag} size={44} />
          <div className="min-w-0">
            <p className="g-pixel truncate text-lg font-bold">
              [{clan.tag}] {clan.name}
            </p>
            <p className="text-xs opacity-80">
              {clan.members}/{clan.maxMembers} captains · {fmt(clan.score)} Diamonds earned · {clan.isOpen ? "open" : "closed"}
            </p>
          </div>
        </div>
        {clan.description ? <p className="mt-2 text-sm">{clan.description}</p> : null}
        {leader && !edit ? (
          <button type="button" className="g-btn mt-2 px-3 text-xs" onClick={() => setEdit({ description: clan.description, flag: clan.flag, isOpen: clan.isOpen })}>
            Edit the clan
          </button>
        ) : null}
        {edit ? (
          <form
            className="mt-2 grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => send(`/api/game/clans/${clan.tag}`, "PATCH", edit), "Clan updated.", () => {
                setEdit(null);
                load();
              });
            }}
          >
            <input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} maxLength={160} className="rounded border border-[#b89a5c] bg-[#fffaf0] px-2 py-1.5 text-sm" aria-label="Clan description" />
            <div className="grid grid-cols-6 gap-1">
              {FLAGS.map((_, i) => (
                <button key={i} type="button" aria-label={`Flag ${i + 1}`} aria-pressed={edit.flag === i} className={`grid place-items-center rounded p-1 ${edit.flag === i ? "bg-[#d7a640] ring-2 ring-[#6b4322]" : "bg-[#6b4322]/10"}`} onClick={() => setEdit({ ...edit, flag: i })}>
                  <ClanFlag flag={i} size={24} />
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input type="checkbox" checked={edit.isOpen} onChange={(e) => setEdit({ ...edit, isOpen: e.target.checked })} /> Anyone can join
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="g-btn px-2 text-xs" onClick={() => setEdit(null)}>
                Cancel
              </button>
              <button type="submit" className="g-btn px-2 text-xs" disabled={busy}>
                Save
              </button>
            </div>
          </form>
        ) : null}
      </section>
      <section aria-label="Members">
        <h3 className="g-pixel mb-2 text-sm font-semibold uppercase tracking-wider text-[#6b4322]">Captains</h3>
        <ul className="grid gap-1">
          {data.members.map((m) => {
            const can = (a: string) =>
              !m.isYou &&
              ((a === "kick" && (leader || (officer && m.role === "MEMBER"))) || (a === "promote" && leader && m.role === "MEMBER") || (a === "demote" && leader && m.role === "OFFICER") || (a === "make_leader" && leader));
            const actions = (["promote", "demote", "make_leader", "kick"] as const).filter(can);
            return (
              <li key={m.key} className={`rounded px-2 py-1.5 ${m.isYou ? "bg-[#d7a640]/30 ring-1 ring-[#d7a640]" : "bg-[#f8ecd2]/60"}`}>
                <div className="flex items-center gap-2">
                  {m.role === "LEADER" ? <Icon name="star" scale={1} label="Leader" /> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {m.displayName} {m.isYou ? <span className="text-xs opacity-70">(you)</span> : null}
                    </span>
                    <span className="text-[11px] opacity-70">
                      {ROLE[m.role]} · Island Lv {m.islandLevel}
                    </span>
                  </span>
                  <span className="g-num inline-flex items-center gap-1 text-sm">
                    {fmt(m.diamonds)} <DiamondIcon className="size-3.5" />
                  </span>
                </div>
                {actions.length ? (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {actions.map((a) => (
                      <button key={a} type="button" disabled={busy} className="rounded bg-[#6b4322]/15 px-2 py-0.5 text-[11px] font-semibold hover:bg-[#d9bf84]" onClick={() => act(() => send(`/api/game/clans/${clan.tag}/members/${m.key}`, "POST", { action: a }), "Done.", a === "make_leader" ? onChanged : load)}>
                        {a === "promote" ? "Make officer" : a === "demote" ? "Make member" : a === "make_leader" ? "Hand over leadership" : "Remove"}
                      </button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
      {confirmLeave ? (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="g-btn px-2 text-sm" onClick={() => setConfirmLeave(false)}>
            Stay
          </button>
          <button type="button" className="g-btn px-2 text-sm" disabled={busy} onClick={() => act(() => send("/api/game/me/clan", "DELETE"), "You left the clan.", onChanged)}>
            {leader && clan.members === 1 ? "Leave and disband" : "Leave the clan"}
          </button>
        </div>
      ) : (
        <button type="button" className="g-btn px-3 text-sm" onClick={() => setConfirmLeave(true)}>
          Leave the clan
        </button>
      )}
      {leader && clan.members > 1 && confirmLeave ? <p className="text-xs opacity-80">As leader, leaving hands the clan to your longest-serving officer (or member).</p> : null}
    </div>
  );
}

interface WeeklyBoardView {
  week: number;
  phase: "before" | "running" | "over";
  endsAt: number;
  totalDiamonds: number;
  captains: number;
  entries: { rank: number; displayName: string; diamonds: number; clanTag: string | null; isYou: boolean }[];
  you: { rank: number; diamonds: number } | null;
}

/**
 * Season 0's weekly race: this week's captains by Diamonds; the list moves as others earn.
 */
function WeeklyRace({ captain }: { captain: CaptainInfo | null }) {
  const [board, setBoard] = useState<WeeklyBoardView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/game/leaderboard?type=weekly", { cache: "no-store" })
        .then(async (r) => (r.ok ? ((await r.json()) as WeeklyBoardView) : Promise.reject(new Error(await apiError(r)))))
        .then((b) => {
          if (!live) return;
          setBoard(b);
          setError(null);
        })
        .catch((e: Error) => live && setError(e.message));
    void load();
    const poll = window.setInterval(load, 60_000);
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      live = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, []);
  if (error && !board) return <p className="text-sm text-[#8a2a1a]">{error}</p>;
  if (!board) return <p className="text-sm opacity-70">Loading…</p>;
  const title = board.phase === "before" ? "Practice week" : board.phase === "over" ? "Season 0 is over" : `Week ${board.week} of Season 0`;
  const ends = board.phase === "before" ? `Season 0 starts in ${timeLeft(board.endsAt - now)}` : board.phase === "over" ? "" : `ends in ${timeLeft(board.endsAt - now)}`;
  return (
    <div>
      <div className="mb-2 rounded border border-[#6b4322]/30 bg-[#f8ecd2]/70 px-2.5 py-2 text-xs">
        <p className="flex items-center justify-between gap-2">
          <b className="g-pixel text-sm">{title}</b>
          <span className="opacity-80">{ends}</span>
        </p>
        <p className="mt-1">
          The captains with the most <DiamondIcon className="inline size-3.5 align-[-2px]" /> Diamonds this week. Diamonds come from voyages and from Sea Battle chests — sinking ships, missions, the pirate lords and the harbours you take.
        </p>
        {board.phase === "before" ? <p className="mt-1 opacity-80">Before the season, Diamonds are practice: they don&apos;t count.</p> : null}
        <p className="mt-1 opacity-80">
          {fmt(board.totalDiamonds)} Diamonds by {fmt(board.captains)} captain{board.captains === 1 ? "" : "s"} so far.
        </p>
      </div>
      {captain?.signedIn ? (
        <p className="mb-2 rounded bg-[#d7a640]/25 px-2 py-1.5 text-xs">
          {board.you ? (
            <>
              You: <b>#{board.you.rank}</b> · {fmt(board.you.diamonds)} Diamonds
            </>
          ) : (
            <>You have no Diamonds this week yet — send your ships on voyages and win Sea Battle chests to climb the board.</>
          )}
        </p>
      ) : (
        <p className="mb-2 rounded bg-[#d7a640]/25 px-2 py-1.5 text-xs">Sign in with your captain&apos;s account to join the weekly race.</p>
      )}
      {!board.entries.length ? <p className="text-sm opacity-80">No captain has Diamonds this week yet — be the first.</p> : null}
      <ol className="grid gap-1">
        {board.entries.map((r) => (
          <li key={r.rank} className={`flex items-center gap-2 rounded px-2 py-1.5 ${r.isYou ? "bg-[#d7a640]/30 ring-1 ring-[#d7a640]" : "bg-[#f8ecd2]/60"}`}>
            <Rank rank={r.rank} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">
                {r.displayName} {r.isYou ? <span className="text-xs opacity-70">(you)</span> : null}
              </span>
              <span className="text-[11px] opacity-70">
                {r.clanTag ? `[${r.clanTag}]` : ""}
              </span>
            </span>
            <span className="g-num inline-flex items-center gap-1 text-sm">
              {fmt(r.diamonds)} <DiamondIcon className="size-3.5" />
            </span>
          </li>
        ))}
      </ol>
      {board.entries.length ? <p className="mt-1 text-right text-[11px] opacity-60">Diamonds this week</p> : null}
    </div>
  );
}
