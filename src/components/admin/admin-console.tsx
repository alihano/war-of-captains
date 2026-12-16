"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { GamePlayersPanel } from "@/components/admin/game-players-panel";
import { GameRacePanel } from "@/components/admin/game-race-panel";
import { WithdrawalsPanel } from "@/components/admin/withdrawals-panel";
import { useSession } from "@/components/auth/session-context";
import { useStellarAccount } from "@/components/auth/stellar-account";
import { Wordmark } from "@/components/home/site-header";
import { SpinnerIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { api, ClientApiError } from "@/lib/client/api";
import { stellarErrorMessage } from "@/lib/client/stellar";
import { shortAddress } from "@/lib/shared/format";

interface AdminUser {
  id: string;
  name: string;
  walletAddress: string;
  joinedAt: string;
  lastSeenAt: string;
  islandLevel: number;
  voyages: number;
  isBanned: boolean;
  deletionRequested: boolean;
  moderationNote: string | null;
  isDemo: boolean;
}

const FILTERS = [
  ["all", "All"],
  ["banned", "Banned"],
  ["deletion", "Deletion requests"],
] as const;

function InlineError({ children }: { children: React.ReactNode }) {
  return <p className="mt-3 text-sm text-[#ff8a7a]">{children}</p>;
}

function AdminGate() {
  const { session, signOut } = useSession();
  const stellar = useStellarAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const verifiedButNotAdmin = Boolean(session.wallet && !session.isAdmin);

  async function run(connect: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await connect();
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : stellarErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel ornate mx-auto mt-16 max-w-lg p-6">
      <h1 className="font-display text-2xl font-bold text-cream">Admin sign-in</h1>
      <p className="mt-2 text-sm text-mist">
        Sign in with a Stellar account listed in <code className="text-gold-bright">ADMIN_WALLET_ADDRESSES</code>. Admin access expires 12 hours after
        signing in.
      </p>
      {verifiedButNotAdmin ? (
        <>
          <InlineError>{shortAddress(session.wallet!.address)} is signed in but is not on the admin allowlist.</InlineError>
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => signOut().then(() => location.reload())}>
            Sign out
          </button>
        </>
      ) : (
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className="btn btn-gold" disabled={busy} onClick={() => void run(() => stellar.usePasskey())}>
            {busy ? <SpinnerIcon className="size-4" /> : null} Passkey
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(() => stellar.useFreighter())}>
            Varial
          </button>
        </div>
      )}
      {error ? <InlineError>{error}</InlineError> : null}
    </div>
  );
}

function UserRow({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function act(action: "ban" | "unban" | "delete") {
    if (action === "delete" && !window.confirm(`Delete ${user.name} and their island for good? This can't be undone.`)) return;
    setBusy(true);
    try {
      await api("/api/admin/captains", { json: { id: user.id, action } });
      toast(`${user.name}: ${action === "ban" ? "banned" : action === "unban" ? "unbanned" : "deleted"}`);
      onChanged();
    } catch (err) {
      toast(err instanceof ClientApiError ? err.message : "Action failed", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr className="border-b border-white/5 align-top">
      <td className="px-3 py-2.5 text-mist">{new Date(user.joinedAt).toLocaleString()}</td>
      <td className="px-3 py-2.5 font-semibold text-cream">
        {user.name}
        {user.isDemo ? <span className="ml-1 text-xs text-mist">(demo)</span> : null}
      </td>
      <td className="px-3 py-2.5 font-mono text-xs text-mist" title={user.walletAddress}>
        {shortAddress(user.walletAddress)}
      </td>
      <td className="px-3 py-2.5 text-center">{user.islandLevel}</td>
      <td className="px-3 py-2.5 text-center">{user.voyages}</td>
      <td className="px-3 py-2.5 text-mist">{new Date(user.lastSeenAt).toLocaleDateString()}</td>
      <td className="px-3 py-2.5">
        {user.isBanned ? <span className="text-[#ff8a7a]">Banned</span> : <span className="text-mist">Active</span>}
        {user.deletionRequested ? <span className="block text-xs text-gold-bright">Deletion requested</span> : null}
      </td>
      <td className="px-3 py-2.5">
        <span className="flex flex-wrap gap-1.5">
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act(user.isBanned ? "unban" : "ban")}>
            {user.isBanned ? "Unban" : "Ban"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void act("delete")}>
            Delete
          </button>
        </span>
      </td>
    </tr>
  );
}

/** The console's sections, kept in the URL hash. */
const SECTIONS = [
  ["captains", "Captains"],
  ["players", "Game players"],
  ["withdrawals", "Withdrawals"],
  ["race", "Game race"],
] as const;
type Section = (typeof SECTIONS)[number][0];
const subscribeHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
function useSection(): Section {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => "");
  return (SECTIONS.find(([id]) => id === hash)?.[0] ?? "captains") as Section;
}

function Captains() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<{ users: AdminUser[]; total: number; pageSize: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ filter, page: String(page) });
    if (query) params.set("q", query);
    api<{ users: AdminUser[]; total: number; pageSize: number }>(`/api/admin/captains?${params}`)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ClientApiError ? err.message : "Failed to load");
      });
    return () => {
      cancelled = true;
    };
  }, [filter, page, query, reloadKey]);

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {FILTERS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setFilter(value);
              setPage(1);
            }}
            aria-pressed={filter === value}
            className={`btn btn-sm ${filter === value ? "btn-gold" : "btn-ghost"}`}
          >
            {label}
          </button>
        ))}
        <form
          className="ml-auto flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setQuery(q.trim());
          }}
        >
          <label htmlFor="admin-search" className="sr-only">
            Search
          </label>
          <input
            id="admin-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="account prefix or captain name"
            className="w-72 rounded-full border border-white/15 bg-abyss px-4 py-2 text-sm"
          />
        </form>
      </div>

      {error ? <InlineError>{error}</InlineError> : null}

      <div className="panel mt-5 overflow-x-auto">
        <table className="w-full min-w-[960px] text-left text-sm">
          <caption className="sr-only">Captains</caption>
          <thead>
            <tr className="border-b border-gold/20 text-xs uppercase tracking-wider text-mist">
              <th scope="col" className="px-3 py-3">Joined</th>
              <th scope="col" className="px-3 py-3">Captain</th>
              <th scope="col" className="px-3 py-3">Account</th>
              <th scope="col" className="px-3 py-3 text-center">Island</th>
              <th scope="col" className="px-3 py-3 text-center">Voyages</th>
              <th scope="col" className="px-3 py-3">Last seen</th>
              <th scope="col" className="px-3 py-3">Status</th>
              <th scope="col" className="px-3 py-3">Moderate</th>
            </tr>
          </thead>
          <tbody>
            {data?.users.map((u) => <UserRow key={u.id} user={u} onChanged={reload} />)}
            {data && data.users.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-10 text-center text-mist">
                  No captains match.
                </td>
              </tr>
            ) : null}
            {!data && !error ? (
              <tr>
                <td colSpan={8} className="px-3 py-10 text-center text-mist">
                  <SpinnerIcon className="mx-auto size-5" />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {data ? (
        <div className="mt-4 flex items-center justify-between text-sm text-mist">
          <span>{data.total} total</span>
          <span className="flex gap-2">
            <button type="button" className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>
              Next
            </button>
          </span>
        </div>
      ) : null}
    </>
  );
}

function Console() {
  const { session, signOut } = useSession();
  const section = useSection();
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Wordmark />
          <span className="rounded-full border border-blood/50 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-blood">Admin</span>
        </div>
        <div className="flex items-center gap-3 text-sm text-mist">
          Signed in as <span className="font-mono text-cream">{shortAddress(session.wallet?.address ?? "")}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => signOut().then(() => location.reload())}>
            Sign out
          </button>
        </div>
      </div>

      <nav aria-label="Admin sections" className="mt-6 flex flex-wrap gap-1 border-b border-white/10">
        {SECTIONS.map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={section === id ? "page" : undefined}
            className={`-mb-px rounded-t-lg border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              section === id ? "border-gold-bright text-cream" : "border-transparent text-mist hover:text-cream"
            }`}
          >
            {label}
          </a>
        ))}
      </nav>

      {section === "captains" ? <Captains /> : null}
      {section === "withdrawals" ? <WithdrawalsPanel /> : null}
      {section === "race" ? <GameRacePanel /> : null}
      {section === "players" ? <GamePlayersPanel /> : null}
    </div>
  );
}

export function AdminConsole() {
  const { session } = useSession();
  return <main className="sea-bg min-h-dvh">{session.isAdmin ? <Console /> : <AdminGate />}</main>;
}
