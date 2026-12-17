"use client";

import { DiamondIcon } from "@/components/game/diamond-art";
import { seasonWeek, timeLeft } from "@/game/season";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SHIP_CLASS_IDS, type BuildingId, type ShipClassId } from "@/game/config/types";
import { IslandCanvas } from "@/components/game/island-canvas";
import { Island3DCanvas } from "@/components/game/island3d-canvas";
import type { IslandView, ShipArt, TimeOfDay } from "@/components/game/island-scene";
import { SHIP_ART } from "@/game/island-view";
import { loadManifest, type GameManifest } from "@/components/game/manifest";
import { DecorPanel, FisheryPanel, FleetPanel, HarborPanel, HousePanel, INFO, InfoPanel, LumberPanel, MarketPanel, PlaceContext, PlotPanel, RestoreHarbor, shipArtFrame, ShipyardPanel, TavernPanel, TrainingPanel, VaultPanel, VoyagesPanel, type PanelId, type PlaceRequest } from "@/components/game/panels";
import { casualtyText, CFG, firstShipPrice, foodCap, goldCap, kindName, level, matCap, placementOf, readySoldiers, shipTier, soldiersMax, spotProblem, weekDiamondsOf, type ChestReveal, type GameState } from "@/components/game/game-state";
import { centredOn, centreOf, cellAt, FOOTPRINTS, seawardRot, suggestSpot, type PlaceKind, type Placement, type Rot } from "@/game/placement";
import { CLASSIC, islandMap } from "@/components/game3d/island-map";
import { useIslandGame, type IslandGame } from "@/components/game/use-island-game";
import { VaultGold } from "@/components/game/vault-gold";
import { BuildButton, BuildShop } from "@/components/game/build-shop";
import { HarbourAlert, SeaBattleButton } from "@/components/game/sea-battle-button";
import { DockArt, ZoomArt } from "@/components/game/dock-art";
import { ClansPanel } from "@/components/game/clans-panel";
import { currentGuideStep, guideIntroDue } from "@/components/game/guide";
import { GuideCard, GuideIntro } from "@/components/game/guide-card";
import { useCaptain, type CaptainInfo } from "@/components/game/use-captain";
import { fmt, Icon, ManifestContext, MiscImage, RESOURCE_LABEL, ResourceIcon, ShipImage } from "@/components/game/ui";

const ROUTE_PANEL: Record<string, PanelId> = { "/fleet": "fleet", "/expeditions": "voyages", "/shipyard": "shipyard", "/vault": "vault", "/harbors": "harbor" };
const PANEL_ROUTE: Partial<Record<PanelId, string>> = { fleet: "/fleet", voyages: "/expeditions", shipyard: "/shipyard", vault: "/vault", harbor: "/harbors" };
const PANEL_TITLE: Record<string, string> = {
  house: "Captain's House",
  harbor: "Harbor",
  shipyard: "Shipyard",
  vault: "Treasure Vault",
  fleet: "My Fleet",
  voyages: "Voyages",
  fishery: "Fishery",
  lumber_camp: "Lumber Camp",
  training_grounds: "Training Grounds",
  market: "Marketplace",
  tavern: "Tavern · Clans & leaderboard",
  clans: "Clans & leaderboard",
};
/** The building ringed on the island while its panel is open. */
const PANEL_SELECTS: Partial<Record<string, string>> = { harbor: "b:harbor", shipyard: "b:shipyard", vault: "b:vault", house: "b:captains_house", fishery: "b:fishery", lumber_camp: "b:lumber_camp", training_grounds: "b:training_grounds", market: "m:marketplace", tavern: "b:tavern" };

/** Placement mode: what is being placed or moved, and where it would go now. */
/** `pinned`: the captain clicked a spot — the pointer no longer drags it along (so it stays put on the way to the button). */
type Placing = { req: PlaceRequest; kind: PlaceKind; id: string; c: number; r: number; rot: Rot; pinned: boolean };

/** Where a new building is first suggested: near its spot in the classic layout (homes near the Captain's House). */
function suggestNear(kind: PlaceKind, layout: readonly Placement[], portNo: number) {
  if (kind === "port") return CLASSIC.ports[Math.min(1, Math.max(0, portNo - 2))]!;
  if (kind === "house") {
    const house = layout.find((p) => p.kind === "captains_house");
    return house ? centreOf(house) : CLASSIC.houses[0]!;
  }
  return CLASSIC[kind];
}
const ART: Record<string, ShipArt> = SHIP_ART;

const motionQuery = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(motionQuery);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(motionQuery).matches,
    () => false,
  );
}

export function GameShell() {
  const [manifest, setManifest] = useState<GameManifest | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    loadManifest(ac.signal).then(setManifest, (e) => {
      if (!ac.signal.aborted) {
        console.error("[game] manifest", e);
        setError(true);
      }
    });
    return () => ac.abort();
  }, []);
  if (error) return <Loading text="The island charts couldn't be loaded. Check your connection and reload." />;
  if (!manifest) return <Loading text="Raising the sails…" />;
  return (
    <ManifestContext.Provider value={manifest}>
      <Game manifest={manifest} />
    </ManifestContext.Provider>
  );
}

function Loading({ text }: { text: string }) {
  return (
    <div className="g-root grid place-items-center">
      <div className="g-wood px-8 py-6 text-center">
        <p className="g-pixel text-2xl font-bold text-[#f0c96b]">WAR OF CAPTAINS</p>
        <p className="mt-2 text-sm">{text}</p>
      </div>
    </div>
  );
}

function Game({ manifest }: { manifest: GameManifest }) {
  const game = useIslandGame();
  const captain = useCaptain();
  const pathname = usePathname();
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [focusShip, setFocusShip] = useState<string | null>(null);
  const [tod, setTod] = useState<TimeOfDay>("day");
  const [ready, setReady] = useState(false);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [shop, setShop] = useState(false);
  // the guide's list of steps (the Guide button); the next step shows on its own while the guide is on
  const [guideList, setGuideList] = useState(false);
  // 3D island by default; the 2D pixel island when WebGL2 is unavailable (or with ?renderer=2d)
  const [use3d, setUse3d] = useState(() => new URLSearchParams(window.location.search).get("renderer") !== "2d");
  const zoomRef = useRef<((d: 1 | -1) => void) | null>(null);

  // the URL decides the panel for the dedicated routes (/fleet, /vault …)
  const routePanel = ROUTE_PANEL[pathname] ?? null;
  const activePanel = routePanel ?? panel;

  const open = useCallback(
    (p: PanelId | null) => {
      const route = p ? PANEL_ROUTE[p] : undefined;
      setPanel(route ? null : p);
      if (route) router.push(route, { scroll: false });
      else if (pathname !== "/play") router.push("/play", { scroll: false });
    },
    [pathname, router],
  );

  const onSelect = useCallback(
    (t: string | null) => {
      setSelected(t);
      if (!t) return;
      const [kind, id] = t.split(":") as [string, string];
      if (kind === "s") {
        setFocusShip(id);
        open("fleet");
      } else if (kind === "p") open(`plot:${id as BuildingId}`);
      else if (kind === "b") open(id === "captains_house" ? "house" : (id as PanelId));
      else if (kind === "i") open(`info:${id}`);
      else if (kind === "m") open("market");
      else if (kind === "d") open(`decor:${id}`);
    },
    [open],
  );

  // ---- placement mode: a suggested spot first; the pointer (or a tap) moves it, the bar turns, cancels or confirms
  const startPlacing = useCallback(
    (req: PlaceRequest) => {
      const s = game.state;
      let kind: PlaceKind;
      let id: string;
      if (req.mode === "move") {
        const p = placementOf(s, req.id);
        if (!p) return;
        setPlacing({ req, kind: p.kind, id: p.id, c: p.c, r: p.r, rot: p.rot, pinned: false });
        setSelected(null);
        open(null);
        return;
      }
      if (req.mode === "build") [kind, id] = [req.kind, req.kind];
      else if (req.mode === "port") [kind, id] = ["port", `port${s.buildings.harbor + 1}`];
      else [kind, id] = [req.kind, "new"];
      const spot = suggestSpot(islandMap(), s.layout, kind, suggestNear(kind, s.layout, s.buildings.harbor + 1), 0, id);
      if (!spot) {
        game.toast("There's no room left on the island for that.", "warn");
        return;
      }
      setPlacing({ req, kind, id, c: spot.c, r: spot.r, rot: spot.rot, pinned: false });
      setSelected(null);
      open(null);
    },
    [game, open],
  );
  // pointing shows a spot until the captain clicks one; a click sets (pins) it, another click moves it. A coastal
  // building turns to face the sea on its own; the Turn button still turns it.
  const layoutRef = useRef(game.state.layout);
  useEffect(() => {
    layoutRef.current = game.state.layout;
  }, [game.state.layout]);
  const onCell = useCallback((c: number, r: number, tap: boolean) => {
    setPlacing((pl) => {
      if (!pl || (pl.pinned && !tap)) return pl;
      const rot = seawardRot(islandMap(), layoutRef.current, pl.kind, c, r, pl.rot, pl.id);
      return { ...pl, rot, ...centredOn(pl.kind, rot, c, r), pinned: pl.pinned || tap };
    });
  }, []);
  const candidate: Placement | null = placing ? { id: placing.id, kind: placing.kind, c: placing.c, r: placing.r, rot: placing.rot } : null;
  const problem = candidate ? spotProblem(game.state, candidate, placing!.req.mode === "move" ? placing!.id : undefined) : null;
  const turn = () =>
    setPlacing((pl) => {
      if (!pl) return pl;
      const ctr = centreOf(pl);
      const rot = ((pl.rot + 1) % 4) as Rot;
      const cell = cellAt(ctr.x, ctr.z);
      return { ...pl, rot, ...centredOn(pl.kind, rot, cell.c, cell.r) };
    });
  const confirm = () => {
    if (!placing || problem) return;
    const spot = { c: placing.c, r: placing.r, rot: placing.rot };
    const req = placing.req;
    const r =
      req.mode === "build" ? game.place(req.kind, spot) : req.mode === "port" ? game.placePort(spot) : req.mode === "decor" ? game.placeDecor(req.kind, spot) : game.move(req.id, spot);
    if (r.ok) setPlacing(null);
  };
  // keyboard: R turns, Enter builds, Esc cancels
  const keys = useRef({ turn, confirm });
  useEffect(() => {
    keys.current = { turn, confirm };
  });
  const placingNow = !!placing;
  useEffect(() => {
    if (!placingNow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "r" || e.key === "R") keys.current.turn();
      else if (e.key === "Enter") keys.current.confirm();
      else if (e.key === "Escape") setPlacing(null);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [placingNow]);

  const close = () => {
    setSelected(null);
    open(null);
  };

  const view: IslandView = useMemo(
    () => ({
      now: game.now,
      buildings: game.state.buildings,
      construction: game.state.construction,
      shipBuild: !!game.state.shipBuild,
      ships: game.state.ships.map((s) => ({ id: s.id, art: ART[s.cls]!, tier: shipTier(s), berth: s.berth, voyage: s.voyage ? { startedAt: s.voyage.startedAt, endsAt: s.voyage.endsAt } : null })),
      selected: placing ? null : (selected ?? (activePanel ? (PANEL_SELECTS[activePanel] ?? null) : null)),
      timeOfDay: tod,
      layout: game.state.layout,
      placing: candidate ? { placement: candidate, ok: !problem } : null,
    }),
    // `now` only matters for constructions; ships animate from their own timestamps inside the scene
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game.state, selected, activePanel, tod, placing, problem],
  );

  const loot = game.state.ships.filter((s) => s.voyage && game.now >= s.voyage.endsAt).length;
  // the first-time guide: the welcome, then a golden ring round what to tap next
  const intro = guideIntroDue(game.state);
  const guideStep = currentGuideStep(game.state);
  const hint = guideStep?.target ?? null;
  const seen = game.state.guide?.seen ?? [];
  const guideShown = ready && !shop && !placing && !game.chest && (guideList || !!guideStep);
  const sendFrom = (id: string) => {
    setFocusShip(id);
    open("voyages");
  };

  return (
    <PlaceContext.Provider value={startPlacing}>
    <div className="g-root">
      {use3d ? (
        <Island3DCanvas view={view} reducedMotion={reducedMotion} onSelect={onSelect} onCell={onCell} onReady={() => setReady(true)} onFallback={() => setUse3d(false)} zoomRef={zoomRef} />
      ) : (
        <IslandCanvas manifest={manifest} view={view} reducedMotion={reducedMotion} onSelect={onSelect} onReady={() => setReady(true)} zoomRef={zoomRef} />
      )}
      {!ready ? <div className="pointer-events-none absolute inset-0"><Loading text="Raising the sails…" /></div> : null}

      <TopBar game={game} tod={tod} setTod={setTod} onGuide={() => setGuideList((v) => !v)} onGold={() => open("vault")} />
      {game.mode === "local" ? <LocalBanner onReset={game.reset} panelOpen={!!activePanel} /> : null}

      {/* drawn pictures with their names, like Build and Battle */}
      <nav aria-label="Island" className="absolute inset-x-2 bottom-2 z-20 flex justify-center gap-0.5 md:inset-x-auto md:bottom-auto md:left-2 md:top-[5.3rem] md:flex-col md:gap-1.5">
        {(
          [
            ["fleet", "ship", "Fleet"],
            ["voyages", "compass", "Voyages"],
            ["shipyard", "hammer", "Shipyard"],
            ["vault", "chest", "Vault"],
            ["harbor", "anchor", "Harbor"],
            // captains and clans are both ranked there
            ["clans", "trophy", "Leaderboard"],
          ] as const
        ).map(([id, icon, label]) => {
          // the clans meet at the Tavern once it stands
          const target: PanelId = id === "clans" && game.state.buildings.tavern >= 1 ? "tavern" : id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={activePanel === target}
              data-icon={icon}
              className={`relative flex w-[58px] flex-col items-center rounded-xl transition-transform hover:-translate-y-0.5 hover:scale-105 active:translate-y-0 md:w-[88px] ${activePanel === target ? "scale-105 drop-shadow-[0_0_8px_rgb(240_201_107/0.9)]" : ""}`}
              onClick={() => (activePanel === target ? close() : open(target))}
            >
              <DockArt id={id} className="w-11 md:w-[60px]" />
              <span className="g-pixel mt-0.5 whitespace-nowrap text-[11px] leading-none text-[#f8ecd2] drop-shadow-[0_2px_2px_rgb(0_0_0/0.9)] md:text-sm">{label}</span>
              {hint && "dock" in hint && hint.dock === id ? <span className="g-guide-ring rounded-[inherit]" aria-hidden /> : null}
              {id === "fleet" && loot ?<span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-[#c23b30] text-[11px] font-bold text-white">{loot}</span> : null}
            </button>
          );
        })}
      </nav>

      <div className="absolute bottom-[5.75rem] right-2 z-20 flex flex-col gap-1 md:bottom-3 md:right-3">
        {/* drawn like the dock and Build: a magnifying glass each */}
        <button type="button" className="grid size-12 place-items-center rounded-full transition-transform hover:scale-110 active:scale-95 md:size-14" aria-label="Zoom in" title="Zoom in" onClick={() => zoomRef.current?.(1)}>
          <ZoomArt className="size-full" />
        </button>
        <button type="button" className="grid size-12 place-items-center rounded-full transition-transform hover:scale-110 active:scale-95 md:size-14" aria-label="Zoom out" title="Zoom out" onClick={() => zoomRef.current?.(-1)}>
          <ZoomArt out className="size-full" />
        </button>
      </div>

      {activePanel ? (
        <aside aria-label={panelTitle(activePanel)} className="g-sheet-enter absolute inset-x-1 bottom-1 z-30 max-h-[72dvh] md:inset-x-auto md:bottom-3 md:right-3 md:top-[5.5rem] md:max-h-none md:w-[420px]">
          <div className="g-parchment flex h-full max-h-[inherit] flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-[#b89a5c] pb-2">
              <h2 className="g-pixel text-xl font-bold">{panelTitle(activePanel)}</h2>
              <button type="button" className="grid size-10 place-items-center rounded hover:bg-[#d9bf84]" aria-label="Close panel" onClick={close}>
                <span className="text-xl font-bold leading-none text-[#4a2d17]" aria-hidden>×</span>
              </button>
            </div>
            <div className="-mr-2 mt-3 flex-1 overflow-y-auto pr-2" style={{ touchAction: "pan-y" }}>
              <PanelBody game={game} captain={captain.info} onCaptainChanged={captain.refresh} panel={activePanel} focusShip={focusShip} onOpen={open} onFleet={(id) => { setFocusShip(id); open("fleet"); }} onVoyage={sendFrom} />
            </div>
          </div>
        </aside>
      ) : null}

      {ready ? <HarbourAlert /> : null}
      {game.chest ? <ChestModal chest={game.chest} onClose={game.closeChest} reducedMotion={reducedMotion} /> : null}
      {ready && intro ? <GuideIntro onStart={() => game.setGuide({ seen: [...seen, "intro"], off: false })} onSkip={() => game.setGuide({ seen: [...seen, "intro"], off: true })} /> : null}
      {ready && !intro && game.state.buildings.harbor < 1 ? <RestoreHarborModal game={game} /> : null}
      {ready && game.state.buildings.harbor >= 1 && !game.state.ships.length ? <FirstShipModal game={game} onChoose={game.chooseFirstShip} /> : null}
      {ready && game.state.ships.length && !activePanel && !placing ? (
        <div className="absolute bottom-[5.6rem] left-2 z-20 flex items-end gap-3 md:bottom-3 md:left-3">
          <BuildButton
            game={game}
            hint={!!hint && "build" in hint}
            onOpen={() => {
              setSelected(null);
              setShop(true);
            }}
          />
          {/* the Sea Battle, as a round sea chart beside Build and the same size */}
          <SeaBattleButton hint={!!hint && "battle" in hint} />
        </div>
      ) : null}
      {shop ? (
        <BuildShop
          game={game}
          hint={hint && "build" in hint ? hint.build : null}
          onPlace={(req) => {
            setShop(false);
            startPlacing(req);
          }}
          onClose={() => setShop(false)}
        />
      ) : null}
      {placing ? <PlacementBar placing={placing} moveGold={CFG.moveCost.gold ?? 0} problem={problem} use3d={use3d} onTurn={turn} onCancel={() => setPlacing(null)} onConfirm={confirm} /> : null}
      {guideShown ? <GuideCard game={game} list={guideList} onList={setGuideList} /> : null}

      {/* (on phones the guide's card sits under the top bar: messages show below it) */}
      <div aria-live="polite" className={`pointer-events-none absolute inset-x-0 z-40 flex flex-col items-center gap-1 px-3 md:top-[5.2rem] ${guideShown ? "top-[17rem]" : "top-[5.2rem]"}`}>
        {game.toasts.map((t) => (
          <p key={t.id} className={`g-pixel rounded px-3 py-1.5 text-sm shadow-lg ${t.tone === "warn" ? "bg-[#5c1612]/95 text-[#f8ecd2]" : "bg-[#071c24]/95 text-[#f0c96b]"}`}>
            {t.text}
          </p>
        ))}
      </div>
    </div>
    </PlaceContext.Provider>
  );
}

/** The bar under the island in placement mode: what goes where, whether it fits, turn / cancel / confirm. */
function PlacementBar({ placing, moveGold, problem, use3d, onTurn, onCancel, onConfirm }: { placing: Placing; moveGold: number; problem: string | null; use3d: boolean; onTurn: () => void; onCancel: () => void; onConfirm: () => void }) {
  const req = placing.req;
  const name = placing.kind === "port" ? `port ${placing.id.slice(4)}` : req.mode === "decor" ? `a ${kindName(placing.kind).toLowerCase()}` : `the ${kindName(placing.kind)}`;
  const coastal = !!FOOTPRINTS[placing.kind].coast;
  const cost = moveGold;
  const title = req.mode === "move" ? `Move ${name}${FOOTPRINTS[placing.kind].decor || !cost ? "" : ` — ${fmt(cost)} Gold`}` : `Place ${name}`;
  return (
    <div role="region" aria-label="Placement" className="g-wood absolute inset-x-2 bottom-[5.6rem] z-40 mx-auto max-w-xl px-3 py-2 md:bottom-14">
      <p className="g-pixel font-semibold text-[#f0c96b]">{title}</p>
      <p className={`mt-0.5 text-xs ${problem ? "text-[#ff9b8a]" : "text-[#bfe9c5]"}`}>{problem ?? (coastal ? "It fits — its front faces the sea." : "It fits here.")}</p>
      <p className="mt-0.5 text-[11px] opacity-75">
        {use3d ? (placing.pinned ? "Spot set — click elsewhere on the island to change it" : "Click or tap the island to set the spot") : "The 3D island is needed to move it — turn it, or build it at the suggested spot"}
        {coastal ? " · coastal: needs open water in front" : ""}
        <span className="hidden md:inline"> · R turns · Enter builds · Esc cancels</span>
      </p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <button type="button" className="g-btn px-2 text-sm" onClick={onTurn}>
          Turn
        </button>
        <button type="button" className="g-btn px-2 text-sm" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="g-btn px-2 text-sm" disabled={!!problem} onClick={onConfirm}>
          {req.mode === "move" ? "Move here" : req.mode === "decor" ? "Place here" : "Build here"}
        </button>
      </div>
    </div>
  );
}

function panelTitle(p: PanelId) {
  if (p.startsWith("plot:")) return CFG.buildings[p.slice(5) as BuildingId].name;
  if (p.startsWith("info:")) return INFO[p.slice(5)]?.title ?? "Island";
  if (p.startsWith("decor:")) return "Decoration";
  return PANEL_TITLE[p]!;
}

function PanelBody({ game, captain, onCaptainChanged, panel, focusShip, onOpen, onFleet, onVoyage }: { game: IslandGame; captain: CaptainInfo | null; onCaptainChanged: () => void; panel: PanelId; focusShip: string | null; onOpen: (p: PanelId | null) => void; onFleet: (id: string) => void; onVoyage: (id: string) => void }) {
  if (panel.startsWith("plot:")) return <PlotPanel building={panel.slice(5) as BuildingId} />;
  if (panel.startsWith("info:")) return <InfoPanel id={panel.slice(5)} />;
  if (panel.startsWith("decor:")) return <DecorPanel game={game} id={panel.slice(6)} onDone={() => onOpen(null)} />;
  switch (panel) {
    case "house":
      return <HousePanel game={game} onOpen={onOpen} />;
    case "harbor":
      return <HarborPanel game={game} onShipyard={() => onOpen("shipyard")} onFleet={onFleet} />;
    case "shipyard":
      return <ShipyardPanel game={game} />;
    case "vault":
      return <VaultPanel game={game} />;
    case "fleet":
      return <FleetPanel game={game} focus={focusShip} onVoyage={onVoyage} />;
    case "voyages":
      return <VoyagesPanel key={focusShip ?? "none"} game={game} ship={focusShip} />;
    case "fishery":
      return <FisheryPanel game={game} />;
    case "lumber_camp":
      return <LumberPanel game={game} />;
    case "training_grounds":
      return <TrainingPanel game={game} />;
    case "market":
      return <MarketPanel game={game} />;
    case "tavern":
      return (
        <TavernPanel game={game}>
          <ClansPanel captain={captain} onChanged={onCaptainChanged} toast={game.toast} />
        </TavernPanel>
      );
    case "clans":
      return <ClansPanel captain={captain} onChanged={onCaptainChanged} toast={game.toast} />;
    default:
      return null;
  }
}

const TODS = [
  ["day", "sun", "Day"],
  ["sunset", "sunset", "Sunset"],
  ["night", "moon", "Night"],
] as const;

/** This week's Diamonds in the top bar, with the week and the time left in it. */
function DiamondChip({ s, now }: { s: GameState; now: number }) {
  const w = seasonWeek(CFG, now);
  const n = weekDiamondsOf(s, now);
  const when = w.phase === "before" ? `Season 0 starts in ${timeLeft(w.endsAt - now)} — Diamonds earned before then are practice` : w.phase === "over" ? "Season 0 is over" : `Week ${w.week} of ${CFG.season.weeks} · ends in ${timeLeft(w.endsAt - now)}`;
  return (
    <span className="g-chip" title={`Diamonds this week: ${fmt(n)} — from voyages and Sea Battle chests. ${when}.`}>
      <DiamondIcon className="size-4" />
      <span className="g-num text-sm">{fmt(n)}</span>
    </span>
  );
}

function TopBar({ game, tod, setTod, onGuide, onGold }: { game: IslandGame; tod: TimeOfDay; setTod: (t: TimeOfDay) => void; onGuide: () => void; onGold: () => void }) {
  const s = game.state;
  const at = Math.max(0, TODS.findIndex(([id]) => id === tod));
  const current = TODS[at]!;
  const next = TODS[(at + 1) % TODS.length]!;
  return (
    <header className="g-wood absolute inset-x-1 top-1 z-20 flex items-center gap-2 px-1 py-0 md:inset-x-3 md:top-3 md:gap-4">
      <Link href="/" className="g-pixel hidden shrink-0 font-bold text-[#f0c96b] hover:text-[#f3d47a] lg:block">
        WAR OF CAPTAINS
      </Link>
      {/* not signed in: sign in with a Stellar account, then back here */}
      {game.mode === "local" ? (
        <a href={SIGN_IN} className="g-pixel inline-flex h-8 shrink-0 items-center rounded bg-[#f0c96b] px-2 text-sm font-bold text-[#2a1606] hover:bg-[#f3d47a]">
          <span className="md:hidden">Sign in</span>
          <span className="hidden md:inline">Sign in to play</span>
        </a>
      ) : null}
      <span className="g-pixel inline-flex shrink-0 items-center gap-1 text-sm" title="Island level = Captain's House level">
        <Icon name="star" scale={1} />
        <span className="hidden sm:inline">Island</span> Lv {level(s)}
      </span>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto md:gap-2" aria-label="Resources">
        {/* the Gold figure opens the Treasure Vault: bring Gold in, take it out */}
        <button
          type="button"
          className="g-chip shrink-0 cursor-pointer hover:bg-[#f0c96b]/15"
          title={`Gold — vault holds ${fmt(goldCap(s))}. Tap to bring Gold in or withdraw it.`}
          aria-label={`Gold: ${fmt(s.wallet.gold)} of ${fmt(goldCap(s))}. Open the Treasure Vault to deposit or withdraw`}
          onClick={onGold}
        >
          <ResourceIcon id="gold" scale={1} />
          <span className="g-num text-sm">{fmt(s.wallet.gold)}</span>
          <span className="hidden text-[11px] opacity-60 md:inline">/ {fmt(goldCap(s))}</span>
        </button>
        <DiamondChip s={s} now={game.now} />
        {(
          [
            ["wood", matCap(s)],
            ["food", foodCap(s)],
          ] as const
        ).map(([k, cap]) => (
          <span key={k} className="g-chip" title={`${RESOURCE_LABEL[k]} — storage ${fmt(cap)}`}>
            <ResourceIcon id={k} scale={1} />
            <span className="g-num text-sm">{fmt(s.wallet[k])}</span>
            <span className="hidden text-[11px] opacity-60 md:inline">/ {fmt(cap)}</span>
          </span>
        ))}
        {s.soldiers > 0 ? (
          <span className="g-chip hidden sm:inline-flex" title={`Pirates: ${fmt(s.soldiers)} (${fmt(readySoldiers(s))} ready to sail) · room for ${fmt(soldiersMax(s))} — ${CFG.soldiers.perHome} per home`}>
            <Icon name="swords" scale={1} />
            <span className="g-num text-sm">{fmt(s.soldiers)}</span>
            <span className="hidden text-[11px] opacity-60 md:inline">/ {fmt(soldiersMax(s))}</span>
          </span>
        ) : null}
      </div>
      <button type="button" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded bg-white/5 px-2 text-sm hover:bg-white/10" aria-label="Guide" title="Guide: your island, step by step" onClick={onGuide}>
        <Icon name="scroll" scale={1} />
        <span className="g-pixel hidden md:inline">Guide</span>
      </button>
      <div className="hidden shrink-0 gap-0.5 md:flex" role="radiogroup" aria-label="Time of day">
        {TODS.map(([id, icon, label]) => (
          <button key={id} type="button" role="radio" aria-checked={tod === id} aria-label={label} className={`grid size-9 place-items-center rounded ${tod === id ? "bg-[#f0c96b]/25 ring-1 ring-[#f0c96b]" : "hover:bg-white/10"}`} onClick={() => setTod(id)}>
            <Icon name={icon} scale={1} />
          </button>
        ))}
      </div>
      {/* phones: one button cycles day → sunset → night */}
      <button type="button" className="grid size-9 shrink-0 place-items-center rounded bg-white/5 md:hidden" aria-label={`Time of day: ${current[2]} (tap to change)`} onClick={() => setTod(next[0])}>
        <Icon name={current[1]} scale={1} />
      </button>
    </header>
  );
}

/** Signing in: a wallet alone, on /connect, which sends the captain back here. */
const SIGN_IN = "/connect";

function LocalBanner({ onReset, panelOpen }: { onReset: () => void; panelOpen: boolean }) {
  const [confirm, setConfirm] = useState(false);
  // with a side panel open (432 px on the right) the banner centres in the space that is left
  return (
    <div className={`absolute bottom-3 z-10 hidden -translate-x-1/2 items-center gap-2 rounded bg-[#071c24]/85 px-3 py-1 text-xs md:flex ${panelOpen ? "left-[calc((100%-432px)/2)] max-w-[calc(100%-460px)]" : "left-1/2"}`}>
      <span className="g-pixel font-semibold text-[#f0c96b]">NOT SIGNED IN</span>
      <span>This island is kept only in this browser ·</span>
      <a href={SIGN_IN} className="font-semibold text-[#f0c96b] underline">
        sign in to keep it on your account
      </a>
      <span>·</span>
      {confirm ? (
        <>
          <button type="button" className="rounded bg-[#c23b30] px-2 py-0.5 font-semibold text-white" onClick={() => { onReset(); setConfirm(false); }}>
            Reset island
          </button>
          <button type="button" className="underline" onClick={() => setConfirm(false)}>
            Keep
          </button>
        </>
      ) : (
        <button type="button" className="underline" onClick={() => setConfirm(true)}>
          Start over
        </button>
      )}
    </div>
  );
}

/**
 * First visit: a new island has only a ruined harbour. The captain restores it before anything
 * else; the island stays in view so the builders can be watched at work.
 */
function RestoreHarborModal({ game }: { game: IslandGame }) {
  return (
    <div className="absolute inset-0 z-50 flex items-start justify-center bg-[#020f1e]/20 p-3 pt-[4.6rem] md:pt-[5.5rem]" role="dialog" aria-modal="true" aria-label="Restore the old harbour">
      <div className="g-parchment w-full max-w-md text-center">
        <p className="g-pixel text-xl font-bold">Welcome to your island, Captain</p>
        <p className="mt-1 text-sm">The island is yours — but the old harbour lies in ruins and no ship can moor. Restore it first, then choose your ship and build your town.</p>
        <div className="mt-3 text-left">
          <RestoreHarbor game={game} compact />
        </div>
        <p className="mt-2 text-xs opacity-80">Every building&apos;s first level costs no Gold and takes {CFG.buildings.captains_house.levels[0]!.buildSeconds} seconds.</p>
      </div>
    </div>
  );
}

/** First visit: no free ship — the captain buys any of the twelve with Gold. */
function FirstShipModal({ game, onChoose }: { game: IslandGame; onChoose: (cls: ShipClassId) => void }) {
  const gold = game.state.wallet.gold;
  return (
    <div className="absolute inset-0 z-50 grid place-items-center overflow-y-auto bg-[#020f1e]/70 p-3" role="dialog" aria-modal="true" aria-label="Choose your first ship">
      <div className="g-parchment w-full max-w-3xl">
        <p className="g-pixel text-center text-xl font-bold">Choose your first ship</p>
        <p className="mt-1 text-center text-sm">A ship at sea brings home Diamonds for the weekly race — a bigger ship, more Diamonds. Every Gold spent on a ship buys the same power, plus a bonus of up to 7 % that grows with the class. Every ship is bought with Gold. You can buy more ships later at the Shipyard.</p>
        {/* not signed in: this dialog covers the top bar, so it carries the Connect button too */}
        {game.mode === "local" ? (
          <div className="mt-3 flex flex-col items-center gap-1 rounded border border-[#b89a5c] bg-[#f0c96b]/30 p-3 text-center">
            <p className="text-sm font-semibold">Sign in with a passkey or Varial to get Gold and buy your ship.</p>
            <a href={SIGN_IN} className="g-pixel inline-flex h-10 items-center rounded bg-[#2a1606] px-5 text-base font-bold text-[#f0c96b] hover:bg-[#3a2210]">
              Sign in
            </a>
          </div>
        ) : null}
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
          {SHIP_CLASS_IDS.map((cls) => {
            const c = CFG.ships[cls];
            const price = firstShipPrice(cls).gold ?? 0;
            const short = price > gold;
            return (
              <button
                key={cls}
                type="button"
                className="flex flex-col items-center gap-1 rounded border border-[#b89a5c] bg-[#f8ecd2]/70 p-2 text-center enabled:hover:bg-[#f8ecd2] disabled:opacity-55"
                disabled={short}
                title={short ? `You need ${fmt(price - gold)} more Gold for this ship` : undefined}
                onClick={() => onChoose(cls)}
              >
                <span className="grid h-[90px] w-full place-items-center overflow-hidden rounded bg-[#39c0cc]/40">
                  <ShipImage frame={shipArtFrame(cls)} scale={cls === "dinghy" || cls === "xebec" || cls === "sloop" ? 2 : 1} />
                </span>
                <span className="g-pixel font-semibold leading-tight">{c.name}</span>
                <span className="text-xs">
                  Power ×{(c.lootBp / 10000).toFixed(1)} · hold {c.cargo} · hull {c.durability}
                </span>
                <span className="text-xs font-semibold">Comes with its crew of {c.crew} pirates</span>
                <span className="g-num text-sm font-bold">
                  {fmt(price)} Gold
                </span>
              </button>
            );
          })}
        </div>
        <div className="mx-auto mt-3 max-w-md">
          <p className="text-center text-xs">
            You have <b>{fmt(gold)} Gold</b>. Bring Gold in from your Stellar account to buy your first ship.
          </p>
          <VaultGold game={game} />
        </div>
      </div>
    </div>
  );
}

function ChestModal({ chest, onClose, reducedMotion }: { chest: ChestReveal; onClose: () => void; reducedMotion: boolean }) {
  const [frame, setFrame] = useState(0);
  const opened = frame >= 5;
  useEffect(() => {
    if (frame === 0 || frame >= 5) return;
    const t = window.setTimeout(() => setFrame((f) => f + 1), reducedMotion ? 0 : 110);
    return () => window.clearTimeout(t);
  }, [frame, reducedMotion]);
  const items = (Object.entries(chest.loot) as [keyof typeof chest.loot, number][]).filter(([, v]) => v > 0);
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-[#020f1e]/70 p-3" role="dialog" aria-modal="true" aria-label="Treasure chest">
      <div className="g-parchment w-full max-w-sm text-center">
        <p className="g-pixel text-lg font-bold">{chest.ship} is home!</p>
        <p className="text-sm">{chest.route}</p>
        <div className="my-3 flex justify-center">
          <MiscImage frame={`chest_${frame}`} scale={4} />
        </div>
        {!opened ? (
          <button type="button" className="g-btn w-full px-4" autoFocus onClick={() => setFrame(1)} disabled={frame > 0}>
            Open the chest
          </button>
        ) : (
          <>
            <p className="text-sm italic">{chest.log}</p>
            <ul className="mt-2 grid grid-cols-2 gap-1 text-left">
              {items.map(([k, v]) => (
                <li key={k} className="inline-flex items-center gap-1.5 rounded bg-[#d9bf84]/50 px-2 py-1 text-sm">
                  <ResourceIcon id={k} scale={1} /> <b>{fmt(v)}</b> {RESOURCE_LABEL[k]}
                </li>
              ))}
              {chest.aboard > 0 ? (
                <li className="col-span-2 inline-flex items-center gap-1.5 rounded bg-[#d9bf84]/50 px-2 py-1 text-sm">
                  <ResourceIcon id="gold" scale={1} /> <b>{fmt(chest.aboard)}</b> Gold waits aboard (Vault full)
                </li>
              ) : null}
              {chest.diamonds > 0 ? (
                <li className="col-span-2 inline-flex items-center gap-1.5 rounded bg-[#3fb6e8]/25 px-2 py-1 text-sm">
                  <DiamondIcon className="size-4" /> <b>+{fmt(chest.diamonds)}</b> Diamonds for this week&apos;s race
                </li>
              ) : null}
              {chest.relic ? (
                <li className="col-span-2 inline-flex items-center gap-1.5 rounded bg-[#f3d47a]/70 px-2 py-1 text-sm">
                  <Icon name="relic" scale={1} /> Relic: <b>{chest.relic}</b>
                </li>
              ) : null}
              {chest.blueprint ? (
                <li className="col-span-2 inline-flex items-center gap-1.5 rounded bg-[#3cc4cf]/40 px-2 py-1 text-sm">
                  <Icon name="blueprint" scale={1} /> A rare ship blueprint!
                </li>
              ) : null}
              {!items.length && !chest.relic ? <li className="col-span-2 text-sm">The chest was empty this time.</li> : null}
              {chest.dead || chest.wounded ? (
                <li className="col-span-2 inline-flex items-center gap-1.5 rounded bg-[#c23b30]/15 px-2 py-1 text-sm">
                  <Icon name="swords" scale={1} /> Crew: {casualtyText(chest.dead, chest.wounded)}
                </li>
              ) : null}
            </ul>
            {chest.overflow > 0 || Object.keys(chest.wasted).length ? <p className="mt-2 text-xs">Some cargo didn&apos;t fit (hold or storage full).</p> : null}
            <button type="button" className="g-btn mt-3 w-full px-4" autoFocus onClick={onClose}>
              Store in the Vault
            </button>
          </>
        )}
        <p className="mt-2 text-[11px] opacity-70">Game items only — no real-money value.</p>
      </div>
    </div>
  );
}
