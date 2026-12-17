"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RouteId, ShipClassId, ShipUpgradeId, SoldierKind } from "@/game/config/types";
import { pendingChestDiamonds, takeChestDiamonds } from "@/components/battle/chest-store";
import { takeHulls } from "@/components/battle/hull-store";
import { SAILED_KEY } from "@/components/game/guide";
import { accrueTribute, loadHeld, pendingTribute, takeTribute } from "@/game/battle/sites";
import {
  applyBattleHulls,
  bankBattleChests,
  bankTribute,
  browserRng,
  buildPort,
  buildShip,
  buyGoods,
  chooseFirstShip,
  claimVoyage,
  collectCatch,
  setTrainKind,
  collectWood,
  restoreSave,
  moveBuilding,
  newGameState,
  placeBuilding,
  placeDecor,
  placePort,
  removeDecor,
  repairShip,
  settle,
  startVoyage,
  upgradeBuilding,
  upgradeShip,
  type ChestReveal,
  type GameState,
  type BuildKind,
  type DecorKind,
  type Result,
  type SliceBuilding,
  type Spot,
} from "@/components/game/game-state";

export const KEY = "woc-island-v1";

function load(): GameState {
  const now = Date.now();
  let state: GameState | null = null;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const saved = restoreSave(JSON.parse(raw) as unknown);
      if (saved) state = settle(saved, now);
    }
  } catch {
    // storage unavailable (private mode, blocked) — start fresh, nothing is lost that mattered
  }
  return devGrant(state ?? newGameState(now), now);
}

/**
 * Development only (stripped from production builds): `/play?devgold=5000&devwood=1000&devfood=500` adds test
 * resources to the local save, once — the parameters are removed from the address bar afterwards.
 */
/** What `devGrant` gave this page load (development): the account's island gets it from the server too. */
let devGranted: { gold: number; wood: number; food: number } | null = null;

function devGrant(s: GameState, now: number): GameState {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return s;
  const url = new URL(window.location.href);
  const wallet = { ...s.wallet };
  const given: string[] = [];
  for (const k of ["gold", "wood", "food"] as const) {
    const n = Math.floor(Number(url.searchParams.get(`dev${k}`)));
    if (!Number.isFinite(n) || n <= 0) continue;
    url.searchParams.delete(`dev${k}`);
    wallet[k] += Math.min(n, 100_000_000);
    given.push(`+${n} ${k}`);
  }
  if (!given.length) return s;
  devGranted = { gold: wallet.gold - s.wallet.gold, wood: wallet.wood - s.wallet.wood, food: wallet.food - s.wallet.food };
  window.history.replaceState(window.history.state, "", url);
  return { ...s, wallet, log: [{ at: now, text: `DEV: ${given.join(", ")} (test).`, kind: "info" as const }, ...s.log].slice(0, 40) };
}

async function apiErrorText(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { error?: { message?: string } };
    return body.error?.message ?? null;
  } catch {
    return null;
  }
}

export interface Toast {
  id: number;
  text: string;
  tone: "ok" | "warn";
}

/** The island's mode: this browser's own island, or the account's island kept on the server. */
export type IslandMode = "loading" | "local" | "server";

/** The server's answer to an island action. */
export interface IslandReply {
  ok: true;
  state: GameState;
  rev: number;
  now: number;
  result?: { ok: true; message?: string; info?: string; chest?: ChestReveal; banked?: number } | { ok: false; error: string } | null;
}

/** An action as the server takes it (lib/game/island.ts `actionSchema`). */
export type IslandAction = Record<string, unknown> & { type: string };

/**
 * The game loop: the island, a ticking clock, toasts and the chest reveal. Client only. A signed-in captain's island is
 * kept on the server: each action is shown at once with the same rules here, sent to the server, and
 * the server's island (its clock, its dice) then takes the place of this browser's. Without an account the island stays
 * in this browser and never reaches the leaderboards.
 */
export function useIslandGame() {
  const [state, setState] = useState<GameState>(load);
  const [mode, setMode] = useState<IslandMode>("loading");
  const modeRef = useRef<IslandMode>("loading");
  // the server's clock less this browser's: every rule here runs on the server's time
  const skew = useRef(0);
  const clock = useCallback(() => Date.now() + skew.current, []);
  const [now, setNow] = useState(() => Date.now());
  const [chest, setChest] = useState<ChestReveal | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  useEffect(() => {
    const t = window.setInterval(() => {
      const n = clock();
      setNow(n);
      setState((s) => settle(s, n));
    }, 500);
    return () => window.clearInterval(t);
  }, [clock]);

  useEffect(() => {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // ignore: local progress is a convenience only
    }
  }, [state]);

  const toast = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, text, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  // Latest committed state, so an action can compute its result (and toast) synchronously.
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  /** Takes the server's island as it stands (and its clock). */
  const adopt = useCallback((reply: IslandReply) => {
    skew.current = reply.now - Date.now();
    latest.current = reply.state;
    setState(reply.state);
  }, []);


  // the server takes the actions one at a time, in the order they were made; its island is taken when the last is back
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);
  const post = useCallback(
    (action: IslandAction) => {
      pending.current += 1;
      const job = queue.current.then(async () => {
        try {
          const res = await fetch("/api/game/island", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
          if (!res.ok) {
            toast((await apiErrorText(res)) ?? "The island couldn't be saved. Try again.", "warn");
            return null;
          }
          const reply = (await res.json()) as IslandReply;
          // the browser said yes but the server said no: say so (its island, taken below, undoes the change)
          if (reply.result && !reply.result.ok) toast(reply.result.error, "warn");
          if (pending.current === 1) adopt(reply);
          return reply;
        } catch {
          toast("Can't reach the server: your last action wasn't saved.", "warn");
          return null;
        } finally {
          pending.current -= 1;
        }
      });
      queue.current = job;
      return job;
    },
    [adopt, toast],
  );

  // the account's island: loaded once; 401 means no account, and the island stays in this browser
  useEffect(() => {
    let live = true;
    const local = () => {
      if (!live) return;
      modeRef.current = "local";
      setMode("local");
    };
    fetch("/api/game/island", { cache: "no-store" })
      .then(async (res) => {
        if (!live) return;
        if (!res.ok) {
          // 401: no account (a local island). Anything else: the account's island couldn't be loaded just now
          if (res.status !== 401) toast("Your island couldn't be loaded from your account. Reload to try again: changes made now aren't saved.", "warn");
          return local();
        }
        adopt((await res.json()) as IslandReply);
        modeRef.current = "server";
        setMode("server");
        if (devGranted) {
          void post({ type: "devGrant", ...devGranted });
          devGranted = null;
        }
      })
      .catch(local);
    return () => {
      live = false;
    };
  }, [adopt, post, toast]);

  const run = useCallback(
    (fn: (s: GameState, at: number) => Result, success?: string, action?: IslandAction) => {
      const at = clock();
      const r = fn(settle(latest.current, at), at);
      if (r.ok) {
        latest.current = r.state;
        setState(r.state);
      }
      if (!r.ok) toast(r.error, "warn");
      else {
        if (r.message) toast(r.message, "warn");
        else if (r.info) toast(r.info);
        else if (success) toast(success);
        if (r.chest) setChest(r.chest);
        // the account's island: the server does it too, and its result counts
        if (action && modeRef.current === "server") void post(action);
      }
      return r;
    },
    [clock, post, toast],
  );

  // treasure from Sea Battle chests waits in the battle's own store until the island is open, then goes into the
  // Treasure Vault as far as there is room; what doesn't fit keeps waiting
  useEffect(() => {
    if (mode === "loading") return;
    // the Sea Battle's damage lands on the ships
    const hulls = takeHulls();
    if (Object.keys(hulls).length) run((s, at) => applyBattleHulls(s, hulls, at), undefined, { type: "battleHulls", hulls });
    const diamonds = Math.floor(pendingChestDiamonds());
    if (diamonds > 0) {
      const r = run((s, at) => bankBattleChests(s, diamonds, at), undefined, { type: "bankChests", diamonds });
      if (r.ok && r.banked) takeChestDiamonds(r.banked);
    }
    // the guide's last task: the captain has set sail in the Sea Battle
    let sailed = false;
    try {
      sailed = localStorage.getItem(SAILED_KEY) === "1";
      if (sailed) localStorage.removeItem(SAILED_KEY);
    } catch {
      sailed = false;
    }
    const guide = latest.current.guide;
    if (sailed && guide && !guide.seen.includes("battle")) {
      const next = { ...guide, seen: [...guide.seen, "battle"] };
      latest.current = { ...latest.current, guide: next };
      setState(latest.current);
      if (modeRef.current === "server") void post({ type: "setGuide", guide: next });
    }
    // the harbours the captain holds pay their tribute
    accrueTribute(loadHeld(), Date.now());
    const due = Math.floor(pendingTribute());
    if (due > 0) {
      const r = run((s, at) => bankTribute(s, due, at), undefined, { type: "bankTribute", diamonds: due });
      if (r.ok && r.banked) takeTribute(r.banked);
    }
  }, [run, mode, post]);

  return {
    state,
    now,
    chest,
    toasts,
    toast,
    closeChest: () => setChest(null),
    send: (shipId: string, routeId: RouteId) => run((s, at) => startVoyage(s, shipId, routeId, at, browserRng), "Anchors aweigh!", { type: "send", shipId, routeId }),
    claim: (shipId: string) => run((s, at) => claimVoyage(s, shipId, at), undefined, { type: "claim", shipId }),
    build: (cls: ShipClassId) => run((s, at) => buildShip(s, cls, at), "A new ship joins your fleet.", { type: "build", cls }),
    chooseFirstShip: (cls: ShipClassId) => run((s, at) => chooseFirstShip(s, cls, at), "Your ship is ready. Fair winds, Captain!", { type: "chooseFirstShip", cls }),
    upgrade: (b: SliceBuilding) => run((s, at) => upgradeBuilding(s, b, at), "The builders are at work.", { type: "upgrade", building: b }),
    buildPort: () => run((s, at) => buildPort(s, at), "The builders are driving the first piles.", { type: "buildPort" }),
    place: (kind: BuildKind, spot: Spot) => run((s, at) => placeBuilding(s, kind, spot, at), undefined, { type: "place", kind, spot }),
    placePort: (spot: Spot) => run((s, at) => placePort(s, spot, at), "The builders are driving the first piles.", { type: "placePort", spot }),
    placeDecor: (kind: DecorKind, spot: Spot) => run((s, at) => placeDecor(s, kind, spot, at), "Placed.", { type: "placeDecor", kind, spot }),
    removeDecor: (id: string) => run((s) => removeDecor(s, id), "Taken down.", { type: "removeDecor", id }),
    move: (id: string, spot: Spot) => run((s, at) => moveBuilding(s, id, spot, at), "Moved.", { type: "move", id, spot }),
    repair: (shipId: string) => run((s, at) => repairShip(s, shipId, at), "Hull patched and caulked.", { type: "repair", shipId }),
    refit: (shipId: string, track: ShipUpgradeId) => run((s, at) => upgradeShip(s, shipId, track, at), "Refit complete.", { type: "refit", shipId, track }),
    collectCatch: () => run((s, at) => collectCatch(s, at), undefined, { type: "collectCatch" }),
    /** The kind of pirate the Training Grounds trains. */
    train: (kind: SoldierKind) => run((s, at) => setTrainKind(s, kind, at), undefined, { type: "train", kind }),
    collectWood: () => run((s, at) => collectWood(s, at), undefined, { type: "collectWood" }),
    buy: (res: "wood" | "food", units: number) => run((s, at) => buyGoods(s, res, units, at), undefined, { type: "buy", res, units }),
    /** The first-time guide's progress (read steps, skipped). */
    setGuide: (guide: NonNullable<GameState["guide"]>) => {
      const n = { ...latest.current, guide };
      latest.current = n;
      setState(n);
      if (modeRef.current === "server") void post({ type: "setGuide", guide });
    },
    /** Where the island is kept: this browser, or the captain's account on the server. */
    mode,
    /** Takes the server's island after it changed by itself (a checked deposit). */
    adopt,
    reset: () => {
      if (modeRef.current === "server") {
        toast("Your island is kept on your account: it can't be reset here.", "warn");
        return;
      }
      setState(newGameState(Date.now()));
      setChest(null);
      toast("Island reset.");
    },
  };
}

export type IslandGame = ReturnType<typeof useIslandGame>;
