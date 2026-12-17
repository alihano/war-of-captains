"use client";

/**
 * Sea Battle, a mode of the game: the captain sets sail from
 * Port Haven into the Corsair Sea in one of their classes. Navy patrols of their own class cruise their waters; three
 * missions are on the board — rob the passenger packet, attack the treasure galleon, attack the king's ship — sailed by
 * ships nobody can buy. Sunk patrols and done missions earn practice XP and a surprise chest of Diamonds and game Gold
 * (up to CHEST.maxDiamonds) to sail over and take, at most CHEST.perDay a day. The chest waits in this browser until the
 * island banks it in the Treasure Vault, within the server's daily limits.
 * Wheel A/D (or ←/→), sails W/S (or ↑/↓), broadsides Q (port) and E (starboard), Space fires the side that bears;
 * shot 1 round / 2 chain / 3 grape / 4 fire; F drops a mine astern, G throws a fire barrel; M opens the map.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { BattleApi, BattleSnapshot, SeaEvent, ShipView, VoyageTally } from "@/components/battle/battle-scene";
import { supportsWebGL2 } from "@/components/game/island3d-canvas";
import { AMMO, AMMO_IDS, BATTLE_CLASS_IDS, BATTLE_CLASSES, BOOST, CHEST, CHEST_TIERS, chestOffer, ENCOUNTERS, type Ammo, type SailLevel, type Side } from "@/game/battle/rules";
import { MISSION_KINDS, MISSIONS, NPCS } from "@/game/battle/world";
import { lairOf, LORDS, lordById, nextLord, type LordDef, type LordId } from "@/game/battle/lords";
import { ALL_ISLES, CHART_ISLE, coastPoint, coastRatio, HARBOUR, HOME as CHART_HOME, HOME_R, ISLE_SHAPES, regionAt, seaHeight, toChart, toWorld, type IsleShape } from "@/game/battle/sea-map";
import { harbourSites, heldStatus, loadHeld, RAID_SHIPS } from "@/game/battle/sites";
import { chestsTakenToday, stowChest } from "@/components/battle/chest-store";
import { readHulls, setHull } from "@/components/battle/hull-store";
import { shipStats } from "@/game/rules";
import { KEY as SAVE_KEY } from "@/components/game/use-island-game";
import { SAILED_KEY } from "@/components/game/guide";
import { CFG, crewOf, restoreSave, readyBy, shipTier } from "@/components/game/game-state";
import { SHIP_ART, type IslandView } from "@/game/island-view";
import { BackdropRasterizer, MARK_COLOURS, SeaChart, starsFor, useChartReady, type ChartPick } from "@/components/game/sea-chart";
import type { ShipClassId } from "@/game/config/types";

type Phase = "loading" | "nowebgl" | "start" | "fight" | "over";
/** Why the 3D sea is not showing: no WebGL here at all, it failed to start, or the graphics were reset mid-voyage. */
type SeaFault = "none" | "nowebgl" | "failed" | "lost";

interface BattleRecord {
  /** Navy ships sunk and missions done (the patrols of the harder waters don't wait for these). */
  wins: number;
  /** Times the captain's ship went down. */
  losses: number;
  xp: number;
  last: ShipClassId;
  missions: number;
}

const RECORD_KEY = "war-of-captains.battle.v1";
const EMPTY: BattleRecord = { wins: 0, losses: 0, xp: 0, last: "galleon", missions: 0 };

function readRecord(): BattleRecord {
  try {
    const raw = JSON.parse(localStorage.getItem(RECORD_KEY) ?? "null") as Partial<BattleRecord> | null;
    if (!raw) return EMPTY;
    return {
      wins: Number(raw.wins) || 0,
      losses: Number(raw.losses) || 0,
      xp: Number(raw.xp) || 0,
      last: raw.last && BATTLE_CLASS_IDS.includes(raw.last) ? raw.last : EMPTY.last,
      missions: Number(raw.missions) || 0,
    };
  } catch {
    return EMPTY;
  }
}

/** The Black Tide's seals the captain has taken, kept in this browser. */
const SEALS_KEY = "woc.lords.v1";
function readSeals(): LordId[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SEALS_KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? LORDS.map((l) => l.id).filter((id) => raw.includes(id)) : [];
  } catch {
    return [];
  }
}
function saveSeals(s: LordId[]) {
  try {
    localStorage.setItem(SEALS_KEY, JSON.stringify(s));
  } catch {
    // private window or storage off: the seals last this visit only
  }
}

function saveRecord(r: BattleRecord) {
  try {
    localStorage.setItem(RECORD_KEY, JSON.stringify(r));
  } catch {
    // private window or storage off: the record lasts this visit only
  }
}

/**
 * The captain's own ships: each class they have in their
 * harbour, and whether one of them is in port (a ship away on a voyage can't fight). Read from the island's save in
 * this browser. Dev only: `?allships` offers every class (art checks, tests).
 */
/**
 * The captain's own island for the Sea Battle's home waters ("sailing to my island I see the default
 * one, not my design"): its buildings where he placed them and its ships in harbour, as on the island screen.
 */
function homeView(): IslandView | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const save = raw ? restoreSave(JSON.parse(raw) as unknown) : null;
    if (!save) return null;
    return {
      now: Date.now(),
      buildings: save.buildings,
      construction: save.construction,
      shipBuild: !!save.shipBuild,
      // her ships in harbour (the ships away on voyages are out of sight)
      ships: save.ships.filter((s) => !s.voyage).map((s) => ({ id: s.id, art: SHIP_ART[s.cls]!, tier: shipTier(s), berth: s.berth, voyage: null })),
      selected: null,
      timeOfDay: "day",
      layout: save.layout,
    };
  } catch {
    return null;
  }
}

/** The ship in the battle now (her id on the island), whose hull goes home with her (one battle page at a time). */
const sailing = { id: "" };

/**
 * The ship of a class that sails into the battle: the soundest of that class in harbour, with what is
 * left of her hull (from the island, or from a battle the island hasn't seen yet). Null: none in harbour.
 */
function sailingShip(cls: ShipClassId): { id: string; name: string; hull: number } | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const save = raw ? restoreSave(JSON.parse(raw) as unknown) : null;
    if (!save) return null;
    const pending = readHulls();
    const options = save.ships
      .filter((sh) => sh.cls === cls && !sh.voyage)
      .map((sh) => {
        const max = shipStats(CFG, sh.cls, sh.up).durability;
        return { id: sh.id, name: sh.name, hull: pending[sh.id] ?? (max > 0 ? sh.durability / max : 1) };
      })
      .sort((a, b) => b.hull - a.hull);
    return options[0] ?? null;
  } catch {
    return null;
  }
}

function ownedFleet(): Partial<Record<ShipClassId, { count: number; inPort: number }>> {
  if (process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("allships"))
    return Object.fromEntries(BATTLE_CLASS_IDS.map((c) => [c, { count: 1, inPort: 1 }]));
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const save = raw ? restoreSave(JSON.parse(raw) as unknown) : null;
    const out: Partial<Record<ShipClassId, { count: number; inPort: number }>> = {};
    for (const sh of save?.ships ?? []) {
      const o = (out[sh.cls] ??= { count: 0, inPort: 0 });
      o.count++;
      if (!sh.voyage) o.inPort++;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * How seasoned the crew for a ship of this class is: the best hands ashore go aboard — Veterans
 * first, then Able Seamen — and count by their strength (Veteran 1, Able Seaman ½, Deckhand 0) over the ship's crew.
 */
function crewQualityFor(cls: ShipClassId): number {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const save = raw ? restoreSave(JSON.parse(raw) as unknown) : null;
    if (!save) return 0;
    const ready = readyBy(save);
    const crew = crewOf(cls);
    const vets = Math.min(ready.veteran, crew);
    const able = Math.min(ready.able, crew - vets);
    const k = CFG.soldiers.kinds;
    return (vets * k.veteran.battle + able * k.able.battle) / Math.max(1, crew);
  } catch {
    return 0;
  }
}

/** The sea's look, remembered in this browser. */
type SeaStyle = "classic" | "ocean";
const SEA_KEY = "woc.sea.v1";
const readSea = (): SeaStyle => {
  try {
    return localStorage.getItem(SEA_KEY) === "classic" ? "classic" : "ocean";
  } catch {
    return "ocean";
  }
};

/** A line in the captain's log, shown a few seconds at the top of the screen. */
interface LogLine {
  id: number;
  text: string;
  tone: "gold" | "good" | "bad" | "info";
  at: number;
}

const SAIL_NAMES: Record<SailLevel, string> = { 0: "Furled", 1: "A little sail", 2: "Half sail", 3: "Full sail" };
const pct = (v: number) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

/** Where to make for at an island: out to sea off its coast on the captain's side (his ship stays off the shallows). */
function approach(sh: IsleShape, from: { x: number; z: number }) {
  const d0 = Math.hypot(from.x - sh.x, from.z - sh.z) || 1;
  const dx = (from.x - sh.x) / d0;
  const dz = (from.z - sh.z) / d0;
  for (let d = 0; d < sh.R * sh.stretch * 3; d += 8) {
    const x = sh.x + dx * d;
    const z = sh.z + dz * d;
    if (coastRatio(sh, x, z) > 1.3 && seaHeight(x, z) < -2) return { x, z };
  }
  return { x: sh.x + dx * sh.R * sh.stretch * 1.6, z: sh.z + dz * sh.R * sh.stretch * 1.6 };
}

export function BattleGame() {
  const host = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<HTMLDivElement>(null);
  const chestMarkRef = useRef<HTMLDivElement>(null);
  const chestArrowRef = useRef<HTMLDivElement>(null);
  const [chestsTaken, setChestsTaken] = useState(0);
  /** Chests drawn and still afloat (they count against the day's until taken or lost). */
  const inFlight = useRef(0);
  const apiRef = useRef<BattleApi | null>(null);
  const sailRef = useRef<SailLevel>(2);
  const clsRef = useRef<ShipClassId>("galleon");
  const recordRef = useRef<BattleRecord>(EMPTY);
  const [phase, setPhase] = useState<Phase>("loading");
  const [fault, setFault] = useState<SeaFault>("none");
  // the starting chart opens only once its backdrop is drawn (it opened as pale, empty parchment
  // first); the loading screen stays up meanwhile, never more than 4 s past the sea in case the drawing fails
  const chartReady = useChartReady();
  const [chartWait, setChartWait] = useState(true);
  useEffect(() => {
    if (phase !== "start" || chartReady) return;
    const id = window.setTimeout(() => setChartWait(false), 4000);
    return () => window.clearTimeout(id);
  }, [phase, chartReady]);
  const holdChart = phase === "start" && !chartReady && chartWait;
  useEffect(() => {
    const lost = () => {
      setFault("lost");
      setPhase("nowebgl");
    };
    window.addEventListener("war-of-captains:webgl-lost", lost);
    return () => window.removeEventListener("war-of-captains:webgl-lost", lost);
  }, []);
  const [cls, setCls] = useState<ShipClassId>("galleon");
  const [snap, setSnap] = useState<BattleSnapshot | null>(null);
  const [result, setResult] = useState<{ tally: VoyageTally; xp: number } | null>(null);
  const voyageXp = useRef(0);
  const [record, setRecord] = useState<BattleRecord>(EMPTY);
  const [seals, setSeals] = useState<LordId[]>([]);
  const sealsRef = useRef<LordId[]>([]);
  /** The captain's ships, read when the scene is ready. */
  const [fleet, setFleet] = useState<ReturnType<typeof ownedFleet>>({});
  const [muted, setMuted] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [mapOpen, setMapOpen] = useState(false);
  // the 3D sea behind the chart is drawn only now and then while it is open
  useEffect(() => {
    apiRef.current?.setChartOpen(mapOpen);
  }, [mapOpen]);
  /** The ship has been out of the harbour this voyage (the anchor prompt waits until she comes back). */
  const [leftHarbour, setLeftHarbour] = useState(false);
  const [sea, setSea] = useState<SeaStyle>("ocean");
  const toggleSea = () => {
    const next: SeaStyle = sea === "ocean" ? "classic" : "ocean";
    setSea(next);
    apiRef.current?.setSeaStyle(next);
    try {
      localStorage.setItem(SEA_KEY, next);
    } catch {
      // storage off: the choice lasts this visit
    }
  };
  /** The spyglass is up (Z or the button). */
  const [spyOn, setSpyOn] = useState(false);
  const toggleSpy = useCallback((on?: boolean) => {
    setSpyOn((was) => {
      const next = on ?? !was;
      apiRef.current?.setSpyglass(next);
      return next;
    });
  }, []);
  const logId = useRef(0);

  const say = useCallback((text: string, tone: LogLine["tone"]) => {
    const line = { id: ++logId.current, text, tone, at: performance.now() };
    setLog((l) => [...l.slice(-3), line]);
    window.setTimeout(() => setLog((l) => l.filter((x) => x.id !== line.id)), 7000);
  }, []);

  const addRecord = useCallback((d: Partial<BattleRecord>) => {
    const prev = recordRef.current;
    const next: BattleRecord = { ...prev, wins: prev.wins + (d.wins ?? 0), losses: prev.losses + (d.losses ?? 0), xp: prev.xp + (d.xp ?? 0), missions: prev.missions + (d.missions ?? 0), last: clsRef.current };
    voyageXp.current += d.xp ?? 0;
    recordRef.current = next;
    saveRecord(next);
    setRecord(next);
  }, []);

  // the scene: loaded on the client only, after a WebGL2 check
  useEffect(() => {
    let cancelled = false;
    let api: BattleApi | null = null;
    const onEvent = (e: SeaEvent) => {
      if (e.kind === "navy-sunk") {
        addRecord({ wins: 1, xp: e.xp });
        say(`Navy ship sunk in ${ENCOUNTERS[e.region].place} · +${e.xp} XP`, "good");
      } else if (e.kind === "mission") {
        if (e.result === "done") {
          addRecord({ wins: 1, missions: 1, xp: e.xp });
          say(`Mission done: ${MISSIONS[e.mission].name} · +${e.xp} XP`, "gold");
        } else say(`Mission failed: ${e.why}`, "bad");
      } else if (e.kind === "lord") {
        const def = lordById(e.lord);
        if (!sealsRef.current.includes(e.lord)) {
          const next = [...sealsRef.current, e.lord];
          sealsRef.current = next;
          setSeals(next);
          saveSeals(next);
        }
        addRecord({ wins: 1, missions: 1, xp: e.xp });
        const n = sealsRef.current.length;
        say(n >= LORDS.length ? `${def.name} is beaten. The Black Tide is broken — the seas are yours! · +${e.xp} XP` : `Seal taken: ${def.name}, ${def.title} · ${n} of ${LORDS.length} · +${e.xp} XP`, "gold");
      } else if (e.kind === "struck") say(`${e.name} strikes her colours! Come alongside slowly to board her.`, "gold");
      else if (e.kind === "chest") {
        inFlight.current = Math.max(0, inFlight.current - 1);
        // the chest waits for the island, which banks it in the Treasure Vault
        stowChest(e.diamonds);
        setChestsTaken(chestsTakenToday());
        say(`${e.roll.tier.name} · +${e.diamonds} Diamonds, +${(e.diamonds * CFG.season.goldPerDiamond).toLocaleString("en-US")} Gold`, "gold");
      } else if (e.kind === "chest-lost") inFlight.current = Math.max(0, inFlight.current - e.count);
      else if (e.kind === "posted") say(`New on the board: ${MISSIONS[e.mission].name}`, "info");
      else if (e.kind === "travel") say(e.text, e.tone);
      else if (e.kind === "harbour") {
        const what = e.site === "fort" ? "fort" : "town";
        if (e.result === "alert") say(`${e.name}'s guns open fire${e.guards ? ` — ${e.guards} ship${e.guards > 1 ? "s" : ""} of its guard come${e.guards > 1 ? "" : "s"} out` : ""}. Bring its walls down and beat its guard to take the ${what}.`, "bad");
        else if (e.result === "fallen") say(e.guards ? `${e.name}'s walls are down! Beat its guard (${e.guards} left) to take the ${what}.` : `${e.name}'s walls are down!`, "gold");
        else if (e.result === "attacked") say(`⚔ ${e.name} is under attack! The crown has sent ${e.guards} ships to take it back — sail there and beat them to keep it.`, "bad");
        else if (e.result === "defended") {
          addRecord({ wins: 1, xp: e.xp });
          say(`${e.name} held! The crown's squadron is beaten · +${e.xp} XP`, "gold");
        } else if (e.result === "lost") say(`The crown has taken ${e.name} back.`, "bad");
        else {
          addRecord({ wins: 1, missions: 1, xp: e.xp });
          say(`${e.name} is yours! The ${what} flies your flag · +${e.xp} XP`, "gold");
        }
      }
    };
    import("@/components/battle/battle-scene")
      .then(({ mountBattle }) => {
        if (cancelled || !host.current) return;
        if (!supportsWebGL2()) {
          setFault("nowebgl");
          setPhase("nowebgl");
          return;
        }
        api = mountBattle(host.current, {
          home: homeView(),
          onReady: () => {
            if (cancelled || !api) return;
            const r = readRecord();
            recordRef.current = r;
            const sl = readSeals();
            sealsRef.current = sl;
            setSeals(sl);
            // sail the ship last sailed if it is still in port, else the biggest of his in port
            const f = ownedFleet();
            setFleet(f);
            const ready = BATTLE_CLASS_IDS.filter((c) => (f[c]?.inPort ?? 0) > 0);
            const first = ready.includes(r.last) ? r.last : (ready[ready.length - 1] ?? r.last);
            clsRef.current = first;
            setRecord(r);
            setCls(first);
            setChestsTaken(chestsTakenToday());
            const style = readSea();
            setSea(style);
            api.setSeaStyle(style);
            api.preview(first);
            setPhase("start");
          },
          onEvent,
          // what a chest holds is drawn when its ship goes down (live: drawn by the server), within the day's chests
          lordsTaken: () => sealsRef.current,
          drawChest: (odds) => {
            const roll = chestOffer({ chestOdds: odds }, chestsTakenToday() + inFlight.current, Math.random);
            if (roll) inFlight.current++;
            return roll;
          },
          onEnd: (tally) => {
            addRecord({ losses: 1 });
            // she went down: she comes home a wreck, to be repaired with Diamonds and Wood
            if (sailing.id) setHull(sailing.id, 0);
            setChestsTaken(chestsTakenToday());
            setResult({ tally, xp: voyageXp.current });
            setMapOpen(false);
            setSpyOn(false);
            setPhase("over");
          },
        });
        apiRef.current = api;
        // dev only: lets the automated play-through steer and read the battle
        if (process.env.NODE_ENV !== "production") (window as unknown as { __battle?: BattleApi }).__battle = api;
      })
      .catch((err: unknown) => {
        console.warn("[battle] could not start the 3D scene", err);
        if (!cancelled) {
          setFault("failed");
          setPhase("nowebgl");
        }
      });
    return () => {
      cancelled = true;
      apiRef.current = null;
      api?.dispose();
    };
  }, [addRecord, say]);

  const setSail = useCallback((level: SailLevel) => {
    sailRef.current = level;
    apiRef.current?.setSail(level);
  }, []);

  const begin = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    api.unlockAudio();
    // the guide's last task is done: the island marks it when the captain is back
    try {
      localStorage.setItem(SAILED_KEY, "1");
    } catch {
      // storage off: the guide's step can still be skipped
    }
    api.resetLook();
    inFlight.current = 0;
    voyageXp.current = 0;
    // (dev: ?allships sails any class, whole)
    const ship = process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).has("allships") ? { id: "", name: "", hull: 1 } : sailingShip(clsRef.current);
    if (ship && ship.id && ship.hull < 0.05) {
      say(`${ship.name} is a wreck from the last battle: repair her on the island (Diamonds and Wood) before she sails.`, "bad");
      return;
    }
    sailing.id = ship?.id ?? "";
    api.start(clsRef.current, crewQualityFor(clsRef.current), ship?.hull ?? 1);
    sailRef.current = 2;
    setResult(null);
    setLog([]);
    setSpyOn(false);
    setLeftHarbour(false);
    setPhase("fight");
  }, [say]);

  // her hull goes home as it stands, every few seconds of the fight (so leaving the page keeps the damage)
  useEffect(() => {
    if (phase !== "fight") return;
    const id = window.setInterval(() => {
      const snap = apiRef.current?.snapshot();
      if (snap && sailing.id) setHull(sailing.id, snap.player.hull);
    }, 2000);
    return () => window.clearInterval(id);
  }, [phase]);

  const canSail = (fleet[cls]?.inPort ?? 0) > 0;
  const choose = (c: ShipClassId) => {
    clsRef.current = c;
    setCls(c);
    apiRef.current?.preview(c);
  };

  /**
   * A tap on the chart at sea travels there at once: to a mission's ship, Port Haven,
   * off an island, or that spot of open sea; the screen dips to black and the ship is there.
   */
  const [dip, setDip] = useState(false);
  const travel = useCallback((go: () => boolean) => {
    const api = apiRef.current;
    if (!api) return;
    if (!api.snapshot().canTravel) {
      go();
      return;
    }
    setMapOpen(false);
    setDip(true);
    window.setTimeout(() => {
      // she arrives with her sails furled: W or ▲ makes sail again
      if (go()) sailRef.current = 0;
      window.setTimeout(() => setDip(false), 120);
    }, 380);
  }, []);
  /**
   * Dropping anchor at Port Haven: the sails come in, the anchor goes down with a splash of the
   * screen to black, and the game crosses to the island.
   */
  const router = useRouter();
  const [anchoring, setAnchoring] = useState(false);
  const dropAnchor = useCallback(() => {
    const api = apiRef.current;
    if (!api || anchoring) return;
    setAnchoring(true);
    setMapOpen(false);
    setSpyOn(false);
    api.setSpyglass(false);
    api.setWheel(0);
    sailRef.current = 0;
    api.setSail(0);
    say("Letting go the anchor at Port Haven…", "info");
    window.setTimeout(() => setDip(true), 1400);
    window.setTimeout(() => router.push("/play"), 1900);
  }, [anchoring, router, say]);

  /** The place tapped on the chart, waiting for "Set Sail". */
  const [place, setPlace] = useState<PlaceCard | null>(null);
  const pickOnChart = (p: ChartPick) => {
    const api = apiRef.current;
    const s = api?.snapshot();
    if (!api || !s) return;
    // on the start screen the voyage hasn't begun: Set Sail sets out and goes straight there, from the harbour
    const starting = phase === "start";
    if (!starting && s.phase !== "fight") return;
    const from = starting ? HARBOUR : s.at;
    const near = (x: number, y: number, r: number) => Math.hypot(p.x - x, p.y - y) < r;
    const speed = BATTLE_CLASSES[clsRef.current].maxSpeed;
    const offer = (card: Omit<PlaceCard, "distance" | "minutes">, at: { x: number; z: number }) => {
      const distance = Math.hypot(at.x - from.x, at.z - from.z);
      const go = card.go;
      setPlace({
        ...card,
        distance,
        minutes: distance / speed / 60,
        go: starting
          ? () => {
              begin();
              return go();
            }
          : go,
      });
    };
    // a tap anywhere near a mission's ship (or her name under it) picks that mission, the nearest if two are close
    const MISSION_REACH = 46;
    const nearest = (starting ? [] : s.missions)
      .filter((m) => m.status === "open" || m.status === "struck")
      .map((m) => {
        const c = toChart(m.x, m.z);
        // her name sits under the ship: the reach is measured to a point a little below her
        return { m, d: Math.min(Math.hypot(p.x - c.x, p.y - c.y), Math.hypot(p.x - c.x, p.y - (c.y + 26)) * 1.2) };
      })
      .filter((x) => x.d < MISSION_REACH)
      .sort((a, b) => a.d - b.d)[0];
    for (const m of nearest ? [nearest.m] : []) {
      {
        const def = MISSIONS[m.kind];
        return offer(
          {
            title: def.name,
            kind: `Mission · ${starsFor(def.stars)}`,
            lines: [
              `${NPCS[def.target].name}${def.escorts ? " with a navy escort" : ""}: ${NPCS[def.target].blurb.toLowerCase()}.`,
              def.brief,
              m.status === "struck" ? "She has struck her colours: you arrive alongside, ready to board." : "You arrive astern of her, out of her sight.",
            ],
            go: () => api.travelToMission(m.kind),
          },
          m,
        );
      }
    }
    {
      const def = starting ? nextLord(sealsRef.current) : s.lord ? lordById(s.lord.id) : null;
      const at = starting ? (def ? lairOf(def) : null) : s.lord;
      if (def && at) {
        const c = toChart(at.x, at.z);
        if (Math.min(Math.hypot(p.x - c.x, p.y - c.y), Math.hypot(p.x - c.x, p.y - (c.y + 36)) * 1.2) < 46)
          return offer(
            {
              title: def.name,
              kind: `Pirate lord · ${starsFor(def.stars)} · seal ${def.order} of ${LORDS.length}`,
              lines: [
                `${def.title}, ruler of the ${def.waters}. Flagship: ${def.shipName}${def.company.twin ? " (two galleons)" : def.company.escorts ? `, with ${def.company.escorts} escorts` : ""}.`,
                def.blurb,
                `How to win: ${def.hint}`,
                "You arrive astern of the flagship, out of sight.",
              ],
              go: () => api.travelToLord(),
            },
            at,
          );
      }
    }
    // a harbour: its button, or a tap on it or on its name (a tap on a great land's town goes to that town, not to the
    // nearest small isle)
    {
      const sites = harbourSites();
      const site = p.site
        ? sites.find((x) => x.id === p.site)
        : sites
            .map((x) => {
              const c = toChart(x.fx, x.fz);
              return { x, d: Math.min(Math.hypot(p.x - c.x, p.y - c.y), Math.hypot(p.x - c.x, p.y - (c.y + 16)) * 1.2) };
            })
            .filter((x) => x.d < 28)
            .sort((a, b) => a.d - b.d)[0]?.x;
      if (site) {
        const h = loadHeld()[site.id];
        const status = h ? heldStatus(h, Date.now()) : null;
        const what = site.kind === "fort" ? "navy fort" : "town";
        return offer(
          {
            title: site.name,
            kind: status === "attacked" ? "Your harbour · under attack!" : status === "held" ? "Your harbour · flying your flag" : site.kind === "fort" ? "Navy fort · can be taken" : "Town · can be taken",
            lines:
              status === "attacked"
                ? [`The crown has sent ${RAID_SHIPS[site.kind]} ships to take it back. Beat them before the attack ends to keep it.`, "You arrive in its roads, facing the fort."]
                : status === "held"
                  ? [`Yours: the ${what} flies the Jolly Roger. The crown will come back for it — you'll be warned when it does.`, "You arrive in its roads, facing the fort."]
                  : [`Guarded by ${site.guards} ship${site.guards > 1 ? "s" : ""} and its fort's guns. Bring the walls down and beat its guard to take it, with a chest of Diamonds.`, "You arrive in its roads, out of the guard's way, facing the fort."],
            go: () => api.travelToHarbour(site.id),
          },
          { x: site.fx, z: site.fz },
        );
      }
    }
    if (near(CHART_HOME.x, CHART_HOME.y, HOME_R + 10))
      return offer(
        {
          title: "Port Haven",
          kind: "Your harbour",
          lines: ["Your own island and its town: the harbour your ships sail from.", "Your chests' Diamonds count for the week's race when you return to the island."],
          go: () => api.travelTo(HARBOUR.x, HARBOUR.z, "Port Haven", -Math.PI / 2),
        },
        HARBOUR,
      );
    const w = toWorld(p.x, p.y);
    let isle = ALL_ISLES.findIndex((i) => near(i.x, i.y, i.r * CHART_ISLE * 1.4 + 5));
    // a spot on land is the island it is on
    if (isle < 0 && seaHeight(w.x, w.z) > -2) isle = ISLE_SHAPES.reduce((b, sh, i) => (Math.hypot(sh.x - w.x, sh.z - w.z) < Math.hypot(ISLE_SHAPES[b]!.x - w.x, ISLE_SHAPES[b]!.z - w.z) ? i : b), 0);
    if (isle >= 0) {
      const sh = ISLE_SHAPES[isle]!;
      const i = ALL_ISLES[isle]!;
      const a = approach(sh, from);
      const name = i.name ?? "Unnamed island";
      const waters = ENCOUNTERS[regionAt(sh.x, sh.z)];
      // turned a little towards the island, so it is in view on arrival (off the bow, clear of the shallows)
      return offer(
        {
          title: name,
          kind: isleKind(i.port, sh.R),
          lines: [isleBlurb(i.port, sh.R), `Waters: ${waters.place} · ${starsFor(waters.stars)}. ${waters.name} patrols here, a ship of your class.`, "You arrive off its shore."],
          go: () => api.travelTo(a.x, a.z, name, Math.atan2(-(sh.z - a.z), sh.x - a.x) + 0.75),
        },
        a,
      );
    }
    const waters = ENCOUNTERS[regionAt(w.x, w.z)];
    offer(
      {
        title: "The open sea",
        kind: waters.place,
        lines: [`Open water in ${waters.place} (${starsFor(waters.stars)}).`, "Navy ships, merchantmen and the king's ships may be out there. Raise the spyglass when you arrive."],
        go: () => api.travelTo(w.x, w.z, "the open sea"),
      },
      w,
    );
  };

  const toStart = () => {
    setSpyOn(false);
    apiRef.current?.preview(clsRef.current);
    setResult(null);
    setMapOpen(false);
    setPhase("start");
  };

  // keyboard: wheel, sails, broadsides, the map
  useEffect(() => {
    if (phase !== "fight") return;
    const held = new Set<string>();
    /**
     * The sails by key: a tap of W / S sets or takes in one step; held down, after a moment they go
     * all the way — full sail, or furled.
     */
    let sailHold: number | null = null;
    const SAIL_HOLD_MS = 350;
    const sailKey = (k: string) => (k === "w" || k === "arrowup" ? 1 : k === "s" || k === "arrowdown" ? -1 : 0);
    const wheel = () => apiRef.current?.setWheel((held.has("right") ? 1 : 0) - (held.has("left") ? 1 : 0));
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft") return "left";
      if (k === "d" || k === "arrowright") return "right";
      return null;
    };
    const down = (e: KeyboardEvent) => {
      if (e.repeat && key(e)) return;
      const k = e.key.toLowerCase();
      // the sails: the hold timer does the rest, so the keyboard's own repeats are ignored
      if (sailKey(k)) {
        e.preventDefault();
        if (e.repeat) return;
        const dir = sailKey(k);
        // from the sails as they are now (a jump furls them without the lever knowing)
        const nowSail = apiRef.current?.snapshot().sail ?? sailRef.current;
        setSail(Math.min(3, Math.max(0, nowSail + dir)) as SailLevel);
        if (sailHold !== null) window.clearTimeout(sailHold);
        sailHold = window.setTimeout(() => {
          sailHold = null;
          setSail(dir > 0 ? 3 : 0);
        }, SAIL_HOLD_MS);
        return;
      }
      const dir = key(e);
      if (dir) {
        held.add(dir);
        wheel();
      } else if (k === "1" || k === "2" || k === "3" || k === "4") apiRef.current?.setAmmo(AMMO_IDS[Number(k) - 1]!);
      else if (k === "f") apiRef.current?.drop("mine");
      else if (k === "g") apiRef.current?.drop("barrel");
      else if (k === "h") apiRef.current?.boost();
      else if (k === "q") apiRef.current?.fire(-1);
      else if (k === "e") apiRef.current?.fire(1);
      else if (k === "m") {
        setMapOpen((o) => !o);
        setPlace(null);
      }
      else if (k === "z") toggleSpy();
      else if (k === "escape") {
        setMapOpen(false);
        toggleSpy(false);
      }
      else if (k === " ") {
        const bears = apiRef.current?.snapshot().bears;
        if (bears) apiRef.current?.fire(bears);
      } else if (k === "r") apiRef.current?.resetLook();
      else return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent) => {
      // let go before the moment: just the one step
      if (sailKey(e.key.toLowerCase()) && sailHold !== null) {
        window.clearTimeout(sailHold);
        sailHold = null;
      }
      const dir = key(e);
      if (!dir) return;
      held.delete(dir);
      wheel();
    };
    const blur = () => {
      if (sailHold !== null) window.clearTimeout(sailHold);
      sailHold = null;
      held.clear();
      wheel();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      if (sailHold !== null) window.clearTimeout(sailHold);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [phase, setSail, toggleSpy]);

  // the HUD follows the sea: the markers every frame, the rest a few times a second
  useEffect(() => {
    if (phase !== "fight" && phase !== "over") return;
    let raf = 0;
    let n = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const s = apiRef.current?.snapshot();
      if (!s) return;
      // nothing over a ship itself; off screen, an arrow at the edge points the way to the nearest
      const a = arrowRef.current;
      if (a) {
        const show = !!s.enemy && !s.marker.on && s.enemy.hull > 0 && !s.enemy.struck;
        a.style.display = show ? "block" : "none";
        if (show) a.style.transform = `rotate(${s.marker.angle.toFixed(3)}rad)`;
      }
      // the floating chest's marker, or a gold arrow at the edge pointing the way
      const cm = chestMarkRef.current;
      const ca = chestArrowRef.current;
      if (cm && ca) {
        const live = !!s.chest && !s.chest.taken;
        cm.style.display = live && s.chest!.marker.on ? "block" : "none";
        if (live && s.chest!.marker.on) cm.style.transform = `translate(${s.chest!.marker.x.toFixed(1)}px, ${s.chest!.marker.y.toFixed(1)}px) translate(-50%, -100%)`;
        ca.style.display = live && !s.chest!.marker.on ? "block" : "none";
        if (live && !s.chest!.marker.on) ca.style.transform = `rotate(${s.chest!.marker.angle.toFixed(3)}rad)`;
      }
      if (n++ % 4 === 0) {
        setSnap(s);
        if (Math.hypot(s.at.x - HARBOUR.x, s.at.z - HARBOUR.z) > ANCHOR_REACH * 1.6) setLeftHarbour(true);
      }
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // drag to look around the ship, wheel to zoom, double-click to look ahead again
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (phase !== "fight") return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    // across turns the view round the ship; up brings the camera down to the water, looking out at the horizon, down
    // raises it again
    apiRef.current?.look(-(e.clientX - drag.current.x) * 0.006, 1, -(e.clientY - drag.current.y) * 0.004);
    drag.current.x = e.clientX;
    drag.current.y = e.clientY;
  };
  const onPointerUp = () => (drag.current = null);

  const toggleMute = () => {
    setMuted((m) => {
      apiRef.current?.setMuted(!m);
      return !m;
    });
  };

  const s = snap;
  return (
    <div className="g-root select-none">
      <div ref={host} className="absolute inset-0" />
      {/* the sea between the HUD panels: drag to look round, wheel to zoom */}
      <div
        className="absolute inset-0"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(e) => phase === "fight" && apiRef.current?.look(0, e.deltaY > 0 ? 1.1 : 0.9)}
        onDoubleClick={() => apiRef.current?.resetLook()}
      />

      {/* off screen, an arrow at the edge points the way to the nearest ship (nothing is drawn over its ship) */}
      <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
        <div ref={arrowRef} className="hidden h-[min(70vh,70vw)] w-0">
          <div className="-ml-3 h-0 w-0 border-x-[12px] border-b-[20px] border-x-transparent border-b-[#f08a6f] drop-shadow" aria-hidden />
        </div>
      </div>
      {/* the treasure chest's marker over it, or a gold arrow at the edge pointing the way */}
      <div ref={chestMarkRef} className="pointer-events-none absolute left-0 top-0 z-10 hidden w-40 text-center">
        <div className="g-pixel text-sm text-[#ffe08a] [text-shadow:0_1px_2px_#000]">Surprise chest</div>
        <div className="text-xs text-[#fff3c4] [text-shadow:0_1px_2px_#000]">up to {CHEST.maxDiamonds} Diamonds</div>
      </div>
      <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
        <div ref={chestArrowRef} className="hidden h-[min(60vh,60vw)] w-0">
          <div className="-ml-3 h-0 w-0 border-x-[12px] border-b-[20px] border-x-transparent border-b-[#ffd255] drop-shadow" aria-hidden />
        </div>
      </div>

      <div className={`pointer-events-none absolute inset-0 z-40 bg-[#05101a] transition-opacity duration-300 ${dip ? "opacity-100" : "opacity-0"}`} aria-hidden />
      {spyOn && (phase === "fight" || phase === "over") && s?.spy ? <SpyglassView spy={s.spy} /> : null}
      {/* the loading screen covers everything until the chart is drawn (the half-started sea showed
          through and stuttered before the chart), then fades away */}
      <div
        className={`absolute inset-0 z-30 grid place-items-center bg-[radial-gradient(ellipse_at_50%_40%,#123c4f,#071c26_70%)] p-4 transition-opacity duration-500 ${phase === "loading" || holdChart ? "opacity-100" : "pointer-events-none opacity-0"}`}
        aria-hidden={!(phase === "loading" || holdChart)}
      >
        <div className="g-parchment max-w-sm p-5 text-center">
          <p className="g-pixel text-xl">Raising the sails…</p>
        </div>
      </div>
      {/* the chart's backdrop, drawn while the sea loads so the chart opens finished */}
      <BackdropRasterizer />
      {phase === "nowebgl" ? (
        <Overlay>
          <h1 className="g-pixel text-2xl">Sea Battle</h1>
          <p className="mt-2 text-sm">
            {fault === "lost"
              ? "The graphics were reset (the browser or the graphics driver took the 3D view back). Reload to set sail again."
              : fault === "failed"
                ? "The 3D sea could not start this time. Reload to try again; if it keeps happening, close the tab and open the game in a new one."
                : "The browser has 3D graphics (WebGL2) switched off just now — often after the graphics driver reset. Close this tab and open the game in a new one, or restart the browser. If it never works, try a recent Chrome, Edge, Firefox or Safari."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => window.location.reload()} className="g-btn inline-flex items-center px-4">
              Try again
            </button>
            <Link href="/play" className="g-btn inline-flex items-center px-4">
              Back to the island
            </Link>
          </div>
        </Overlay>
      ) : null}

      {phase === "start" && !holdChart ? (
        <>
          {/* every patrol is out at sea in the open sea (no locks): the chart shows them all */}
          <SeaChart wins={Number.POSITIVE_INFINITY} onPick={pickOnChart} lordLair={(() => {
            const d = nextLord(seals);
            return d ? { name: d.name, title: d.title, ...lairOf(d) } : null;
          })()} boxWidth={() => (window.innerWidth >= 768 ? window.innerWidth - 440 : window.innerWidth)} className="absolute inset-x-0 bottom-[50dvh] top-0 z-20 md:bottom-0 md:right-[440px]" />
          {place ? (
            <div className="absolute inset-0 z-30">
              <PlaceCardView
                place={place}
                canTravel={(fleet[cls]?.inPort ?? 0) > 0}
                blocked="Choose a ship you own that is in port first."
                onClose={() => setPlace(null)}
                onSail={() => {
                  const go = place.go;
                  setPlace(null);
                  setDip(true);
                  window.setTimeout(() => {
                    if (go()) sailRef.current = 0;
                    window.setTimeout(() => setDip(false), 120);
                  }, 380);
                }}
              />
            </div>
          ) : null}
          <div className="absolute inset-x-0 bottom-0 z-20 max-h-[50dvh] overflow-y-auto p-2 md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[440px] md:p-3">
            <div className="g-parchment w-full p-4 md:p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h1 className="g-pixel text-3xl">The Open Sea</h1>
                <span className="g-pixel rounded bg-[#2a1a10] px-2 py-0.5 text-xs text-[#f0c96b]">PRACTICE</span>
              </div>
              <p className="mt-1 text-sm">
                Set sail from Port Haven into the Corsair Sea. Navy ships of your own class patrol their waters; the missions below sail for ports
                across a sea of some 30 km. Tap an island or the sea on the chart and Set Sail to begin your voyage there, or set sail from the
                harbour below. At sea, press <b>M</b> and tap a place or a mission: you are there at once (not while a ship is coming for you).
              </p>
              <p className="g-pixel mt-3 text-sm">Missions on the board</p>
              <ul className="mt-1 space-y-1.5">
                {MISSION_KINDS.map((k) => {
                  const m = MISSIONS[k];
                  return (
                    <li key={k} className="rounded-md border-2 border-[#9c7428] bg-[#f6e7c0] px-3 py-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="g-pixel text-lg leading-tight">{m.name}</span>
                        <span className="text-sm text-[#9c7428]" aria-label={`${m.stars} of 5 stars`}>
                          {starsFor(m.stars)}
                        </span>
                      </div>
                      <p className="text-xs opacity-80">
                        {NPCS[m.target].name}
                        {m.escorts ? ` and ${m.escorts} navy escort` : ""} · not for sale: she sails only for this mission
                      </p>
                      <p className="mt-0.5 text-sm">{m.brief}</p>
                    </li>
                  );
                })}
              </ul>
              <BlackTideBoard seals={seals} />
              <p className="g-pixel mt-3 text-sm">Your ships (you sail one you own; navy patrols sail the same class, mission ships are matched to it)</p>
              {BATTLE_CLASS_IDS.some((id) => fleet[id]) ? null : (
                <p className="mt-1 rounded-md border-2 border-[#8a2a20] bg-[#f6e7c0] px-3 py-2 text-sm">
                  You have no ship yet. Choose your first ship or build one at the Shipyard on your island, then come back to set sail.
                </p>
              )}
              <div className="mt-1 grid grid-cols-2 gap-2">
                {BATTLE_CLASS_IDS.filter((id) => fleet[id]).map((id) => {
                  const c = BATTLE_CLASSES[id];
                  const own = fleet[id]!;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={cls === id}
                      disabled={own.inPort === 0}
                      onClick={() => choose(id)}
                      className={`rounded-md border-2 px-2 py-1.5 text-left disabled:opacity-60 ${cls === id ? "border-[#9c7428] bg-[#f6e7c0]" : "border-transparent bg-[#e4cd98] hover:bg-[#ecd8a8]"}`}
                    >
                      <span className="g-pixel block text-lg leading-tight">
                        {c.name}
                        {own.count > 1 ? <span className="text-sm opacity-70"> ×{own.count}</span> : null}
                      </span>
                      {own.inPort === 0 ? <span className="block text-[11px] font-bold leading-snug text-[#8a2a20]">Away on a voyage</span> : null}
                      <span className="block text-[11px] leading-snug opacity-80">
                        Hull <b className="g-num">{c.hull}</b> · Speed <b className="g-num">{Math.round(c.maxSpeed * 1.25)}</b> kn · Range <b className="g-num">{c.range}</b>
                      </span>
                      <span className="block text-[11px] leading-snug opacity-80">
                        Mines <b className="g-num">{c.mines}</b> · Fire barrels <b className="g-num">{c.barrels}</b>
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button type="button" className="g-btn px-6 text-lg" onClick={begin} disabled={!canSail}>
                  Set sail
                </button>
                <Link href="/play" className="g-btn inline-flex items-center px-4">
                  Back to the island
                </Link>
                <span className="ml-auto text-xs">
                  <b className="g-num">{record.wins}</b> won · <b className="g-num">{record.missions}</b> missions · <b className="g-num">{record.xp}</b> practice XP
                </span>
              </div>
              <ul className="mt-3 space-y-1 text-xs">
                <li>
                  <b>Fair at every class:</b> navy patrols sail your own class, and every mission ship&apos;s strength is a share of your class, so a dearer ship never decides a fight.
                </li>
                <li>
                  <b>Treasure:</b> a sunk navy ship, a done mission, a beaten lord or a taken harbour leaves a surprise chest floating: sail over it before it sinks ({CHEST.floatSeconds} s). Inside: {CHEST_TIERS[0].diamonds[0]} to {CHEST.maxDiamonds} Diamonds for the weekly race; up to {CHEST.perDay} chests a day (
                  {chestsTaken < CHEST.perDay ? `${chestsTaken} taken today` : "today's are taken"}). A ship that goes down comes home a wreck: repair her on the island with Diamonds and Wood.
                </li>
                <li>
                  <b>Boarding:</b> a passenger packet or a treasure galleon beaten badly enough strikes her colours: come alongside slowly and stay there to board her.
                </li>
                <li>
                  <b>Shot:</b> round shot holes the hull · chain shot shreds sails and slows them, with no sails left a ship stops dead (shorter range) · grapeshot cuts down the crew so they reload slower, the fewer the slower (shortest range) · fire shot sets the ship ablaze (slower to load). <b>Mines</b> drop astern; <b>fire barrels</b> leave burning oil on the sea.
                </li>
                <li className="hidden md:list-item">
                  <b>Controls:</b> A / D or ← / → steer · W / S or ↑ / ↓ set sail a step (hold: all the way) · Q fires to port (left), E to starboard (right), Space fires the side that bears · 1 / 2 / 3 / 4 shot · F mine · G fire barrel · H speed boost · M map · drag to look round.
                </li>
              </ul>
            </div>
          </div>
        </>
      ) : null}

      {(phase === "fight" || phase === "over") && s ? (
        <>
          <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-2">
            <div className="flex flex-col items-start gap-1.5">
              <ShipPanel ship={s.player} tone="player" />
              <Minimap s={s} onOpen={() => setMapOpen(true)} />
            </div>
            <div className="flex min-w-0 flex-col items-center gap-1 pt-1">
              <span className="g-chip whitespace-nowrap text-xs text-[#f8ecd2]">
                <span className="g-pixel">{ENCOUNTERS[s.region].place}</span>
                {s.enemy || (s.chest && !s.chest.taken) ? <span className="g-num"> · {Math.round(s.chest && !s.chest.taken ? s.chest.distance : s.distance)} m</span> : null}
              </span>
              {s.outside ? <span className="g-pixel whitespace-nowrap rounded bg-[#7a1f16]/85 px-2 py-0.5 text-sm text-white">The edge of the chart: turn back</span> : null}
              {s.aground ? <span className="g-pixel whitespace-nowrap rounded bg-[#7a1f16]/85 px-2 py-0.5 text-sm text-white">Aground! Turn away</span> : null}
              {s.player.burning && s.player.hull > 0 && phase === "fight" ? <span className="g-pixel whitespace-nowrap rounded bg-[#a33a12]/90 px-2 py-0.5 text-sm text-white">On fire!</span> : null}
              {s.boarding ? (
                <span className="g-pixel flex w-[13rem] flex-col items-center rounded bg-[#3d2a0c]/90 px-2 py-1 text-center text-sm text-[#ffe08a]">
                  {s.boarding.near ? `Boarding the ${s.boarding.name}…` : `${s.boarding.name} has struck: come alongside slowly to board`}
                  <span className="mt-1 block h-1.5 w-full rounded bg-[#1c120b]">
                    <span className="block h-full rounded bg-[#ffd255]" style={{ width: pct(s.boarding.progress) }} />
                  </span>
                </span>
              ) : null}
              {s.chest && !s.chest.taken ? (
                <span className="g-pixel max-w-[10rem] rounded bg-[#3d2a0c]/90 px-2 py-0.5 text-center text-sm text-[#ffe08a] sm:max-w-none sm:whitespace-nowrap">
                  Surprise chest! Sail over it · <span className="g-num">{time(s.chest.left)}</span>
                </span>
              ) : null}
              {s.chest?.taken ? (
                <span className={`g-pixel flex flex-col items-center whitespace-nowrap rounded bg-[#3d2a0c]/90 px-3 py-1 text-[#ffd255] [text-shadow:0_1px_2px_#000] ${s.chest.tier.id === "hoard" ? "animate-pulse ring-2 ring-[#ffd255]" : ""}`}>
                  <span className="text-sm text-[#fff3c4]">
                    {s.chest.tier.id === "hoard" ? "Treasure hoard!" : s.chest.tier.name}
                  </span>
                  <span className={s.chest.tier.id === "hoard" ? "text-4xl" : "text-2xl"}>+{s.chest.diamonds} Diamonds</span>
                  <span className="text-sm">+{(s.chest.diamonds * CFG.season.goldPerDiamond).toLocaleString("en-US")} Gold</span>
                </span>
              ) : null}
              <div className="flex w-[min(22rem,60vw)] flex-col items-center gap-1" aria-live="polite">
                {log.map((l) => (
                  <span key={l.id} className={`g-pixel max-w-full rounded px-2 py-0.5 text-center text-xs sm:text-sm ${l.tone === "gold" ? "bg-[#3d2a0c]/90 text-[#ffe08a]" : l.tone === "good" ? "bg-[#14361f]/90 text-[#bff2c4]" : l.tone === "bad" ? "bg-[#4a1410]/90 text-[#ffc9bd]" : "bg-[#0b2a35]/85 text-[#f8ecd2]"}`}>
                    {l.text}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-start gap-2">
              <div className="flex flex-col items-end gap-1.5">{s.enemy ? <ShipPanel ship={s.enemy} tone="enemy" /> : <div className="h-[3.25rem]" />}</div>
              {/* the sound, top right */}
              <button
                type="button"
                onClick={toggleMute}
                aria-pressed={!muted}
                aria-label={muted ? "Sound off: turn it on" : "Sound on: turn it off"}
                title={muted ? "Sound off" : "Sound on"}
                className="pointer-events-auto grid size-11 place-items-center rounded-full border-2 border-[#8a6a2c] bg-[radial-gradient(circle_at_35%_30%,#3d4b50,#111c20)] shadow-[0_2px_6px_rgb(0_0_0/0.6)]"
              >
                <SoundIcon muted={muted} />
              </button>
            </div>
          </div>

          {/* right: the sail lever */}
          {phase === "fight" && !spyOn ? (
            <div className="absolute right-2 top-[5.25rem] z-10 flex flex-col items-center gap-2 sm:top-[5.75rem]">
              <SailLever level={s.sail} knots={s.player.knots} onSet={setSail} />
            </div>
          ) : null}

          {phase === "fight" ? (
            <>
              {/* bottom left: the compass and the guns */}
              <div className="absolute bottom-2 left-2 z-10 flex items-end gap-2">
                <Compass wind={s.wind} heading={s.heading} />
                <div className="ml-4 flex flex-col items-center gap-1.5 lg:ml-12">
                <ShotRow ammo={s.ammo} onPick={(a) => apiRef.current?.setAmmo(a)} />
                <CannonButton load={s.load} bears={s.bears} ammo={s.ammo} onFire={() => {
                  const api = apiRef.current;
                  if (!api) return;
                  // the side that bears; with none bearing, both broadsides
                  const b = api.snapshot().bears;
                  if (b) api.fire(b);
                  else {
                    api.fire(-1);
                    api.fire(1);
                  }
                }} onSide={(side) => apiRef.current?.fire(side)} />
                </div>
                {/* the mine and the fire barrel, beside the guns */}
                <div className="mb-1 flex flex-col gap-2 lg:flex-row lg:items-end">
                  <RoundStore kind="mine" left={s.mines} max={s.minesMax} ready={s.dropReady} onUse={() => apiRef.current?.drop("mine")} />
                  <RoundStore kind="barrel" left={s.barrels} max={s.barrelsMax} ready={s.dropReady} onUse={() => apiRef.current?.drop("barrel")} />
                  <BoostButton active={s.boost} ready={s.boostReady} onUse={() => apiRef.current?.boost()} />
                </div>
              </div>

              {/* bottom centre: the shot, the chart, the spyglass and the menu */}
              {/* (a little right of the middle on a narrow screen, clear of the guns and stores on the left) */}
              <div className="absolute bottom-2 left-[64%] z-20 flex -translate-x-1/2 items-end gap-2 lg:left-[max(50%,44rem)]">
                <PlainButton label="Map (M)" onClick={() => setMapOpen(true)}>
                  <MapIcon />
                </PlainButton>
                <PlainButton label="Spyglass (Z)" onClick={() => toggleSpy()} active={spyOn}>
                  <SpyIcon />
                </PlainButton>
                <PlainButton label={`Sea: ${sea === "ocean" ? "realistic" : "classic"} (tap to switch)`} onClick={toggleSea}>
                  <SeaIcon sea={sea} />
                </PlainButton>
                {/* home to Port Haven at once */}
                <PlainButton label={s.canTravel ? "Sail home to Port Haven" : "Home to Port Haven: a ship is coming for you"} onClick={() => travel(() => apiRef.current?.travelTo(HARBOUR.x, HARBOUR.z + 70, "Port Haven", Math.PI / 2) ?? false)}>
                  <PortIcon />
                </PlainButton>
              </div>

              {/* near Port Haven: drop anchor and go ashore */}
              {leftHarbour && Math.hypot(s.at.x - HARBOUR.x, s.at.z - HARBOUR.z) < ANCHOR_REACH && s.player.hull > 0 ? (
                <div className="absolute bottom-[6.5rem] left-1/2 z-20 -translate-x-1/2 sm:bottom-[7.5rem]">
                  <AnchorPrompt onDrop={dropAnchor} canDrop={s.canTravel && !anchoring} busy={anchoring} />
                </div>
              ) : null}

              {/* bottom right: the ship's wheel */}
              {!spyOn ? (
                <div className="absolute bottom-2 right-2 z-10">
                  <ShipWheel rudder={s.rudder} onWheel={(v) => apiRef.current?.setWheel(v)} />
                </div>
              ) : null}
            </>
          ) : null}

          {mapOpen ? (
            <div className="absolute inset-0 z-30 bg-[#0b1a22]/60 p-2 sm:p-6">
              <div className="g-parchment relative flex size-full flex-col overflow-hidden p-2">
                <div className="flex items-center justify-between gap-2 px-2 pb-1">
                  <h2 className="g-pixel text-2xl">The Corsair Sea</h2>
                  <span className="hidden text-xs sm:inline">Tap an island, a mission or the sea, then Set Sail · red ring: coming for you</span>
                  <button type="button" className="g-btn px-3 text-sm" onClick={() => setMapOpen(false)}>
                    Close (M)
                  </button>
                </div>
                {place ? (
                  <PlaceCardView
                    place={place}
                    canTravel={s.canTravel}
                    onClose={() => setPlace(null)}
                    onSail={() => {
                      const go = place.go;
                      setPlace(null);
                      travel(go);
                    }}
                  />
                ) : null}
                <SeaChart
                  wins={record.wins}
                  boxWidth={() => window.innerWidth}
                  className="relative min-h-0 flex-1 rounded"
                  live={{ at: { x: s.at.x, z: s.at.z, heading: s.heading }, ships: s.ships, missions: s.missions, course: null, lord: s.lord ? { name: lordById(s.lord.id).name, title: lordById(s.lord.id).title, x: s.lord.x, z: s.lord.z } : null }}
                  onPick={pickOnChart}
                />
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {phase === "over" && result ? (
        <div className="absolute inset-0 z-20 grid place-items-center p-3">
          <div className="g-parchment w-full max-w-md p-5 text-center">
            <h2 className="g-pixel text-4xl">Sunk!</h2>
            <p className="mt-1 text-sm">Your ship goes down. Live to sail another day, Captain.</p>
            <dl className="mx-auto mt-3 grid max-w-xs grid-cols-2 gap-x-4 gap-y-1 text-left text-sm">
              <dt>Time at sea</dt>
              <dd className="g-num text-right">{time(result.tally.seconds)}</dd>
              <dt>Ships sunk</dt>
              <dd className="g-num text-right">{result.tally.sunk}</dd>
              <dt>Missions done</dt>
              <dd className="g-num text-right">{result.tally.missions}</dd>
              <dt>Shots / hits</dt>
              <dd className="g-num text-right">
                {result.tally.shots} / {result.tally.hits}
              </dd>
              <dt className="font-bold">Practice XP</dt>
              <dd className="g-num text-right">+{result.xp}</dd>
              <dt className="font-bold">Chests</dt>
              <dd className="g-num text-right">{result.tally.diamonds ? `+${result.tally.diamonds} Diamonds, +${(result.tally.diamonds * CFG.season.goldPerDiamond).toLocaleString("en-US")} Gold` : "none"}</dd>
            </dl>
            <p className="mt-2 text-xs opacity-80">
              {record.wins} won · {record.missions} missions · {record.xp} practice XP
              {result.tally.diamonds ? " · the Diamonds count for this week's race when you are back on the island" : ""}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <button type="button" className="g-btn px-5" onClick={begin}>
                Set sail again
              </button>
              <button type="button" className="g-btn px-4" onClick={toStart}>
                Change ship
              </button>
              <Link href="/play" className="g-btn inline-flex items-center px-4">
                Island
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** How near the harbour mouth (m) the anchor can go down. */
const ANCHOR_REACH = 230;

/** The anchor prompt: an anchor in a square, and the harbour's name. */
function AnchorPrompt({ onDrop, canDrop, busy }: { onDrop: () => void; canDrop: boolean; busy: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={onDrop}
        disabled={!canDrop}
        className="flex items-center overflow-hidden rounded-md border-2 border-[#8a6a2c] bg-[#0b1a22]/85 pr-5 shadow-[0_4px_12px_rgb(0_0_0/0.6)] transition-transform hover:scale-[1.03] disabled:opacity-60"
      >
        <span className="grid size-14 place-items-center border-r-2 border-[#8a6a2c] bg-[radial-gradient(circle_at_35%_30%,#5a6a70,#1c2a30)]">
          <svg viewBox="0 0 40 40" className="size-10" aria-hidden>
            <g fill="none" stroke="#e8c25a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="20" cy="7" r="3.2" />
              <path d="M20 10.5 V34" />
              <path d="M13 16 H27" />
              <path d="M7 26 Q9 35 20 35 Q31 35 33 26" />
              <path d="M7 26 L4.5 28.5 M7 26 L10 28 M33 26 L35.5 28.5 M33 26 L30 28" />
            </g>
          </svg>
        </span>
        <span className="pl-4 text-left leading-tight">
          <span className="block font-[Georgia,serif] text-xl text-[#f8ecd2] sm:text-2xl">{busy ? "Letting go the anchor…" : "Drop anchor"}</span>
          <span className="block font-[Georgia,serif] text-sm text-[#e8c25a]">Port Haven · go ashore</span>
        </span>
      </button>
      {!canDrop && !busy ? <span className="rounded bg-[#4a1410]/90 px-2 py-0.5 text-xs text-[#ffc9bd]">A ship is coming for you: deal with her first.</span> : null}
    </div>
  );
}

/** A place tapped on the chart: what it is, a few lines about it, how far and how long under sail, and how to get there. */
interface PlaceCard {
  title: string;
  kind: string;
  lines: string[];
  distance: number;
  /** Minutes at the ship's best speed under full sail. */
  minutes: number;
  go: () => boolean;
}

const isleKind = (port: string | undefined, R: number) =>
  port === "town" ? "Free town · harbour" : port === "fort" ? "Navy fort" : port === "lighthouse" ? "Lighthouse isle" : R > 300 ? "Uninhabited island" : "Uninhabited cay";
const isleBlurb = (port: string | undefined, R: number) =>
  port === "town"
    ? "A free town with a busy harbour. Merchantmen and passenger packets call here."
    : port === "fort"
      ? "A navy fort guards this island. The king's ships call here, and treasure galleons run for its guns."
      : port === "lighthouse"
        ? "A lighthouse on the rocks guides ships into port. Treasure galleons and packets make for its light."
        : R > 300
          ? "Wooded hills, long beaches and hidden coves. No one lives here."
          : "Palms, white sand and rocks. A good place to lie low.";

const travelTime = (minutes: number) => (minutes < 1 ? "under a minute" : minutes < 60 ? `${Math.round(minutes)} min` : `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min`);

/** The place card: name, what it is, the distance and the time under sail, and Set Sail, which takes the ship straight there. */
function PlaceCardView({ place, canTravel, onClose, onSail, blocked = "A ship is coming for you: fight or get clear first." }: { place: PlaceCard; canTravel: boolean; onClose: () => void; onSail: () => void; blocked?: string }) {
  return (
    <div className="absolute inset-0 z-10 grid place-items-center bg-black/25 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-label={place.title}
        onClick={(e) => e.stopPropagation()}
        className="relative w-[min(34rem,96%)] rounded-md border-4 border-[#2b2f2a] bg-[#7d8274] bg-[radial-gradient(circle_at_30%_20%,rgb(255_255_255/0.12),transparent_60%)] p-5 text-[#141611] shadow-[0_10px_40px_rgb(0_0_0/0.6),inset_0_0_60px_rgb(0_0_0/0.35)] sm:p-7"
      >
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-2 top-2 grid size-10 place-items-center rounded border-2 border-[#1a1c18] bg-[#2b2f2a] text-2xl font-black text-[#e8e2cf] shadow">
          ✕
        </button>
        <h3 className="pr-12 font-[Georgia,serif] text-3xl sm:text-4xl">{place.title}</h3>
        <p className="mt-1 font-[Georgia,serif] text-lg italic opacity-80">{place.kind}</p>
        <div className="mt-3 space-y-2 font-[Georgia,serif] text-base leading-snug sm:text-lg">
          {place.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-3 font-[Georgia,serif] text-base sm:text-lg">
          <dt>Distance:</dt>
          <dd>{(place.distance / 1852).toFixed(1)} nautical miles ({metres(place.distance)})</dd>
          <dt>Travel time:</dt>
          <dd>{travelTime(place.minutes)} under full sail</dd>
        </dl>
        <div className="mt-5 flex flex-col items-end gap-1">
          <button
            type="button"
            onClick={onSail}
            disabled={!canTravel}
            className="min-w-[13rem] rounded border-2 border-[#151713] bg-gradient-to-b from-[#4a5143] to-[#272b23] px-8 py-2.5 font-[Georgia,serif] text-2xl text-[#e8e2cf] shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_3px_8px_rgb(0_0_0/0.5)] hover:from-[#566049] disabled:opacity-50"
          >
            Set Sail
          </button>
          {!canTravel ? <p className="text-sm font-bold text-[#5a1410]">{blocked}</p> : null}
        </div>
      </div>
    </div>
  );
}


/** The islands' outlines in the world, for the minimap (each a ring of points round its coast), and Port Haven's. */
const ISLE_RINGS: { x: number; z: number }[][] = [
  ...ISLE_SHAPES.map((sh) => Array.from({ length: 28 }, (_, i) => coastPoint(sh, (i / 28) * Math.PI * 2, 1))),
  (() => {
    const c = toWorld(CHART_HOME.x, CHART_HOME.y);
    return Array.from({ length: 28 }, (_, i) => {
      const t = (i / 28) * Math.PI * 2;
      return { x: c.x + Math.cos(t) * 150, z: c.z + Math.sin(t) * 115 };
    });
  })(),
];

/** Metres from the centre to the minimap's edge. */
const MINI_R = 1100;

/** The minimap: north up, the captain in the middle; islands, ships (red ring: coming for him), mission ships, the chest. */
function Minimap({ s, onOpen }: { s: BattleSnapshot; onOpen: () => void }) {
  const R = 46;
  const k = R / MINI_R;
  const toMini = (x: number, z: number) => ({ x: (x - s.at.x) * k, y: (z - s.at.z) * k });
  const rings = useMemo(() => ISLE_RINGS, []);
  const islePaths = rings
    .filter((ring) => ring.some((p) => Math.abs(p.x - s.at.x) < MINI_R * 1.5 && Math.abs(p.z - s.at.z) < MINI_R * 1.5))
    .map((ring) => "M" + ring.map((p) => `${((p.x - s.at.x) * k).toFixed(1)} ${((p.z - s.at.z) * k).toFixed(1)}`).join(" L") + "Z");
  const edge = (x: number, y: number) => {
    const d = Math.hypot(x, y);
    return d > R - 4 ? { x: (x / d) * (R - 4), y: (y / d) * (R - 4), off: true } : { x, y, off: false };
  };
  return (
    <button type="button" onClick={onOpen} className="pointer-events-auto rounded-full" aria-label="Minimap: open the map (M)">
      <svg viewBox={`${-R - 2} ${-R - 2} ${2 * R + 4} ${2 * R + 4}`} className="size-[6.5rem] drop-shadow-[0_2px_3px_rgb(0_0_0/0.6)] sm:size-[8rem]">
        <defs>
          <clipPath id="mini-clip">
            <circle r={R} />
          </clipPath>
        </defs>
        <circle r={R + 1.5} fill="#5a4026" />
        <circle r={R} fill="#2f7fa8" />
        <g clipPath="url(#mini-clip)">
          {islePaths.map((d, i) => (
            <path key={i} d={d} fill="#e4d8bb" stroke="#7fe0d0" strokeWidth="1.2" />
          ))}
          {s.ships
            .filter((m) => !m.sinking)
            .map((m) => {
              const p = toMini(m.x, m.z);
              if (Math.hypot(p.x, p.y) > R + 4) return null;
              return (
                <g key={m.id}>
                  {m.engaged ? <circle cx={p.x} cy={p.y} r="4.4" fill="none" stroke="#ff5a3c" strokeWidth="1.2" /> : null}
                  <circle cx={p.x} cy={p.y} r={m.mission ? 2.8 : 2.2} fill={MARK_COLOURS[m.type].hull} stroke={m.mission ? "#ffd255" : "#0b1a22"} strokeWidth="0.9" />
                </g>
              );
            })}
        </g>
        {/* mission ships beyond the edge: a gold tick on the rim the way to go */}
        {s.missions
          .filter((m) => m.status === "open" || m.status === "struck")
          .map((m) => {
            const p = toMini(m.x, m.z);
            const e = edge(p.x, p.y);
            if (!e.off) return null;
            return <circle key={m.id} cx={e.x} cy={e.y} r="2.6" fill="#ffd255" stroke="#3d2a0c" strokeWidth="0.8" />;
          })}
        {s.chest && !s.chest.taken ? (() => {
          const a = s.heading + s.chest.bearing;
          const e = edge(Math.cos(a) * s.chest.distance * k, -Math.sin(a) * s.chest.distance * k);
          return <rect x={e.x - 2.2} y={e.y - 2.2} width="4.4" height="4.4" fill="#ffd255" stroke="#3d2a0c" strokeWidth="0.8" />;
        })() : null}
        {/* the captain: an arrow along his heading */}
        <path d="M5 0 L-3.5 3 L-2 0 L-3.5 -3 Z" fill="#fff" stroke="#3a2414" strokeWidth="0.8" transform={`rotate(${((-s.heading * 180) / Math.PI).toFixed(1)})`} />
        <text y={-R + 8} textAnchor="middle" fontSize="7" fill="#f8ecd2" fontWeight="700">
          N
        </text>
      </svg>
    </button>
  );
}

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-20 grid place-items-center p-4">
      <div className="g-parchment max-w-sm p-5 text-center">{children}</div>
    </div>
  );
}

/** The damage a volley just did, in red, rising and fading over a second and a half. */
function Hurt({ amount, age }: { amount: number; age: number }) {
  return (
    <div
      className="g-num pointer-events-none text-lg font-extrabold text-[#ff5a3c] [text-shadow:0_1px_0_#2a0a04,0_0_6px_#000]"
      style={{ opacity: Math.max(0, 1 - age / 1.4), transform: `translateY(${(-age * 14).toFixed(1)}px)` }}
    >
      −{amount}%
    </div>
  );
}

/**
 * A ship's state as a top-down hull: the band round the hull is its health,
 * draining from the stern to the bow and turning from green through yellow to red; inside, a cream bar for the sails and
 * a blue one for the crew. Beside it, the ship's name, speed and side. The enemy's points the other way (bow to the
 * centre of the screen).
 */
function ShipPanel({ ship, tone }: { ship: ShipView; tone: "player" | "enemy" }) {
  const sunk = ship.hull <= 0;
  const struck = ship.hurtAge < 0.35 && !sunk;
  const enemy = tone === "enemy";
  return (
    <div className={`relative flex items-start gap-1.5 ${enemy ? "flex-row-reverse" : ""}`}>
      {ship.hurt > 0 && ship.hurtAge < 1.4 && !sunk ? (
        <div className={`absolute top-full mt-1 ${enemy ? "right-2" : "left-2"}`}>
          <Hurt amount={ship.hurt} age={ship.hurtAge} />
        </div>
      ) : null}
      <ShipGauge hull={ship.hull} sails={ship.sails} crew={ship.crewMax ? ship.crew / ship.crewMax : 0} flip={enemy} struck={struck} sunk={sunk} />
      <div className={`hidden rounded-lg bg-[#0b2a35]/80 px-2.5 py-1 text-center leading-tight text-[#f8ecd2] shadow-[inset_0_0_0_1px_rgb(240_201_107/0.25)] min-[420px]:block`}>
        <div className="g-pixel max-w-[9rem] truncate text-sm">{ship.name}</div>
        <div className="g-num text-xs">{ship.knots.toFixed(1)} kn</div>
        <div className="g-pixel text-xs opacity-80">{sunk ? "sunk" : ship.struck ? "struck" : ship.type === "player" ? "pirate" : ship.type === "navy" ? "navy" : ship.type === "lord" ? "pirate lord" : "mission ship"}</div>
      </div>
    </div>
  );
}

const HULL_PATH = "M6 32 C6 18 14 10 40 8 L132 8 C150 8 166 14 186 32 C166 50 150 56 132 56 L40 56 C14 54 6 46 6 32 Z";

/** Health colour: green when sound, yellow at half, red when nearly gone. */
const hullColour = (v: number) => (v > 0.6 ? "#5fd35a" : v > 0.3 ? "#f2c94c" : "#e8513a");

function ShipGauge({ hull, sails, crew, flip, struck, sunk }: { hull: number; sails: number; crew: number; flip: boolean; struck: boolean; sunk: boolean }) {
  const h = Math.max(0, Math.min(1, hull));
  const id = flip ? "g-enemy" : "g-player";
  return (
    <svg
      viewBox="0 0 192 64"
      className={`h-auto w-[min(40vw,12rem)] drop-shadow-[0_2px_3px_rgb(0_0_0/0.6)] ${struck ? "brightness-150" : ""}`}
      style={flip ? { transform: "scaleX(-1)" } : undefined}
      role="img"
      aria-label={`Hull ${Math.round(h * 100)} %, sails ${Math.round(sails * 100)} %, crew ${Math.round(crew * 100)} %`}
    >
      <defs>
        <clipPath id={`${id}-health`}>
          {/* the band drains from the stern (left) towards the bow */}
          <rect x={6 + (1 - h) * 180} y="0" width="192" height="64" />
        </clipPath>
        <linearGradient id={`${id}-wood`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6b4a2c" />
          <stop offset="0.5" stopColor="#3d2a1a" />
          <stop offset="1" stopColor="#2a1c11" />
        </linearGradient>
      </defs>
      {/* the hull */}
      <path d={HULL_PATH} fill={`url(#${id}-wood)`} stroke="#1a110a" strokeWidth="3" />
      {/* health: an empty band, and the part still sound */}
      <path d={HULL_PATH} fill="none" stroke="#1c120b" strokeWidth="9" opacity="0.8" transform="translate(96 32) scale(0.9) translate(-96 -32)" />
      {!sunk ? (
        <path d={HULL_PATH} fill="none" stroke={hullColour(h)} strokeWidth="7" strokeLinejoin="round" clipPath={`url(#${id}-health)`} transform="translate(96 32) scale(0.9) translate(-96 -32)" />
      ) : null}
      {/* deck planks */}
      {[24, 32, 40].map((y) => (
        <line key={y} x1="34" y1={y} x2="150" y2={y} stroke="#24170d" strokeWidth="1" opacity="0.5" />
      ))}
      {/* sails and crew */}
      <rect x="40" y="21" width="104" height="8" rx="2" fill="#1c120b" opacity="0.85" />
      <rect x="40" y="21" width={104 * Math.max(0, Math.min(1, sails))} height="8" rx="2" fill="#f3ead2" />
      <rect x="40" y="35" width="104" height="8" rx="2" fill="#1c120b" opacity="0.85" />
      <rect x="40" y="35" width={104 * Math.max(0, Math.min(1, crew))} height="8" rx="2" fill="#3c9be8" />
      {/* the bow's figurehead */}
      <circle cx="178" cy="32" r="3" fill="#d6a945" />
    </svg>
  );
}

const SHORT: Record<Ammo, string> = { round: "Round", chain: "Chain", grape: "Grape", fire: "Fire" };

/**
 * The four shots, drawn to look real: cast iron with a pitted, rusty skin, a sharp highlight and the
 * blue sky caught on its rim; chain shot as two half-balls with forged links between; grape as a stand of iron balls
 * round a spindle in a canvas bag laced with cord; heated shot glowing from orange to white at its heart.
 */
function ShotIcon({ ammo, size = "size-8" }: { ammo: Ammo; size?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (n: string) => `${uid}-${n}`;
  const url = (n: string) => `url(#${id(n)})`;
  /** A cast-iron sphere at (cx, cy) of radius r: the body, its pitted skin, the sky on its rim and the highlight. */
  const iron = (cx: number, cy: number, r: number, key?: string) => (
    <g key={key}>
      <circle cx={cx} cy={cy} r={r} fill={url("iron")} />
      <circle cx={cx} cy={cy} r={r} fill="#6b4a2e" filter={url("pits")} opacity="0.55" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={url("rim")} strokeWidth={r * 0.16} />
      <ellipse cx={cx - r * 0.36} cy={cy - r * 0.4} rx={r * 0.3} ry={r * 0.2} fill="#ffffff" opacity="0.75" filter={url("soft")} transform={`rotate(-30 ${cx - r * 0.36} ${cy - r * 0.4})`} />
      <circle cx={cx - r * 0.42} cy={cy - r * 0.46} r={r * 0.07} fill="#ffffff" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#050607" strokeWidth="0.6" opacity="0.8" />
    </g>
  );
  return (
    <svg viewBox="0 0 64 64" className={`${size} shrink-0`} aria-hidden>
      <defs>
        <radialGradient id={id("iron")} cx="36%" cy="32%" r="72%">
          <stop offset="0" stopColor="#8b9096" />
          <stop offset="0.22" stopColor="#4c5157" />
          <stop offset="0.62" stopColor="#202327" />
          <stop offset="1" stopColor="#08090a" />
        </radialGradient>
        {/* the sky reflected on the shadowed lower rim */}
        <linearGradient id={id("rim")} x1="0.2" y1="0.1" x2="0.8" y2="0.95">
          <stop offset="0" stopColor="#000" stopOpacity="0" />
          <stop offset="0.6" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#7fa8c8" stopOpacity="0.55" />
        </linearGradient>
        <filter id={id("pits")} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.4 1.25" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <filter id={id("soft")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.1" />
        </filter>
        <filter id={id("glow")} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
        <filter id={id("cloth")} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="1.6 0.5" numOctaves="2" seed="3" />
          <feColorMatrix values="0 0 0 0 0.25  0 0 0 0 0.18  0 0 0 0 0.1  0 0 0 0.55 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <radialGradient id={id("hot")} cx="42%" cy="40%" r="62%">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="0.25" stopColor="#ffe08a" />
          <stop offset="0.55" stopColor="#ff8f1f" />
          <stop offset="0.85" stopColor="#c8320e" />
          <stop offset="1" stopColor="#5a1104" />
        </radialGradient>
        <linearGradient id={id("link")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8b9096" />
          <stop offset="0.5" stopColor="#3a3e43" />
          <stop offset="1" stopColor="#111316" />
        </linearGradient>
        <linearGradient id={id("bag")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8a7350" />
          <stop offset="0.4" stopColor="#d8c49a" />
          <stop offset="1" stopColor="#7a6444" />
        </linearGradient>
        <linearGradient id={id("plate")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a8784a" />
          <stop offset="1" stopColor="#5a3a1e" />
        </linearGradient>
      </defs>

      {ammo === "round" ? (
        <g>
          <ellipse cx="33" cy="56" rx="17" ry="3.5" fill="#000" opacity="0.35" filter={url("soft")} />
          {iron(32, 31, 21)}
        </g>
      ) : null}

      {ammo === "chain" ? (
        <g>
          <ellipse cx="32" cy="50" rx="27" ry="3" fill="#000" opacity="0.3" filter={url("soft")} />
          {/* forged links, alternately flat and edge-on */}
          {[0, 1, 2, 3].map((i) => {
            const x = 18.5 + i * 9;
            return i % 2 === 0 ? (
              <g key={i}>
                <rect x={x - 5.5} y="27" width="11" height="8" rx="4" fill="none" stroke={url("link")} strokeWidth="2.6" />
                <rect x={x - 5.5} y="27" width="11" height="8" rx="4" fill="none" stroke="#050607" strokeWidth="0.5" />
              </g>
            ) : (
              <rect key={i} x={x - 5.5} y="29.6" width="11" height="2.8" rx="1.4" fill={url("link")} stroke="#050607" strokeWidth="0.5" />
            );
          })}
          {/* two half-balls, flat faces inward */}
          <g>
            <clipPath id={id("halfL")}>
              <rect x="0" y="0" width="17" height="64" />
            </clipPath>
            <clipPath id={id("halfR")}>
              <rect x="47" y="0" width="17" height="64" />
            </clipPath>
            <g clipPath={url("halfL")}>{iron(8, 31, 13)}</g>
            <rect x="15.5" y="18.5" width="2" height="25" rx="1" fill="#2a2d31" stroke="#050607" strokeWidth="0.5" />
            <g clipPath={url("halfR")}>{iron(56, 31, 13)}</g>
            <rect x="46.5" y="18.5" width="2" height="25" rx="1" fill="#3a3e43" stroke="#050607" strokeWidth="0.5" />
          </g>
        </g>
      ) : null}

      {ammo === "grape" ? (
        <g>
          <ellipse cx="32" cy="58" rx="16" ry="3" fill="#000" opacity="0.35" filter={url("soft")} />
          {/* the wooden base plate and the spindle's head */}
          <ellipse cx="32" cy="53" rx="15" ry="4" fill={url("plate")} stroke="#2a1a0c" strokeWidth="0.8" />
          {/* the canvas bag over the stand of balls, the balls bulging through */}
          <path d="M17 18 Q14 36 17 52 Q32 57 47 52 Q50 36 47 18 Q32 13 17 18 Z" fill={url("bag")} stroke="#4e3c22" strokeWidth="0.9" />
          <path d="M17 18 Q14 36 17 52 Q32 57 47 52 Q50 36 47 18 Q32 13 17 18 Z" fill="#000" filter={url("cloth")} />
          {[
            [23.5, 25], [32, 23.5], [40.5, 25],
            [23, 35], [32, 34], [41, 35],
            [23.5, 45], [32, 45], [40.5, 45],
          ].map(([x, y], i) => (
            <g key={i}>
              <circle cx={x} cy={y} r="4.4" fill="#6e5a3a" opacity="0.6" />
              <ellipse cx={x! - 1.4} cy={y! - 1.6} rx="2" ry="1.2" fill="#f2e2bc" opacity="0.7" />
            </g>
          ))}
          {/* the cord lacing: a net round the bag */}
          {[22, 30, 38, 46].map((y) => (
            <path key={y} d={`M16.5 ${y} Q32 ${y + 4} 47.5 ${y}`} fill="none" stroke="#5a4426" strokeWidth="1.3" />
          ))}
          {[24, 32, 40].map((x) => (
            <path key={x} d={`M${x} 16 Q${x + (x - 32) * 0.15} 36 ${x} 54`} fill="none" stroke="#5a4426" strokeWidth="1.1" />
          ))}
          {/* the spindle and the tie at the top */}
          <rect x="30.4" y="7" width="3.2" height="11" rx="1" fill="#6b4426" stroke="#2a1a0c" strokeWidth="0.6" />
          <ellipse cx="32" cy="17" rx="7" ry="2.4" fill="#8a6a3a" stroke="#4e3c22" strokeWidth="0.8" />
          <path d="M26 16 q6 -5 12 0" fill="none" stroke="#5a4426" strokeWidth="1.6" />
        </g>
      ) : null}

      {ammo === "fire" ? (
        <g>
          {/* heated shot: the heat haze and glow round it, embers, then the ball glowing white at its heart */}
          <circle cx="32" cy="32" r="24" fill="#ff7a1a" opacity="0.55" filter={url("glow")} />
          <path d="M19 26 q-3 -9 4 -15 q-1 6 4 8 q0 -7 6 -11 q-1 7 5 10" fill="none" stroke="#ffb24a" strokeWidth="2" strokeLinecap="round" opacity="0.65" filter={url("soft")} />
          <circle cx="32" cy="33" r="18" fill={url("hot")} />
          <circle cx="32" cy="33" r="18" fill="#7a1a06" filter={url("pits")} opacity="0.35" />
          <ellipse cx="26" cy="27" rx="5" ry="3.2" fill="#fffef4" opacity="0.8" filter={url("soft")} transform="rotate(-30 26 27)" />
          {[
            [13, 18, 1.2],
            [50, 20, 1],
            [48, 46, 1.4],
            [15, 47, 0.9],
            [40, 11, 0.8],
          ].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill="#ffd27a" />
          ))}
        </g>
      ) : null}
    </svg>
  );
}

function StoreIcon({ kind }: { kind: "mine" | "barrel" }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden>
      {kind === "mine" ? (
        <g stroke="#1d1d20" strokeWidth="2" strokeLinecap="round">
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
          <circle cx="12" cy="12" r="5.5" fill="#1d1d20" />
          <circle cx="12" cy="9.5" r="1.2" fill="#e8402f" stroke="none" />
        </g>
      ) : (
        <g>
          <path d="M12 2c2 3 3 4 1 6 2-1 3 0 3 2H8c0-2 2-4 4-8z" fill="#e8622c" />
          <rect x="6.5" y="10" width="11" height="12" rx="3" fill="#6b4426" />
          <path d="M6.5 13.5h11M6.5 18.5h11" stroke="#2b2622" strokeWidth="1.6" />
        </g>
      )}
    </svg>
  );
}

/** The ship's heading (the needle) and where the wind blows to (the blue arrow), north up. */
function Compass({ wind, heading }: { wind: number; heading: number }) {
  // heading frame: 0 = east, π/2 = north; on screen north is up, so a heading h points at (cos h, −sin h) on screen
  const deg = (h: number) => 90 - (h * 180) / Math.PI;
  return (
    <div className="g-wood pointer-events-none grid size-[4.25rem] place-items-center rounded-full !border-[5px] p-0 sm:size-[5.5rem] sm:!border-[6px]" aria-label="Compass">
      <svg viewBox="-50 -50 100 100" className="size-full">
        <text x="0" y="-33" textAnchor="middle" fontSize="13" fill="#f0c96b" fontWeight="700">
          N
        </text>
        <g transform={`rotate(${deg(wind)})`}>
          <line x1="0" y1="26" x2="0" y2="-20" stroke="#3cc4cf" strokeWidth="5" strokeLinecap="round" />
          <path d="M0 -30 L-8 -16 L8 -16 Z" fill="#3cc4cf" />
        </g>
        <g transform={`rotate(${deg(heading)})`}>
          <path d="M0 -24 L5 6 L0 2 L-5 6 Z" fill="#f8ecd2" />
        </g>
      </svg>
    </div>
  );
}

/**
 * The spyglass's view: the scene seen through a round glass — dark all round, a brass rim, a fine
 * cross in the middle, a bearing scale — and below it what is in sight: a ship (what she is, how far, whether she is
 * coming for you, how holed) or the island the glass is on. Drag to turn it, the wheel to change its power.
 */
function SpyglassView({ spy }: { spy: NonNullable<BattleSnapshot["spy"]> }) {
  // heading frame (0 east, π/2 north) to a compass bearing in degrees (0 north, clockwise)
  const brg = Math.round((((90 - (spy.look * 180) / Math.PI) % 360) + 360) % 360);
  const ticks = Array.from({ length: 9 }, (_, i) => i - 4);
  return (
    <div className="pointer-events-none absolute inset-0 z-[15] overflow-hidden" aria-live="polite">
      {/* the dark round the glass, and its brass rim */}
      <div
        className="absolute left-1/2 top-1/2 aspect-square w-[min(88vh,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ boxShadow: "0 0 0 200vmax rgb(4 8 10 / 0.94), inset 0 0 60px 26px rgb(0 0 0 / 0.75)", border: "10px solid #8a6a2c", outline: "3px solid #3a2a12" }}
      >
        {/* the cross */}
        <div className="absolute left-1/2 top-[18%] h-[64%] w-px -translate-x-1/2 bg-black/45" />
        <div className="absolute left-[18%] top-1/2 h-px w-[64%] -translate-y-1/2 bg-black/45" />
        <div className="absolute left-1/2 top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/50" />
        {/* the bearing scale along the top of the glass */}
        <div className="absolute left-1/2 top-[7%] flex -translate-x-1/2 gap-2 whitespace-nowrap text-[9px] font-bold text-[#f3ead2] [text-shadow:0_1px_2px_#000] sm:gap-3 sm:text-[10px]">
          {ticks.map((t) => (
            <span key={t} className={t === 0 ? "text-[#ffd255]" : "opacity-70"}>
              {(((brg + t * 5) % 360) + 360) % 360}°
            </span>
          ))}
        </div>
      </div>
      {/* what is in sight (under the bearing scale, clear of the buttons below) */}
      <div className="absolute inset-x-0 top-[calc(50%-min(44vh,46vw)+min(8vh,8vw)+1.4rem)] flex flex-col items-center gap-1 px-4 text-center">
        {spy.ship ? (
          <span className={`g-pixel rounded px-3 py-1 text-sm ${spy.ship.engaged ? "bg-[#4a1410]/90 text-[#ffc9bd]" : "bg-[#0b2a35]/90 text-[#f8ecd2]"}`}>
            {spy.ship.name} · {spy.ship.distance >= 1000 ? `${(spy.ship.distance / 1000).toFixed(1)} km` : `${Math.round(spy.ship.distance)} m`}
            {spy.ship.struck ? " · struck her colours" : spy.ship.engaged ? (spy.ship.type === "packet" || spy.ship.type === "treasure" ? " · running from you" : " · coming for you!") : " · hasn't seen you"}
            {spy.ship.hull < 0.98 ? ` · hull ${Math.round(spy.ship.hull * 100)}%` : ""}
          </span>
        ) : spy.isle ? (
          <span className="g-pixel rounded bg-[#0b2a35]/90 px-3 py-1 text-sm text-[#f8ecd2]">
            {spy.isle.name} · {spy.isle.distance >= 1000 ? `${(spy.isle.distance / 1000).toFixed(1)} km` : `${Math.round(spy.isle.distance)} m`}
          </span>
        ) : (
          <span className="g-pixel rounded bg-[#0b2a35]/80 px-3 py-1 text-sm text-[#f8ecd2]/80">Open sea</span>
        )}
        <span className="text-xs text-[#f3ead2] [text-shadow:0_1px_2px_#000]">
          ×{spy.power} · bearing {brg}°<span className="hidden sm:inline"> · drag to look round · wheel for power · Z to lower</span>
        </span>
      </div>
    </div>
  );
}

/** A little sail icon for the lever: bare masts, battle sails (topsails) or full sail (every sail set). */
function SailIcon({ level }: { level: SailLevel }) {
  return (
    <svg viewBox="0 0 40 40" className="size-8" aria-hidden>
      <path d="M6 31 Q20 37 34 31 L31 35 Q20 39 9 35 Z" fill="#5a3a20" />
      {[13, 27].map((x) => (
        <line key={x} x1={x} y1={31} x2={x} y2={5} stroke="#3a2414" strokeWidth="1.6" />
      ))}
      {level === 0
        ? [13, 27].map((x) => [10, 18].map((y) => <rect key={`${x}-${y}`} x={x - 6} y={y} width="12" height="2.2" rx="1.1" fill="#e8dcc0" />))
        : [13, 27].map((x) => (
            <g key={x} fill="#f3ead2" stroke="#7a6a50" strokeWidth="0.6">
              {level === 1 ? <path d={`M${x - 6} 7 Q${x} 9 ${x + 6} 7 L${x + 5.5} 11 Q${x} 12.5 ${x - 5.5} 11 Z`} /> : <path d={`M${x - 7} 7 Q${x} 10 ${x + 7} 7 L${x + 6} 15 Q${x} 17 ${x - 6} 15 Z`} />}
              {level === 3 ? <path d={`M${x - 8} 17 Q${x} 21 ${x + 8} 17 L${x + 7} 27 Q${x} 30 ${x - 7} 27 Z`} /> : null}
            </g>
          ))}
    </svg>
  );
}

/**
 * The sail lever: full sail at the top, then half sail, a little sail and the
 * sails furled at the bottom. Tap a notch or drag the knob; it sets the speed, and the
 * ship's canvas furls or sets with it.
 */
function SailLever({ level, knots, onSet }: { level: SailLevel; knots: number; onSet: (l: SailLevel) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const STOPS: SailLevel[] = [3, 2, 1, 0];
  const fromY = (clientY: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return level;
    const t = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    return STOPS[Math.round(t * 3)]!;
  };
  const knobTop = `${((3 - level) / 3) * 100}%`;
  return (
    <div className="flex flex-col items-center gap-1 rounded-full bg-[#0b2a35]/70 px-1.5 py-2 shadow-[inset_0_0_0_1px_rgb(240_201_107/0.3)]" aria-label="Sails">
      <span className="g-num text-[11px] text-[#f8ecd2]">{knots.toFixed(1)} kn</span>
      <div className="relative flex h-[clamp(5.5rem,20vh,11rem)] w-12 flex-col items-center justify-between">
        {/* the slot */}
        <div
          ref={track}
          className="absolute inset-y-4 left-1/2 w-2 -translate-x-1/2 touch-none rounded-full bg-[#1c120b] shadow-[inset_0_1px_3px_#000]"
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            onSet(fromY(e.clientY));
          }}
          onPointerMove={(e) => dragging.current && onSet(fromY(e.clientY))}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        />
        {/* the knob, riding in the slot */}
        <div className="pointer-events-none absolute inset-y-4 left-1/2 w-0 -translate-x-1/2">
          <div className="absolute left-1/2 size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#8a6a2c] bg-[radial-gradient(circle_at_35%_30%,#4a5a60,#16242a)] shadow-[0_2px_6px_rgb(0_0_0/0.6)] transition-[top] duration-200" style={{ top: knobTop }}>
            <div className="grid size-full place-items-center">
              <SailIcon level={level} />
            </div>
          </div>
        </div>
        {/* the notches: tap one */}
        {STOPS.map((l) => (
          <button key={l} type="button" onClick={() => onSet(l)} aria-pressed={level === l} aria-label={SAIL_NAMES[l]} title={`${SAIL_NAMES[l]} (W / S)`} className="relative z-[1] h-8 w-12 opacity-0" />
        ))}
      </div>
      <span className="g-pixel max-w-[4.5rem] text-center text-[10px] leading-tight text-[#f8ecd2]">{SAIL_NAMES[level]}</span>
    </div>
  );
}

/** A round button of the HUD: a dark disc with a brass rim. */
function IconButton({ label, onClick, active, children, disabled }: { label: string; onClick: () => void; active?: boolean; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`grid size-12 place-items-center rounded-full border-2 bg-[radial-gradient(circle_at_35%_30%,#3d4b50,#111c20)] shadow-[0_2px_6px_rgb(0_0_0/0.6)] disabled:opacity-45 sm:size-14 ${active ? "border-[#f0c96b]" : "border-[#8a6a2c]"}`}
    >
      {children}
    </button>
  );
}

/** A sea chart on parchment, its ends rolled, with an island, a dotted course and an X. */
function MapIcon() {
  return (
    <svg viewBox="0 0 64 52" className="size-full" aria-hidden>
      <path d="M8 8 Q20 4 32 8 T56 8 L56 44 Q44 48 32 44 T8 44 Z" fill="#e6d3a2" stroke="#6b4a2a" strokeWidth="1.6" />
      <path d="M8 8 Q20 4 32 8 T56 8 L56 44 Q44 48 32 44 T8 44 Z" fill="none" stroke="#b89a5e" strokeWidth="0.8" transform="translate(0 2)" opacity="0.5" />
      <rect x="3" y="5" width="7" height="42" rx="3.5" fill="#c9a96a" stroke="#6b4a2a" strokeWidth="1.4" />
      <rect x="54" y="5" width="7" height="42" rx="3.5" fill="#c9a96a" stroke="#6b4a2a" strokeWidth="1.4" />
      <path d="M17 17 q5 -5 11 -1 q4 4 -1 8 q-6 3 -10 -2 Z" fill="#9db06a" stroke="#5a6a30" strokeWidth="1" />
      <path d="M26 24 q6 6 13 3 t8 6" fill="none" stroke="#8a2a20" strokeWidth="1.6" strokeDasharray="2.5 2" />
      <path d="M44 31 l5 5 m0 -5 l-5 5" stroke="#8a2a20" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M44 14 l0 7 m-3.5 -3.5 l7 0" stroke="#6b4a2a" strokeWidth="1.2" />
    </svg>
  );
}

/** A brass spyglass, drawn long and drawn out: three tubes, the eyepiece at one end and the glass at the other. */
function SpyIcon() {
  return (
    <svg viewBox="0 0 64 52" className="size-full" aria-hidden>
      <g transform="rotate(-24 32 26)">
        {/* eyepiece and the narrow draw */}
        <rect x="4" y="22" width="8" height="8" rx="1.5" fill="#3a2a14" />
        <rect x="11" y="21" width="13" height="10" rx="1.5" fill="#d9ad4a" stroke="#6b4a12" strokeWidth="1.2" />
        <rect x="11" y="23" width="13" height="2" fill="#f6dc8a" opacity="0.8" />
        {/* the middle tube, leather-wrapped */}
        <rect x="23" y="19" width="15" height="14" rx="1.5" fill="#6b3f22" stroke="#3a2412" strokeWidth="1.2" />
        <rect x="23" y="19" width="2.5" height="14" fill="#d9ad4a" stroke="#6b4a12" strokeWidth="0.8" />
        {/* the big tube and its glass */}
        <rect x="37" y="16" width="18" height="20" rx="2" fill="#d9ad4a" stroke="#6b4a12" strokeWidth="1.3" />
        <rect x="37" y="18" width="18" height="3" fill="#f6dc8a" opacity="0.8" />
        <rect x="36" y="16" width="3" height="20" fill="#b8892e" stroke="#6b4a12" strokeWidth="0.8" />
        <ellipse cx="56" cy="26" rx="3.5" ry="10" fill="#7fc4e8" stroke="#6b4a12" strokeWidth="1.3" />
        <ellipse cx="55.5" cy="22" rx="1.2" ry="3" fill="#ffffff" opacity="0.8" />
      </g>
    </svg>
  );
}

/** The four shots, over the cannon: tap one to load it next (1 / 2 / 3 / 4); the one chosen is ringed in gold. */
function ShotRow({ ammo, onPick }: { ammo: Ammo; onPick: (a: Ammo) => void }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Shot">
      {AMMO_IDS.map((a, i) => (
        <button
          key={a}
          type="button"
          onClick={() => onPick(a)}
          aria-pressed={ammo === a}
          aria-label={`${AMMO[a].name} (${i + 1}): ${AMMO[a].role}`}
          title={`${AMMO[a].name} (${i + 1}): ${AMMO[a].role}`}
          className={`relative grid size-10 place-items-center rounded-full border-2 bg-[radial-gradient(circle_at_35%_30%,#f1e6c8,#cdb889)] shadow-[0_2px_5px_rgb(0_0_0/0.55)] transition-transform sm:size-11 ${ammo === a ? "scale-110 border-[#f0c96b] ring-2 ring-[#ffd255]" : "border-[#6b4a2a] opacity-90 hover:opacity-100"}`}
        >
          <ShotIcon ammo={a} />
          <KeyCap k={String(i + 1)} className="-top-3.5 left-1/2 -translate-x-1/2" />
        </button>
      ))}
    </div>
  );
}

/** A HUD button drawn as the thing itself (a chart, a spyglass), with a soft shadow and no badge round it. */
function PlainButton({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`grid h-14 w-16 place-items-center drop-shadow-[0_3px_4px_rgb(0_0_0/0.7)] transition-transform hover:scale-105 sm:h-16 sm:w-[4.5rem] ${active ? "scale-110 drop-shadow-[0_0_8px_rgb(240_201_107/0.9)]" : ""}`}
    >
      {children}
    </button>
  );
}

/**
 * The Black Tide on the start screen: ten lords who split the Caribbean by a secret pact, each
 * holding a Tide Seal. The seals taken, the lord out now in full, the rest still to come (Morrow last, once nine are
 * broken).
 */
function BlackTideBoard({ seals }: { seals: LordId[] }) {
  const next = nextLord(seals);
  return (
    <section className="mt-3 rounded-md border-2 border-[#5a1010] bg-[#2a1210] p-3 text-[#f3ead2]">
      <div className="flex items-baseline justify-between gap-2">
        <p className="g-pixel text-lg text-[#f0c96b]">The Black Tide</p>
        <span className="g-pixel text-sm text-[#f0c96b]">
          Seals {seals.length} / {LORDS.length}
        </span>
      </div>
      <p className="mt-1 text-xs leading-snug opacity-90">
        When the Spanish fleet left, ten captains split the Caribbean by a secret pact, each holding a Tide Seal. Now they take tribute from every
        ship — and Port Haven is next. Break their hold one lord at a time; the nine seals show where their founder waits.
      </p>
      {next ? <LordCard def={next} /> : <p className="g-pixel mt-2 text-sm text-[#f0c96b]">The Black Tide is broken. The seas are yours, captain.</p>}
      <ol className="mt-2 grid grid-cols-2 gap-1 text-xs sm:grid-cols-5">
        {LORDS.map((l) => {
          const taken = seals.includes(l.id);
          const now = next?.id === l.id;
          return (
            <li key={l.id} className={`rounded border px-1.5 py-1 leading-tight ${taken ? "border-[#c9a24a] bg-[#4a2a10]" : now ? "border-[#e8513a] bg-[#4a0c0c]" : "border-[#5a3a2a] opacity-60"}`} title={taken || now ? `${l.name}, ${l.title}` : "Still hidden"}>
              <span className="g-num mr-1 text-[#f0c96b]">{l.order}</span>
              {taken ? "✓ " : now ? "⚔ " : "🔒 "}
              {taken || now ? l.name.replace(/\u201c.*\u201d /, "") : "???"}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The lord out now: who she is, where, her ship and way of fighting, the reward. */
function LordCard({ def }: { def: LordDef }) {
  return (
    <div className="mt-2 rounded border border-[#e8513a] bg-[#3a0c0c] px-3 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="g-pixel text-base leading-tight text-[#f3ead2]">{def.name}</span>
        <span className="text-sm text-[#f0c96b]" aria-label={`${def.stars} of 5 stars`}>
          {starsFor(def.stars)}
        </span>
      </div>
      <p className="text-xs italic text-[#e8c9a0]">
        {def.title} · {def.waters} · {def.shipName}
      </p>
      <p className="mt-1 text-sm leading-snug">{def.blurb}</p>
      <p className="mt-1 text-xs leading-snug text-[#f0c96b]">How to win: {def.hint}</p>
      <p className="mt-1 text-[11px] opacity-80">
        Tap the skull on the chart to sail there.
      </p>
    </div>
  );
}

/** A mine or a fire barrel: a round button with how many are left. */
function RoundStore({ kind, left, max, ready, onUse }: { kind: "mine" | "barrel"; left: number; max: number; ready: boolean; onUse: () => void }) {
  return (
    <div className="relative">
      <IconButton label={`${kind === "mine" ? "Drop a mine astern (F)" : "Throw a fire barrel (G)"}: ${left} of ${max} left`} onClick={onUse} disabled={left <= 0 || !ready}>
        <span className="grid size-8 place-items-center rounded-full bg-[#e8dcc0]">
          <StoreIcon kind={kind} />
        </span>
      </IconButton>
      <span className="g-num absolute -bottom-1 -right-1 rounded-full bg-[#1c120b] px-1.5 text-[10px] font-bold text-[#f8ecd2]">{left}</span>
      <KeyCap k={kind === "mine" ? "F" : "G"} className="-left-1 -top-1" />
    </div>
  );
}

/**
 * The speed boost: a round button with a gust of wind and speed lines; while it runs the ring glows
 * and counts the seconds down, then fills back up round the edge until the crew is ready again.
 */
function BoostButton({ active, ready, onUse }: { active: number; ready: number; onUse: () => void }) {
  const on = active > 0;
  const can = ready >= 1 && !on;
  const R = 26;
  const C = 2 * Math.PI * R;
  const frac = on ? active / BOOST.seconds : Math.min(1, Math.max(0, ready));
  const label = on ? `Full speed: ${Math.ceil(active)} s left` : can ? `Speed boost (H): ${BOOST.seconds} s at +${Math.round((BOOST.factor - 1) * 100)} %` : `Speed boost (H): ready in ${Math.ceil((1 - ready) * BOOST.cooldown)} s`;
  return (
    <div className="relative">
      <IconButton label={label} onClick={onUse} disabled={!can} active={on}>
        <span className={`grid size-8 place-items-center rounded-full ${on ? "bg-[#ffe7a0]" : "bg-[#e8dcc0]"}`}>
          <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
            {/* speed lines and a filled sail driving forward */}
            <path d="M2 8h5M1 12h6M2 16h5" stroke="#2f7fa8" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M10 4 Q19 8 18 18 L10 18 Z" fill="#f4ecd8" stroke="#5a3a20" strokeWidth="1.2" strokeLinejoin="round" />
            <path d="M10 3 V20" stroke="#5a3a20" strokeWidth="1.4" />
            <path d="M8 20 H21 L19 22 H9.5 Z" fill="#6b4426" />
          </svg>
        </span>
      </IconButton>
      {/* the ring: boost time left (gold) or the crew coming ready (blue) */}
      <svg viewBox="0 0 60 60" className="pointer-events-none absolute inset-0 size-full -rotate-90" aria-hidden>
        <circle cx="30" cy="30" r={R} fill="none" stroke={on ? "#ffd255" : "#5fb8e8"} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${C * frac} ${C}`} opacity={can ? 0 : 0.95} />
      </svg>
      {on ? <span className="g-num absolute -bottom-1 -right-1 rounded-full bg-[#7a4a10] px-1.5 text-[10px] font-bold text-[#fff1c2]">{Math.ceil(active)}s</span> : !can ? <span className="g-num absolute -bottom-1 -right-1 rounded-full bg-[#1c120b] px-1.5 text-[10px] font-bold text-[#bfe3f7]">{Math.ceil((1 - ready) * BOOST.cooldown)}s</span> : null}
      <KeyCap k="H" className="-left-1 -top-1" />
    </div>
  );
}

/** The keyboard key for a control, on its corner like a key cap (hidden where there is no keyboard: touch screens). */
function KeyCap({ k, className = "" }: { k: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute grid min-w-[1.15rem] place-items-center rounded-[4px] border border-[#5a3a20] border-b-[3px] bg-[#f6ecd2] px-1 font-mono text-[10px] font-bold leading-[1.05rem] text-[#2a1a10] shadow-[0_1px_2px_rgb(0_0_0/0.5)] [@media(pointer:coarse)]:hidden ${className}`}
    >
      {k}
    </span>
  );
}

/**
 * The guns: a big round button with a cannon, firing the side that bears (both broadsides if neither does), ringed by
 * each side's load — port on the left half, starboard on the right; tap a half's arrow to fire just that side (Q / E).
 */
function CannonButton({ load, bears, ammo, onFire, onSide }: { load: { [K in Side]: number }; bears: Side | null; ammo: Ammo; onFire: () => void; onSide: (s: Side) => void }) {
  const ready = (side: Side) => load[side] >= 1;
  return (
    <div className="relative flex items-center gap-1">
      <button type="button" aria-label="Fire the port broadside (Q)" onClick={() => onSide(-1)} disabled={!ready(-1)} className={`relative grid size-8 place-items-center rounded-full border border-[#8a6a2c] bg-[#111c20]/85 text-sm text-[#f8ecd2] disabled:opacity-40 ${bears === -1 && ready(-1) ? "ring-2 ring-[#f0c96b]" : ""}`}>
        ◀
        <KeyCap k="Q" className="-top-3 left-1/2 -translate-x-1/2" />
      </button>
      <button type="button" onClick={onFire} aria-label={`Fire (${SHORT[ammo]} shot): the side that bears, or both (Space)`} title="Fire (Space)" className="group relative flex flex-col items-center">
        <svg viewBox="0 0 96 64" className={`h-[3.75rem] w-[5.6rem] drop-shadow-[0_3px_4px_rgb(0_0_0/0.75)] transition-transform group-active:scale-95 sm:h-[4.5rem] sm:w-[6.75rem] ${ready(-1) || ready(1) ? "" : "opacity-70"}`}>
          <defs>
            <linearGradient id="gun-barrel" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#6d747b" />
              <stop offset="0.35" stopColor="#3a3f45" />
              <stop offset="1" stopColor="#121417" />
            </linearGradient>
            <linearGradient id="gun-wood" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#9a6a3c" />
              <stop offset="1" stopColor="#4e3018" />
            </linearGradient>
          </defs>
          {/* the carriage: a stepped wooden bed on two trucks */}
          <path d="M14 40 L60 40 L60 34 L48 34 L48 30 L30 30 L30 34 L14 34 Z" fill="url(#gun-wood)" stroke="#2a1a0c" strokeWidth="1.2" />
          <rect x="12" y="40" width="50" height="7" rx="1.5" fill="#6b4426" stroke="#2a1a0c" strokeWidth="1.2" />
          {[22, 52].map((x) => (
            <g key={x}>
              <circle cx={x} cy="51" r="8" fill="url(#gun-wood)" stroke="#2a1a0c" strokeWidth="1.4" />
              <circle cx={x} cy="51" r="2.4" fill="#2b2f33" stroke="#0c0d0e" />
              {[0, 60, 120].map((a) => (
                <line key={a} x1={x - 6 * Math.cos((a * Math.PI) / 180)} y1={51 - 6 * Math.sin((a * Math.PI) / 180)} x2={x + 6 * Math.cos((a * Math.PI) / 180)} y2={51 + 6 * Math.sin((a * Math.PI) / 180)} stroke="#3a2412" strokeWidth="1" />
              ))}
            </g>
          ))}
          {/* the barrel: breech, reinforcing rings, the swell of the muzzle, laid a touch up */}
          <g transform="rotate(-8 40 28)">
            <circle cx="18" cy="26" r="4" fill="#2b2f33" stroke="#0c0d0e" />
            <path d="M20 19 L74 21.5 L74 30.5 L20 33 Q16 26 20 19 Z" fill="url(#gun-barrel)" stroke="#0c0d0e" strokeWidth="1.2" />
            {[28, 44, 60].map((x) => (
              <rect key={x} x={x} y={19.6 + (x - 20) * 0.045} width="3" height={13.4 - (x - 20) * 0.09} fill="#4d545b" stroke="#0c0d0e" strokeWidth="0.6" />
            ))}
            <path d="M72 19.5 L82 19 L82 33 L72 32.5 Z" fill="url(#gun-barrel)" stroke="#0c0d0e" strokeWidth="1.2" />
            <ellipse cx="82" cy="26" rx="2" ry="7" fill="#0a0a0b" />
            <path d="M22 21.5 L72 23" stroke="#aab1b8" strokeWidth="1.2" opacity="0.5" />
          </g>
          {/* the trunnion cap */}
          <circle cx="40" cy="30" r="3" fill="#3b4045" stroke="#0c0d0e" />
        </svg>
        {/* each broadside's load: port on the left, starboard on the right */}
        <span className="mt-0.5 flex gap-1.5">
          {([-1, 1] as const).map((side) => (
            <span key={side} className="block h-1.5 w-9 overflow-hidden rounded-full bg-[#1c120b]/85 ring-1 ring-[#8a6a2c]/70">
              <span className="block h-full rounded-full transition-[width]" style={{ width: pct(load[side]), background: ready(side) ? (bears === side ? "#ffd255" : "#5fd35a") : "#c99a3c" }} />
            </span>
          ))}
        </span>
      </button>
      <button type="button" aria-label="Fire the starboard broadside (E)" onClick={() => onSide(1)} disabled={!ready(1)} className={`relative grid size-8 place-items-center rounded-full border border-[#8a6a2c] bg-[#111c20]/85 text-sm text-[#f8ecd2] disabled:opacity-40 ${bears === 1 && ready(1) ? "ring-2 ring-[#f0c96b]" : ""}`}>
        ▶
        <KeyCap k="E" className="-top-3 left-1/2 -translate-x-1/2" />
      </button>
    </div>
  );
}

/**
 * The ship's wheel (our own: oak spokes, brass hub), bottom right. Hold its left half to put the helm to port, the right
 * half to starboard, or drag it round; it turns with the rudder.
 */
function ShipWheel({ rudder, onWheel }: { rudder: number; onWheel: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const held = useRef<number | null>(null);
  const valueAt = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return 0;
    const t = (clientX - (r.left + r.width / 2)) / (r.width / 2);
    return Math.max(-1, Math.min(1, t * 1.6));
  };
  const spokes = Array.from({ length: 8 }, (_, i) => (i * 360) / 8);
  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Ship's wheel: hold left to steer to port, right to starboard (A / D)"
      aria-valuemin={-1}
      aria-valuemax={1}
      aria-valuenow={Math.round(rudder * 100) / 100}
      tabIndex={0}
      className="size-[7.5rem] touch-none select-none sm:size-36 [@media(max-height:520px)]:size-24"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = e.pointerId;
        onWheel(valueAt(e.clientX));
      }}
      onPointerMove={(e) => held.current === e.pointerId && onWheel(valueAt(e.clientX))}
      onPointerUp={() => {
        held.current = null;
        onWheel(0);
      }}
      onPointerCancel={() => {
        held.current = null;
        onWheel(0);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg viewBox="-60 -60 120 120" className="size-full drop-shadow-[0_3px_5px_rgb(0_0_0/0.6)]" style={{ transform: `rotate(${(rudder * 140).toFixed(1)}deg)`, transition: "transform 80ms linear" }}>
        {spokes.map((a) => (
          <g key={a} transform={`rotate(${a})`}>
            <rect x="-3" y="-58" width="6" height="22" rx="3" fill="#8a5a30" stroke="#3a2412" strokeWidth="1" />
            <circle cx="0" cy="-56" r="4" fill="#a8743e" stroke="#3a2412" strokeWidth="1" />
            <rect x="-2.2" y="-38" width="4.4" height="26" fill="#6b4426" stroke="#3a2412" strokeWidth="0.8" />
          </g>
        ))}
        <circle r="36" fill="none" stroke="#3a2412" strokeWidth="9" />
        <circle r="36" fill="none" stroke="#8a5a30" strokeWidth="6.5" />
        <circle r="36" fill="none" stroke="#a8743e" strokeWidth="1.2" strokeDasharray="3 5" />
        <circle r="14" fill="#c99a3c" stroke="#5a3a12" strokeWidth="2" />
        <circle r="7" fill="#e8c25a" stroke="#5a3a12" strokeWidth="1.2" />
        {/* the king spoke, marked, so the helm's position shows */}
        <circle cx="0" cy="-56" r="4.6" fill="#e8c25a" stroke="#5a3a12" strokeWidth="1" />
      </svg>
    </div>
  );
}

/** A speaker, with sound waves or struck through. */
function SoundIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
      <path d="M4 9.5 H8 L13 5 V19 L8 14.5 H4 Z" fill="#e8dcc0" stroke="#5a3a20" strokeWidth="0.8" strokeLinejoin="round" />
      {muted ? (
        <path d="M16 9 L21 15 M21 9 L16 15" stroke="#e8513a" strokeWidth="2.2" strokeLinecap="round" />
      ) : (
        <g fill="none" stroke="#e8dcc0" strokeWidth="1.8" strokeLinecap="round">
          <path d="M16 9.2 Q18 12 16 14.8" />
          <path d="M18.6 7 Q22 12 18.6 17" />
        </g>
      )}
    </svg>
  );
}

/** The sea's look: rolling deep-blue swells (realistic) or bright turquoise waves (classic), named under them. */
function SeaIcon({ sea }: { sea: "classic" | "ocean" }) {
  const deep = sea === "ocean";
  return (
    <svg viewBox="0 0 64 52" className="size-full" aria-hidden>
      <rect x="6" y="6" width="52" height="34" rx="8" fill={deep ? "#0f3d6c" : "#2fb6c9"} stroke="#6b4a2a" strokeWidth="2" />
      {[16, 25, 34].map((y, i) => (
        <path key={y} d={`M8 ${y} q6 -5 12 0 t12 0 t12 0 t12 0`} fill="none" stroke={deep ? "#5f8fb8" : "#e9fbff"} strokeWidth={deep ? 2 : 2.4} opacity={1 - i * 0.2} strokeLinecap="round" />
      ))}
      {deep ? <circle cx="47" cy="13" r="3" fill="#fff6d6" /> : null}
      <rect x="10" y="41" width="44" height="10" rx="3" fill="#1c120b" opacity="0.85" />
      <text x="32" y="49" textAnchor="middle" fontSize="8" fontWeight="700" fill="#f8ecd2" fontFamily="sans-serif">
        {deep ? "REALISTIC" : "CLASSIC"}
      </text>
    </svg>
  );
}

/** Home to Port Haven: the island itself — sand and green hills, palms, a red-roofed house and a jetty with a little ship. */
function PortIcon() {
  return (
    <svg viewBox="0 0 64 52" className="size-full" aria-hidden>
      {/* the sea round it */}
      <ellipse cx="32" cy="40" rx="30" ry="9" fill="#2f7fa8" />
      <path d="M6 40 q6 -2 12 0 t12 0 t12 0 t12 0" fill="none" stroke="#bfe9ff" strokeWidth="1.3" opacity="0.8" />
      {/* the beach and the hills */}
      <path d="M8 38 Q12 28 24 27 Q30 18 40 21 Q50 22 56 34 Q57 39 50 40 Q32 43 14 41 Q8 40 8 38 Z" fill="#e9d9a6" stroke="#8a7346" strokeWidth="1" />
      <path d="M13 36 Q17 29 26 29 Q31 21 39 23.5 Q47 25 51 33 Q38 37 13 36 Z" fill="#5f9a3c" />
      <path d="M26 29 Q31 21 39 23.5 Q35 26 32 30 Z" fill="#4a7f2e" />
      {/* a palm */}
      <path d="M17 34 Q16 26 19 21" fill="none" stroke="#7a5a3a" strokeWidth="1.8" strokeLinecap="round" />
      <g fill="#3f8a35">
        <path d="M19 21 Q13 19 10 22 Q14 21 19 22 Z" />
        <path d="M19 21 Q22 15 27 16 Q22 18 19.5 22 Z" />
        <path d="M19 21 Q15 15 11 16 Q15 18 18.5 22 Z" />
        <path d="M19 21 Q25 20 28 23 Q24 22 19 22 Z" />
      </g>
      {/* the house */}
      <rect x="35" y="27" width="9" height="7" fill="#f2e6cc" stroke="#5a3a20" strokeWidth="0.8" />
      <path d="M33.5 27.5 L39.5 22.5 L45.5 27.5 Z" fill="#c8322b" stroke="#5a3a20" strokeWidth="0.8" />
      <rect x="38.6" y="30" width="2.2" height="4" fill="#6b4426" />
      {/* the jetty and a little ship */}
      <path d="M47 37 L58 40" stroke="#6b4426" strokeWidth="2" strokeLinecap="round" />
      <path d="M52 44 L60 44 L58.5 47 L53.5 47 Z" fill="#3a2414" />
      <path d="M56 44 V36" stroke="#3a2414" strokeWidth="1" />
      <path d="M56 36.5 L60.5 41.5 L56 42 Z" fill="#c8322b" />
    </svg>
  );
}
