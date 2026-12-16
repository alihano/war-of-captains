"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { currentGuideStep } from "@/components/game/guide";
import { VaultGold } from "@/components/game/vault-gold";
import { DiamondIcon } from "@/components/game/diamond-art";
import type { BuildingId, ResourceId, RouteId, ShipClassId, ShipUpgradeId } from "@/game/config/types";
import { ROUTE_IDS, SHIP_CLASS_IDS, SHIP_UPGRADE_IDS, SOLDIER_KINDS } from "@/game/config/types";
import { canAfford, catchCap, catchPerHour, chopCap, chopPerHour, foodCapacity, lootRange, marketPrice, maxShipUpgradeLevel, meets, nextBuildingLevel, shipClassesUnlocked, shipPrice, shipStats, shipUpgradeCost, suppliesFor, trainPerHour } from "@/game/rules";
import {
  berths,
  CFG,
  foodCap,
  goldCap,
  islandOf,
  level,
  marketLeft,
  matCap,
  pendingCatch,
  pendingWood,
  routeLock,
  atSea as crewAtSea,
  crewOf,
  decorCount,
  decorLimit,
  decorPrice,
  DECOR_KINDS,
  kindName,
  placementOf,
  readySoldiers,
  repairQuote,
  estimateDiamonds,
  fleetPowerAtSea,
  totalPowerAtSea,
  trainRate,
  woundedCount,
  shipTier,
  soldiersMax,
  type BuildKind,
  type DecorKind,
  type GameShip,
  type SliceBuilding,
  foodPerRecruit,
  readyBy,
  soldiersBy,
  trainKindOf,
  voyageSeconds,
} from "@/components/game/game-state";
import type { IslandGame } from "@/components/game/use-island-game";
import { SoldierArt } from "@/components/game/soldier-art";
import { Bar, CostList, fmt, formatClock, formatHours, Icon, ResourceIcon, ShipImage, RESOURCE_LABEL } from "@/components/game/ui";

export type PanelId = "house" | "harbor" | "shipyard" | "vault" | "fleet" | "voyages" | "fishery" | "lumber_camp" | "training_grounds" | "market" | "tavern" | "clans" | `plot:${BuildingId}` | `info:${string}` | `decor:${string}`;

/** Placement mode requests. */
export type PlaceRequest = { mode: "build"; kind: BuildKind } | { mode: "port" } | { mode: "decor"; kind: DecorKind } | { mode: "move"; id: string };
/** Starts placement mode (the game shell provides it). */
export const PlaceContext = createContext<(req: PlaceRequest) => void>(() => {});

/** Buildings that only tell their story (no game function yet). */
export const INFO: Record<string, { title: string; text: string }> = {
  house: { title: "Pirates' homes", text: "Your crews and their families live here. The town grows with your island: more homes, a tavern and a market as the Captain's House rises." },
  tower: { title: "Watchtower", text: "Lookouts watch the horizon for storms and raiders, and ring the bell when your ships come home." },
  fort: { title: "Old lighthouse", text: "The lighthouse on the islet has guided ships home since long before your time — the one building your island came with." },
  well: { title: "Village well", text: "Fresh water for the town — every voyage starts with full casks." },
  merchant: { title: "Merchantman", text: "A trading brigantine working the sea lane between the islands, flying a merchant's pennant." },
  passenger: { title: "Passenger ship", text: "Travellers bound for the Forgotten Isles, on a wide loop round your island." },
  fishing: { title: "Fishing boat", text: "Fisherfolk working their nets. The catch your own Fishery lands feeds your soldiers." },
};

const ART: Record<ShipClassId, string> = { dinghy: "dinghy", xebec: "xebec", sloop: "sloop", war_galley: "galley", brigantine: "brigantine", junk: "junk", galleon: "galleon", corsair_schooner: "corsair", ghost_vessel: "ghost", war_galleon: "wargalleon", man_o_war: "manowar", black_leviathan: "leviathan" };
export const shipArtFrame = (cls: ShipClassId) => `ship_${ART[cls]}_0_moor`;
const shipFrame = (cls: ShipClassId, tier: 0 | 1 = 0) => `ship_${ART[cls]}_${tier}_moor`;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 first:mt-0">
      <h3 className="g-pixel mb-2 text-sm font-semibold uppercase tracking-wider text-[#6b4322]">{title}</h3>
      {children}
    </section>
  );
}

function Row({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded border border-[#b89a5c]/60 bg-[#f8ecd2]/60 p-3 ${className}`}>{children}</div>;
}

/** The next level of a slice building: cost, build time, requirement and the button. */
function UpgradeBlock({ game, building, effect }: { game: IslandGame; building: SliceBuilding; effect: string }) {
  const { state, now } = game;
  const place = useContext(PlaceContext);
  const def = nextBuildingLevel(CFG, islandOf(state), building as BuildingId);
  const c = state.construction;
  if (c && c.building === building) {
    return (
      <Row>
        <p className="g-pixel font-semibold">{c.toLevel === 1 ? `Building the ${CFG.buildings[building].name}…` : `Building level ${c.toLevel}…`}</p>
        <div className="mt-2">
          <Bar value={now - c.startedAt} max={c.endsAt - c.startedAt} tone="gold" label="Construction progress" />
        </div>
        <p className="mt-1 text-sm">Ready in {formatClock(c.endsAt - now)}</p>
      </Row>
    );
  }
  if (!def) return <Row>Highest level reached.</Row>;
  const reqOk = meets(CFG, islandOf(state), def.requires);
  const cost = def.cost;
  const affordable = canAfford(state.wallet, cost);
  const tooRich = (cost.gold ?? 0) > goldCap(state);
  const reason = c ? `Builders busy (${CFG.buildings[c.building].name})` : !reqOk ? `Needs island level ${def.requires?.islandLevel}` : tooRich ? "Upgrade the Vault to hold that much Gold" : !affordable ? "Not enough resources" : null;
  const first = def.level === 1;
  // level 1 starts by choosing where it stands
  const unplaced = first && building !== "harbor" && !placementOf(state, building);
  return (
    <Row>
      <div className="flex items-center justify-between gap-2">
        <p className="g-pixel font-semibold">{first ? "Level 1 — build it" : `Level ${def.level}`}</p>
        <span className="inline-flex items-center gap-1 text-sm">
          <Icon name="hourglass" scale={1} /> {formatHours(def.buildSeconds)}
        </span>
      </div>
      <p className="mt-1 text-sm">{effect}</p>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <CostList cost={cost} have={state.wallet} />
        {cost.gold ? <span className="text-xs opacity-80">Paid in Gold</span> : <span className="text-xs opacity-80">No Gold needed</span>}
      </div>
      <button type="button" className="g-btn mt-3 w-full px-3" disabled={!!reason} onClick={() => (unplaced ? place({ mode: "build", kind: building as BuildKind }) : game.upgrade(building))}>
        {reason ?? (unplaced ? `Choose where to build it` : first ? `Build the ${CFG.buildings[building].name}` : `Upgrade to level ${def.level}`)}
      </button>
    </Row>
  );
}

/** Moving a building elsewhere on the island. */
function MoveRow({ game, id }: { game: IslandGame; id: string }) {
  const place = useContext(PlaceContext);
  const p = placementOf(game.state, id);
  if (!p) return null;
  const c = game.state.construction;
  const busy = !!c && (p.kind === "port" ? c.building === "harbor" && `port${c.toLevel}` === id : c.building === id);
  const cost = CFG.moveCost.gold ?? 0;
  return (
    <Section title="Move">
      <button type="button" className="g-btn w-full px-3" disabled={busy || game.state.wallet.gold < cost} onClick={() => place({ mode: "move", id })}>
        {busy ? "Wait until the builders are done" : cost ? `Move it — ${fmt(cost)} Gold` : "Move it — free"}
      </button>
    </Section>
  );
}

/** A building the captain hasn't built yet: what it will do, and its level 1 (no Gold, 10 seconds). */
function NotBuilt({ game, building, effect }: { game: IslandGame; building: SliceBuilding; effect: string }) {
  return (
    <Section title="Not built yet">
      <Row>
        <p className="text-sm">{CFG.buildings[building].role}</p>
      </Row>
      <div className="mt-2">
        <UpgradeBlock game={game} building={building} effect={effect} />
      </div>
    </Section>
  );
}

export function HousePanel({ game, onOpen }: { game: IslandGame; onOpen?: (p: PanelId) => void }) {
  const lvl = level(game.state);
  if (lvl < 1) return <NotBuilt game={game} building="captains_house" effect="The heart of your island: its level is your island level, and the town grows around it." />;
  const next = lvl + 1;
  const unlocks = [
    ...ROUTE_IDS.filter((r) => CFG.routes[r].requires.islandLevel === next && !CFG.routes[r].requires.buildings).map((r) => `${CFG.routes[r].name} (${formatHours(CFG.routes[r].durationSeconds)})`),
    ...CFG.extraPortCosts.flatMap((p, i) => (p.requires.islandLevel === next ? [`Port ${i + 2} (two more berths)`] : [])),
    ...(["shipyard", "vault", "fishery", "lumber_camp", "training_grounds"] as const).flatMap((b) => CFG.buildings[b].levels.filter((l) => l.requires?.islandLevel === next).map((l) => `${CFG.buildings[b].name} level ${l.level}`)),
  ];
  return (
    <>
      <Section title="Your island">
        <Row>
          <p className="g-pixel text-lg font-bold">Island level {lvl}</p>
          <p className="mt-1 text-sm">{CFG.buildings.captains_house.role}</p>
          <p className="mt-2 text-sm">
            Voyages completed: <b>{game.state.voyages}</b> · Captain XP: <b>{fmt(game.state.xp)}</b>
          </p>
        </Row>
      </Section>
      {onOpen ? (
        <Section title="Island buildings">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["fishery", "food", "Fishery"],
                ["lumber_camp", "wood", "Lumber Camp"],
                ["training_grounds", "swords", "Training Grounds"],
                ["market", "gold", "Marketplace"],
                ["tavern", "trophy", "Tavern · Clans"],
              ] as const
            ).map(([id, icon, label]) => (
              <button key={id} type="button" className="g-btn flex items-center gap-2 px-2 text-sm" onClick={() => onOpen(id)}>
                <Icon name={icon} scale={1} /> {label}
              </button>
            ))}
          </div>
        </Section>
      ) : null}
      <Section title="Upgrade">
        <UpgradeBlock game={game} building="captains_house" effect={unlocks.length ? `Unlocks: ${unlocks.join(", ")}.` : "Raises your island level."} />
      </Section>
      <DecorSection game={game} />
      <MoveRow game={game} id="captains_house" />
    </>
  );
}

/**
 * Homes: each houses pirates — room for the ships' crews; the first five are free, more cost 5 price units
 * each. A well and a watchtower are free decorations. Placed anywhere.
 */
function DecorSection({ game }: { game: IslandGame }) {
  const place = useContext(PlaceContext);
  const homes = decorCount(game.state, "house");
  const maxHomes = decorLimit(game.state, "house");
  const price = decorPrice(game.state, "house").gold ?? 0;
  return (
    <>
    <Section title={`Homes · room for ${CFG.soldiers.perHome} pirates each`}>
      <Row className="flex items-center justify-between gap-2">
        <span className="text-sm">
          <b>{homes}</b> / {maxHomes} homes · room for <b>{soldiersMax(game.state)}</b> pirates
        </span>
        <button type="button" className="g-btn px-3 text-sm" disabled={homes >= maxHomes} onClick={() => place({ mode: "decor", kind: "house" })}>
          {homes >= maxHomes ? "All built" : price ? `Place a home · ${fmt(price)} Gold` : "Place a home · free"}
        </button>
      </Row>
      <p className="mt-2 text-xs opacity-80">
        Your pirates crew your ships: {SHIP_CLASS_IDS.map((c) => `${CFG.ships[c].crew} on a ${CFG.ships[c].name}`).join(", ")}. The first {CFG.decor.freeHomes} homes are free; every further home costs {fmt(CFG.decor.homeCost.gold ?? 0)} Gold.
      </p>
    </Section>
    <Section title="Decorations · free">
      <div className="grid gap-2">
        {DECOR_KINDS.filter((k) => k !== "house").map((k) => {
          const n = decorCount(game.state, k);
          const max = decorLimit(game.state, k);
          return (
            <Row key={k} className="flex items-center justify-between gap-2">
              <span className="text-sm">
                <b>{kindName(k)}</b> · {n} / {max}
              </span>
              <button type="button" className="g-btn px-3 text-sm" disabled={n >= max} onClick={() => place({ mode: "decor", kind: k })}>
                {n >= max ? "Placed" : "Place"}
              </button>
            </Row>
          );
        })}
      </div>
      <p className="mt-2 text-xs opacity-80">Decorations cost nothing and go up at once. Click one on the island to move it or take it down.</p>
    </Section>
    </>
  );
}

/** A decoration clicked on the island: move it (free) or take it down. */
export function DecorPanel({ game, id, onDone }: { game: IslandGame; id: string; onDone: () => void }) {
  const place = useContext(PlaceContext);
  const p = placementOf(game.state, id);
  if (!p) return <Row>This decoration is gone.</Row>;
  return (
    <Section title={kindName(p.kind)}>
      <Row>
        <p className="text-sm">{p.kind === "house" ? `A home: it houses ${CFG.soldiers.perHome} of your pirates. Taking it down leaves room for ${CFG.soldiers.perHome} fewer.` : "A decoration of your town — it costs nothing and gives no bonus."}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" className="g-btn px-3" onClick={() => place({ mode: "move", id })}>
            Move (free)
          </button>
          <button
            type="button"
            className="g-btn px-3"
            onClick={() => {
              game.removeDecor(id);
              onDone();
            }}
          >
            Take down
          </button>
        </div>
      </Row>
    </Section>
  );
}

/** The Tavern: where pirate clans meet — clicking it opens the clans and the leaderboards. */
export function TavernPanel({ game, children }: { game: IslandGame; children: ReactNode }) {
  if (game.state.buildings.tavern < 1)
    return (
      <>
        <NotBuilt game={game} building="tavern" effect="Pirate clans meet here: found or join a clan and see the leaderboards." />
        <p className="mt-2 text-xs opacity-80">Until it stands, the Leaderboard button opens the clans and the leaderboards.</p>
      </>
    );
  return (
    <>
      <p className="mb-3 text-sm">{CFG.buildings.tavern.role}</p>
      {children}
      <div className="mt-3">
        <MoveRow game={game} id="tavern" />
      </div>
    </>
  );
}

/** Shared "collect what piled up" block for the Fishery and the Lumber Camp. */
function Producer({ res, pending, cap, perHour, hours, store, storeCap, verb, onCollect }: { res: ResourceId; pending: number; cap: number; perHour: number; hours: number; store: number; storeCap: number; verb: string; onCollect: () => void }) {
  return (
    <Row>
      <div className="flex items-center gap-2">
        <ResourceIcon id={res} />
        <p className="g-num text-lg">
          {fmt(pending)} <span className="text-sm font-normal opacity-75">/ {fmt(cap)} waiting</span>
        </p>
      </div>
      <div className="mt-2">
        <Bar value={pending} max={cap} tone="gold" label={`Uncollected ${RESOURCE_LABEL[res]}`} />
      </div>
      <p className="mt-1 text-sm">
        {fmt(perHour)} {RESOURCE_LABEL[res]} an hour · piles up for {hours} h · in store {fmt(store)} / {fmt(storeCap)}
      </p>
      <button type="button" className="g-btn mt-3 w-full px-3" disabled={pending <= 0 || store >= storeCap} onClick={onCollect}>
        {store >= storeCap ? "Storage is full" : pending > 0 ? verb : "Nothing to collect yet"}
      </button>

    </Row>
  );
}

export function FisheryPanel({ game }: { game: IslandGame }) {
  const s = game.state;
  const isl = islandOf(s);
  const nextLvl = CFG.buildings.fishery.levels[s.buildings.fishery];
  const nextIsl = { ...isl, buildings: { ...isl.buildings, fishery: s.buildings.fishery + 1 } };
  if (s.buildings.fishery < 1) return <NotBuilt game={game} building="fishery" effect={`${fmt(catchPerHour(CFG, nextIsl))} Food an hour, store ${fmt(foodCapacity(CFG, nextIsl))}.`} />;
  return (
    <>
      <Section title={`Fishery · level ${s.buildings.fishery}`}>
        <Producer res="food" pending={pendingCatch(s, game.now)} cap={catchCap(CFG, isl)} perHour={catchPerHour(CFG, isl)} hours={CFG.effects.catchCapHours} store={s.wallet.food} storeCap={foodCap(s)} verb="Bring the catch ashore" onCollect={game.collectCatch} />
        <p className="mt-2 text-xs opacity-80">{CFG.buildings.fishery.role} Food is spent at the Training Grounds.</p>
      </Section>
      <Section title="Upgrade">
        <UpgradeBlock game={game} building="fishery" effect={nextLvl ? `${fmt(catchPerHour(CFG, nextIsl))} Food an hour, store ${fmt(foodCapacity(CFG, nextIsl))}.` : ""} />
      </Section>
      <MoveRow game={game} id="fishery" />
    </>
  );
}

export function LumberPanel({ game }: { game: IslandGame }) {
  const s = game.state;
  const isl = islandOf(s);
  const nextLvl = CFG.buildings.lumber_camp.levels[s.buildings.lumber_camp];
  const nextIsl = { ...isl, buildings: { ...isl.buildings, lumber_camp: s.buildings.lumber_camp + 1 } };
  if (s.buildings.lumber_camp < 1) return <NotBuilt game={game} building="lumber_camp" effect={`${fmt(chopPerHour(CFG, nextIsl))} Wood an hour.`} />;
  return (
    <>
      <Section title={`Lumber Camp · level ${s.buildings.lumber_camp}`}>
        <Producer res="wood" pending={pendingWood(s, game.now)} cap={chopCap(CFG, isl)} perHour={chopPerHour(CFG, isl)} hours={CFG.effects.chopCapHours} store={s.wallet.wood} storeCap={matCap(s)} verb="Haul the wood to the village" onCollect={game.collectWood} />
        <p className="mt-2 text-xs opacity-80">{CFG.buildings.lumber_camp.role}</p>
      </Section>
      <Section title="Upgrade">
        <UpgradeBlock game={game} building="lumber_camp" effect={nextLvl ? `${fmt(chopPerHour(CFG, nextIsl))} Wood an hour.` : ""} />
      </Section>
      <MoveRow game={game} id="lumber_camp" />
    </>
  );
}

export function TrainingPanel({ game }: { game: IslandGame }) {
  const s = game.state;
  const max = soldiersMax(s);
  // the kind in training sets the pace and the Food
  const kind = trainKindOf(s);
  const rate = Math.round((trainRate(s) / CFG.soldiers.kinds[kind].timeX) * 10) / 10;
  const food = foodPerRecruit(kind);
  const nextIsl = { ...islandOf(s), buildings: { ...islandOf(s).buildings, training_grounds: s.buildings.training_grounds + 1 } };
  const nextLvl = CFG.buildings.training_grounds.levels[s.buildings.training_grounds];
  if (s.buildings.training_grounds < 1) return <NotBuilt game={game} building="training_grounds" effect={`Trains ${trainPerHour(CFG, nextIsl)} recruit an hour. Room for your pirates comes from homes.`} />;
  const homes = islandOf(s).homes ?? 0;
  const paused = s.soldiers >= max ? `No room left — place more homes at the Captain's House (each houses ${CFG.soldiers.perHome} pirates).` : s.wallet.food < food ? "No Food in the store — bring the Fishery's catch ashore." : null;
  const heal = s.wounded.length ? Math.min(...s.wounded.map((w) => w.healAt)) : 0;
  return (
    <>
      <Section title={`Pirate soldiers · ${s.soldiers} / ${max}`}>
        <Row>
          <div className="flex items-center gap-2">
            <Icon name="swords" />
            <p className="text-sm">Every ship needs its crew to sail: {SHIP_CLASS_IDS.map((c) => `${CFG.ships[c].crew} on a ${CFG.ships[c].name}`).join(", ")}.</p>
          </div>
          <div className="mt-2">
            <Bar value={s.soldiers} max={max} tone="gold" label="Soldiers in the barracks" />
          </div>
          <dl className="mt-2 grid grid-cols-3 gap-1 text-center text-xs">
            {[
              ["Ready", readySoldiers(s)],
              ["At sea", crewAtSea(s)],
              ["Wounded", woundedCount(s)],
            ].map(([k, v]) => (
              <div key={k} className="rounded bg-[#d9bf84]/50 py-1">
                <dt className="opacity-75">{k}</dt>
                <dd className="g-num text-sm">{v}</dd>
              </div>
            ))}
          </dl>
          <dl className="mt-2 grid grid-cols-3 gap-1 text-center text-xs">
            {SOLDIER_KINDS.map((k) => (
              <div key={k} className="flex flex-col items-center rounded bg-[#d9bf84]/50 py-1">
                <SoldierArt kind={k} className="mb-0.5 size-9" />
                <dt className="opacity-75">{CFG.soldiers.kinds[k].plural}</dt>
                <dd className="g-num text-sm">
                  {soldiersBy(s)[k]} <span className="text-[11px] opacity-70">({readyBy(s)[k]} ready)</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-sm">
            Training <b>{CFG.soldiers.kinds[kind].plural}</b>: <b>{rate}</b> an hour; each eats {food} Food from the store.
          </p>
          <p className="mt-1 text-sm">
            Room for <b>{max}</b>: {CFG.soldiers.perHome} in each of your {homes} home{homes === 1 ? "" : "s"}.
          </p>
          {paused ? <p className="mt-1 text-sm font-semibold text-[#8a2a1a]">Training paused: {paused}</p> : null}
          {heal ? <p className="mt-1 text-xs">The first wounded are back in {formatClock(heal - game.now)}.</p> : null}
          <p className="mt-2 text-xs opacity-80">Voyages cost a few soldiers: some are wounded (back in {CFG.soldiers.healHours} h) and a few don&apos;t come home — more when a storm or a navy patrol strikes.</p>
        </Row>
      </Section>
      <Section title="Train">
        <div className="grid gap-1.5">
          {SOLDIER_KINDS.map((k) => {
            const d = CFG.soldiers.kinds[k];
            const locked = s.buildings.training_grounds < d.trainingLevel;
            // (Deckhands train by default, so their button was greyed out from the start and the guide's
            // "pick who trains" step could not be done at Training Grounds level 1; until the captain chooses, it can be pressed)
            const on = kind === k && s.trainKind !== undefined;
            return (
              <button
                key={k}
                type="button"
                disabled={locked || on}
                aria-pressed={on}
                onClick={() => game.train(k)}
                className={`flex items-center gap-3 rounded border px-3 py-2 text-left transition ${on ? "border-[#8a5a12] bg-[#f0c96b]/60" : "border-[#b89a5c] bg-[#fff3cf]/60 enabled:hover:bg-[#f0c96b]/35"} disabled:cursor-default ${locked ? "opacity-55 grayscale-[0.6]" : ""}`}
              >
                <SoldierArt kind={k} className="size-14 shrink-0 drop-shadow-[0_2px_2px_rgb(0_0_0/0.35)]" />
                <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="g-pixel text-base font-bold">{d.name}</span>
                  <span className="text-xs font-semibold">{on ? "Training" : locked ? `Training Grounds level ${d.trainingLevel}` : "Train these"}</span>
                </span>
                <span className="mt-0.5 block text-xs">
                  {foodPerRecruit(k)} Food each · {d.timeX === 1 ? "the quickest to train" : `${d.timeX}× the time`}
                  {d.battle > 0 ? ` · in the Sea Battle: faster guns and boarding, fewer lost to grapeshot` : " · the basic hand"}
                  {d.casualtyBp < 10000 ? ` · ${Math.round(100 - d.casualtyBp / 100)} % less likely to die or be wounded on a voyage` : ""}
                </span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs opacity-80">Deckhands board first on voyages; Able Seamen and Veterans stay ashore for the Sea Battle unless they are needed.</p>
      </Section>
      <Section title="Upgrade">
        <UpgradeBlock game={game} building="training_grounds" effect={nextLvl ? `${trainPerHour(CFG, nextIsl)} recruits trained an hour.` : ""} />
      </Section>
      <MoveRow game={game} id="training_grounds" />
    </>
  );
}

export function MarketPanel({ game }: { game: IslandGame }) {
  const s = game.state;
  const left = Math.max(0, marketLeft(s, game.now));
  if (s.buildings.marketplace < 1) return <NotBuilt game={game} building="marketplace" effect="Trade Gold for Wood and Food. Traders come once your Captain's House stands." />;
  return (
    <>
      <Section title="Marketplace">
        <Row>
          <p className="text-sm">
            Trade your Gold for Wood and Food. Up to <b>{fmt(left)}</b> more goods today (the allowance grows with your island level).
          </p>
          {(
            [
              ["wood", "Wood", "a plank"],
              ["food", "Food", "a fish"],
            ] as const
          ).map(([res, label, unit]) => (
            <div key={res} className="mt-3">
              <p className="inline-flex items-center gap-1 text-sm">
                <ResourceIcon id={res} scale={1} /> <b>{label}</b> — {`${marketPrice(CFG, res, 1)} Gold ${unit}`} · in store {fmt(s.wallet[res])}
              </p>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {[50, 150].map((n) => (
                  <button key={n} type="button" className="g-btn flex items-center justify-center gap-1 px-2 text-sm" disabled={left <= 0} onClick={() => game.buy(res, n)}>
                    {`${n} for ${fmt(marketPrice(CFG, res, n)!)} Gold`}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <p className="mt-3 text-[11px] opacity-70">NPC traders only — there is no trading between players. Paid in Gold.</p>
        </Row>
      </Section>
      <MoveRow game={game} id="marketplace" />
    </>
  );
}

export function InfoPanel({ id }: { id: string }) {
  const info = INFO[id];
  if (!info) return null;
  return (
    <Section title="About">
      <Row>
        <p className="text-sm">{info.text}</p>
      </Row>
    </Section>
  );
}

export function HarborPanel({ game, onShipyard, onFleet }: { game: IslandGame; onShipyard: () => void; onFleet: (id: string) => void }) {
  const place = useContext(PlaceContext);
  const n = berths(game.state);
  const lvl = level(game.state);
  const ports = game.state.buildings.harbor;
  return (
    <>
      <Section title={`Berths · ${game.state.ships.length} / ${n}`}>
        <div className="grid gap-2">
          {Array.from({ length: n }, (_, i) => {
            const ship = game.state.ships.find((s) => s.berth === i);
            return ship ? (
              <button key={i} type="button" className="flex items-center gap-3 rounded border border-[#b89a5c]/60 bg-[#f8ecd2]/60 p-2 text-left hover:bg-[#f8ecd2]" onClick={() => onFleet(ship.id)}>
                <ShipImage frame={shipFrame(ship.cls, shipTier(ship))} scale={1} />
                <span>
                  <span className="g-pixel block font-semibold">{ship.name}</span>
                  <span className="text-sm">{CFG.ships[ship.cls].name} · {ship.voyage ? (game.now >= ship.voyage.endsAt ? "back with loot" : "at sea") : "moored"}</span>
                </span>
              </button>
            ) : game.state.shipBuild?.berth === i ? (
              <button key={i} type="button" className="rounded border border-dashed border-[#6b4322]/50 p-3 text-left text-sm hover:bg-[#f8ecd2]/60" onClick={onShipyard}>
                Berth {i + 1} is kept for the {CFG.ships[game.state.shipBuild.cls].name} on the slipway
              </button>
            ) : (
              <button key={i} type="button" className="rounded border border-dashed border-[#6b4322]/50 p-3 text-left text-sm hover:bg-[#f8ecd2]/60" onClick={onShipyard}>
                Berth {i + 1} is free — build a ship at the Shipyard
              </button>
            );
          })}
        </div>
      </Section>
      <Section title={`Ports · ${ports} / ${1 + CFG.extraPortCosts.length}`}>
        <div className="grid gap-2">
          {ports >= 1 ? (
            <Row className="flex items-center justify-between gap-2">
              <span className="g-pixel font-semibold">Port 1</span>
              <span className="text-sm">{CFG.effects.berthsPerPort} berths · built</span>
            </Row>
          ) : (
            <RestoreHarbor game={game} />
          )}
          {CFG.extraPortCosts.map((p, i) => {
            const no = i + 2;
            const c = game.state.construction;
            if (ports >= no)
              return (
                <Row key={no} className="flex items-center justify-between gap-2">
                  <span className="g-pixel font-semibold">Port {no}</span>
                  <span className="inline-flex items-center gap-2 text-sm">
                    {CFG.effects.berthsPerPort} berths · built
                    <button type="button" className="g-btn px-2 text-xs" onClick={() => place({ mode: "move", id: `port${no}` })}>
                      Move
                    </button>
                  </span>
                </Row>
              );
            if (c?.building === "harbor" && c.toLevel === no)
              return (
                <Row key={no}>
                  <p className="g-pixel font-semibold">Building port {no}…</p>
                  <div className="mt-2">
                    <Bar value={game.now - c.startedAt} max={c.endsAt - c.startedAt} tone="gold" label="Construction progress" />
                  </div>
                  <p className="mt-1 text-sm">Ready in {formatClock(c.endsAt - game.now)}</p>
                </Row>
              );
            const reqOk = lvl >= (p.requires.islandLevel ?? 0);
            const pc = p.cost;
            const reason = ports + 1 < no ? (ports < 1 ? "Restore the old harbour first" : `Build port ${no - 1} first`) : c ? `Builders busy (${CFG.buildings[c.building].name})` : !reqOk ? `Needs island level ${p.requires.islandLevel}` : (pc.gold ?? 0) > goldCap(game.state) ? "Upgrade the Vault to hold that much Gold" : !canAfford(game.state.wallet, pc) ? "Not enough resources" : null;
            return (
              <Row key={no} className={`grid gap-1 ${reqOk ? "" : "opacity-80"}`}>
                <span className="flex items-center justify-between gap-2">
                  <span className="g-pixel inline-flex items-center gap-1 font-semibold">
                    {reqOk ? null : <Icon name="lock" scale={1} />} Port {no}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm">
                    {CFG.effects.berthsPerPort} more berths · <Icon name="hourglass" scale={1} /> {formatHours(p.buildSeconds)}
                  </span>
                </span>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <CostList cost={pc} have={game.state.wallet} />
                  <span className="text-xs opacity-80">{pc.gold ? "Paid in Gold" : "No Gold needed"}</span>
                </span>
                <button type="button" className="g-btn mt-2 w-full px-3" disabled={!!reason} onClick={() => place({ mode: "port" })}>
                  {reason ?? `Choose a spot on the shore for port ${no}`}
                </button>
              </Row>
            );
          })}
        </div>
        <p className="mt-2 text-xs opacity-80">Every port berths two ships; new ports go wherever you like on the shore. Ships are built at the Shipyard.</p>
      </Section>
    </>
  );
}

/** Port 1 of a new island: the ruined harbour, restored for free in 10 seconds (the Harbor's level 1). */
export function RestoreHarbor({ game, compact = false }: { game: IslandGame; compact?: boolean }) {
  const c = game.state.construction;
  const first = CFG.buildings.harbor.levels[0]!;
  if (c?.building === "harbor" && c.toLevel === 1)
    return (
      <Row>
        <p className="g-pixel font-semibold">Restoring the old harbour…</p>
        <div className="mt-2">
          <Bar value={game.now - c.startedAt} max={c.endsAt - c.startedAt} tone="gold" label="Harbour restoration progress" />
        </div>
        <p className="mt-1 text-sm">Ready in {formatClock(c.endsAt - game.now)}</p>
      </Row>
    );
  return (
    <Row>
      {compact ? null : <p className="g-pixel font-semibold">Port 1 — the old harbour lies in ruins</p>}
      <p className={compact ? "text-sm" : "mt-1 text-sm"}>
        Restore it to moor your first ship: {CFG.effects.berthsPerPort} berths, no Gold, {formatHours(first.buildSeconds)}.
      </p>
      <button type="button" className="g-btn mt-3 w-full px-3" disabled={!!c} onClick={game.buildPort}>
        {c ? `Builders busy (${CFG.buildings[c.building].name})` : `Restore the old harbour (${formatHours(first.buildSeconds)})`}
      </button>
    </Row>
  );
}

export function ShipyardPanel({ game }: { game: IslandGame }) {
  const s = game.state;
  const isl = islandOf(s);
  const unlocked = shipClassesUnlocked(CFG, isl);
  const free = berths(s) - s.ships.length - (s.shipBuild ? 1 : 0);
  const big = (cls: ShipClassId) => cls === "dinghy" || cls === "xebec" || cls === "sloop";
  const b = s.shipBuild;
  // ships sail with pirates, and pirates need homes: room vs the crews the fleet already needs
  const roomFor = soldiersMax(s);
  const crewNeed = s.ships.reduce((a, sh) => a + CFG.ships[sh.cls].crew, 0) + (b ? CFG.ships[b.cls].crew : 0);
  // building the Shipyard comes first; once it stands, refits are at the bottom
  const yard = (
    <Section title={s.buildings.shipyard < 1 ? "Build the Shipyard" : "Upgrade the Shipyard"}>
      <UpgradeBlock game={game} building="shipyard" effect={s.buildings.shipyard < 1 ? "Builds new ships and refits them. It stands on the shore, its slipway into the sea." : "Raises the highest refit level of your ships."} />
    </Section>
  );
  return (
    <>
      {s.buildings.shipyard < 1 ? yard : null}
      {b ? (
        <Section title="On the slipway">
          <Row>
            <p className="g-pixel font-semibold">
              {CFG.ships[b.cls].name} &ldquo;{b.name}&rdquo;
            </p>
            <div className="mt-2">
              <Bar value={game.now - b.startedAt} max={b.endsAt - b.startedAt} tone="gold" label="Ship construction progress" />
            </div>
            <p className="mt-1 text-sm">Launched in {formatClock(b.endsAt - game.now)}</p>
          </Row>
        </Section>
      ) : null}
      <Section title="Build a ship">
        <div className="grid gap-3">
          {SHIP_CLASS_IDS.map((cls) => {
            const c = CFG.ships[cls];
            const ok = unlocked.includes(cls) && meets(CFG, isl, c.requires);
            const price = shipPrice(CFG, cls, s.ships.length);
            const lock = s.buildings.shipyard < 1 ? "Build the Shipyard first" : !ok ? "Not available" : null;
            const reason = lock ?? (s.shipBuild ? "The shipwrights are busy" : free <= 0 ? "No free berth" : !canAfford(s.wallet, price) ? "Not enough resources" : null);
            return (
              <Row key={cls} className={ok ? "" : "opacity-75"}>
                <div className="flex items-end gap-3">
                  <div className="grid h-[88px] w-[132px] shrink-0 place-items-center overflow-hidden rounded bg-[#39c0cc]/40">
                    <ShipImage frame={shipFrame(cls)} scale={big(cls) ? 2 : 1} />
                  </div>
                  <div className="min-w-0">
                    <p className="g-pixel font-semibold">{c.name}</p>
                    <p className="text-xs">{c.blurb}</p>
                  </div>
                </div>
                <dl className="mt-2 grid grid-cols-5 gap-1 text-center text-xs">
                  {[
                    ["Crew", c.crew],
                    ["Hold", c.cargo],
                    ["Hull", c.durability],
                    ["Power", `×${(c.lootBp / 10000).toFixed(1)}`],
                    ["Supplies", `×${(c.supplyBp / 10000).toFixed(1)}`],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded bg-[#d9bf84]/50 py-1">
                      <dt className="opacity-75">{k}</dt>
                      <dd className="g-num">{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <CostList cost={price} have={s.wallet} />
                  <span className="text-xs opacity-80">{price.gold ? "Paid in Gold" : "No Gold needed"}</span>
                </div>
                {crewNeed + c.crew > roomFor ? (
                  <p className="mt-1 text-xs font-semibold text-[#8a2a1a]">
                    Its crew of {c.crew} needs room: your homes house {roomFor} pirates and your fleet already needs {crewNeed} — place more homes (each houses {CFG.soldiers.perHome}).
                  </p>
                ) : null}
                <button type="button" className="g-btn mt-2 w-full px-3" disabled={!!reason} onClick={() => game.build(cls)}>
                  {reason ?? `Build ${c.name} (${formatHours(CFG.shipBuildSeconds)})`}
                </button>
              </Row>
            );
          })}
        </div>
      </Section>
      {s.buildings.shipyard >= 1 ? yard : null}
      <MoveRow game={game} id="shipyard" />
    </>
  );
}

const TRACK: Record<ShipUpgradeId, { label: string; effect: (bp: number) => string }> = {
  hull: { label: "Hull", effect: (bp) => `+${bp / 100}% durability per level` },
  sails: { label: "Sails", effect: (bp) => `+${bp / 100}% loot per level` },
  cargo: { label: "Cargo hold", effect: (bp) => `+${bp / 100}% hold per level` },
  navigation: { label: "Navigation", effect: (bp) => `−${bp / 100}% hazard chance per level` },
};

function ShipCard({ game, ship, onVoyage, open }: { game: IslandGame; ship: GameShip; onVoyage: (id: string) => void; open: boolean }) {
  const s = game.state;
  const now = game.now;
  const stats = shipStats(CFG, ship.cls, ship.up);
  const v = ship.voyage;
  const loot = v && now >= v.endsAt;
  const missing = stats.durability - ship.durability;
  const rc = repairQuote(s, ship);
  const maxUp = maxShipUpgradeLevel(CFG, islandOf(s), ship.cls);
  const [showRefit, setShowRefit] = useState(open);
  return (
    <Row>
      <div className="flex items-center gap-3">
        <div className="grid h-[76px] w-[120px] shrink-0 place-items-center overflow-hidden rounded bg-[#39c0cc]/40">
          <ShipImage frame={shipFrame(ship.cls, shipTier(ship))} scale={ship.cls === "dinghy" || ship.cls === "xebec" ? 2 : 1} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="g-pixel truncate font-semibold">{ship.name}</p>
          <p className="text-xs">{CFG.ships[ship.cls].name} · berth {ship.berth + 1}</p>
          <div className="mt-1">
            <Bar value={ship.durability} max={stats.durability} tone={ship.durability < stats.durability * 0.35 ? "red" : "green"} label={`${ship.name} durability`} />
          </div>
          <p className="mt-0.5 text-xs">
            Hull {ship.durability} / {stats.durability} · hold {stats.cargo}
          </p>
        </div>
      </div>
      {v && !loot ? (
        <p className="mt-2 text-sm">
          At sea on the <b>{CFG.routes[v.routeId].name}</b> — home in <b>{formatClock(v.endsAt - now)}</b>
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {loot ? (
          <button type="button" className="g-btn flex-1 px-3" onClick={() => game.claim(ship.id)}>
            Collect the loot
          </button>
        ) : !v ? (
          <button type="button" className="g-btn flex-1 px-3" onClick={() => onVoyage(ship.id)}>
            Send on a voyage
          </button>
        ) : null}
        {!v && missing > 0 ? (
          <button type="button" className="g-btn relative inline-flex items-center gap-1 px-3" disabled={(s.diamonds ?? 0) < rc.diamonds || s.wallet.wood < rc.wood} title={`You have ${fmt(s.diamonds ?? 0)} Diamonds and ${fmt(s.wallet.wood)} Wood`} onClick={() => game.repair(ship.id)}>
            {rc.credit ? (
              <>
                Patch her up · {fmt(rc.wood)} <ResourceIcon id="wood" scale={1} />
              </>
            ) : (
              <>
                Repair · {fmt(rc.diamonds)} <DiamondIcon className="size-3.5" /> · {fmt(rc.wood)} <ResourceIcon id="wood" scale={1} />
              </>
            )}
            {currentGuideStep(s)?.id === "repair" ? <span className="g-guide-ring rounded-[inherit]" aria-hidden /> : null}
          </button>
        ) : null}
        {!v ? (
          <button type="button" className="g-btn px-3" aria-expanded={showRefit} onClick={() => setShowRefit((x) => !x)}>
            Refit
          </button>
        ) : null}
      </div>
      {showRefit && !v ? (
        <div className="mt-3 grid gap-2">
          {SHIP_UPGRADE_IDS.map((t) => {
            const lv = ship.up[t];
            const full = shipUpgradeCost(CFG, ship.cls, lv + 1);
            const cost = full && full;
            const capped = lv >= maxUp;
            return (
              <div key={t} className="rounded bg-[#d9bf84]/40 p-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="g-pixel font-semibold">{TRACK[t].label}</span>
                  <span aria-label={`level ${lv} of ${CFG.ships[ship.cls].maxUpgradeLevel}`}>
                    {Array.from({ length: CFG.ships[ship.cls].maxUpgradeLevel }, (_, i) => (
                      <span key={i} className={`ml-0.5 inline-block size-2.5 rounded-full border border-[#4a2d17] ${i < lv ? "bg-[#cfa240]" : "bg-transparent"}`} />
                    ))}
                  </span>
                </div>
                <p className="text-xs opacity-80">{TRACK[t].effect(CFG.shipUpgradeEffectBp[t])}</p>
                {cost && !capped ? (
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <CostList cost={cost} have={s.wallet} />
                    <button type="button" className="g-btn px-2 text-sm" disabled={!canAfford(s.wallet, cost)} onClick={() => game.refit(ship.id, t)}>
                      Level {lv + 1}
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 text-xs">{cost ? "Upgrade the Shipyard to refit further." : "Fully refitted."}</p>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
    </Row>
  );
}

export function FleetPanel({ game, focus, onVoyage }: { game: IslandGame; focus: string | null; onVoyage: (id: string) => void }) {
  const ships = [...game.state.ships].sort((a, b) => (a.id === focus ? -1 : b.id === focus ? 1 : a.berth - b.berth));
  return (
    <Section title={`My fleet · ${ships.length}`}>
      <div className="grid gap-3">
        {ships.map((sh) => (
          <ShipCard key={sh.id} game={game} ship={sh} onVoyage={onVoyage} open={sh.id === focus} />
        ))}
      </div>
    </Section>
  );
}

const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 1 : 0)}%`;

export function VoyagesPanel({ game, ship: preferred }: { game: IslandGame; ship: string | null }) {
  const s = game.state;
  const idle = s.ships.filter((x) => !x.voyage);
  const [chosen, setChosen] = useState<string | null>(preferred);
  const ship = idle.find((x) => x.id === chosen) ?? idle[0] ?? null;
  const atSea = s.ships.filter((x) => x.voyage);
  return (
    <>
      {atSea.length ? (
        <Section title="At sea">
          <div className="grid gap-2">
            {atSea.map((x) => {
              const done = game.now >= x.voyage!.endsAt;
              return (
                <Row key={x.id} className="flex items-center justify-between gap-2">
                  <span className="text-sm">
                    <b>{x.name}</b> · {CFG.routes[x.voyage!.routeId].name}
                  </span>
                  {done ? (
                    <button type="button" className="g-btn px-3 text-sm" onClick={() => game.claim(x.id)}>
                      Collect
                    </button>
                  ) : (
                    <span className="g-num text-sm">{formatClock(x.voyage!.endsAt - game.now)}</span>
                  )}
                </Row>
              );
            })}
          </div>
        </Section>
      ) : null}
      <Section title="Choose a ship">
        {idle.length ? (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ship for the voyage">
            {idle.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={ship?.id === x.id} className={`rounded border px-3 py-2 text-sm ${ship?.id === x.id ? "border-[#9b7224] bg-[#f3d47a]/60 font-semibold" : "border-[#b89a5c]/60 bg-[#f8ecd2]/60"}`} onClick={() => setChosen(x.id)}>
                {x.name} <span className="opacity-70">({CFG.ships[x.cls].name})</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm">Every ship is at sea. Come back when they return.</p>
        )}
      </Section>
      <Section title="Sea routes">
        <div className="grid gap-3">
          {ROUTE_IDS.map((rid: RouteId) => {
            const r = CFG.routes[rid];
            const lock = routeLock(s, r);
            const supplies = ship ? suppliesFor(CFG, r, ship.cls) : r.supplies;
            const canPay = canAfford(s.wallet, supplies);
            const tooWorn = ship ? ship.durability <= r.wear : false;
            const crewShort = ship ? readySoldiers(s) < crewOf(ship.cls) : false;
            const secs = voyageSeconds(s, r);
            const reason = lock ?? (!ship ? "No idle ship" : tooWorn ? `${ship.name} needs repairs` : crewShort ? `Needs ${crewOf(ship.cls)} soldiers (${readySoldiers(s)} ready)` : !canPay && r.rationsFallbackKeptBp === undefined ? "Not enough supplies" : null);
            return (
              <Row key={rid} className={lock ? "opacity-75" : ""}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="g-pixel font-semibold">{r.name}</p>
                    <p className="text-xs opacity-80">{r.region}</p>
                  </div>
                  <span className="g-pixel inline-flex items-center gap-1 rounded bg-[#143847] px-2 py-1 text-sm text-[#f8ecd2]">
                    <Icon name="hourglass" scale={1} /> {formatHours(secs)}
                  </span>
                </div>
                <p className="mt-1 text-xs opacity-80">
                  {secs < r.durationSeconds
                    ? `Your first voyage: back in ${formatHours(secs)} (after this one, ${formatHours(r.durationSeconds)}).`
                    : `Real time: back in ${formatHours(secs)}, even if you close the game.`}
                </p>
                <div className="mt-2 grid gap-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="opacity-80">Supplies:</span> <CostList cost={supplies} have={s.wallet} />
                    {!canPay && r.rationsFallbackKeptBp !== undefined ? <span className="text-xs">(free rations if you can&apos;t pay: {pct(r.rationsFallbackKeptBp)} loot)</span> : null}
                  </div>
                  {ship ? (
                    <div>
                      <span className="opacity-80">Possible loot for {ship.name}:</span>
                      <ul className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5">
                        <li className="col-span-2 inline-flex items-center gap-1 text-xs">
                          <DiamondIcon className="size-3.5" /> about {fmt(estimateDiamonds(s, ship, r))} Diamonds for this week&apos;s race, if nothing goes wrong
                        </li>
                        {(Object.keys(r.loot) as ResourceId[]).map((k) => {
                          const lr = lootRange(CFG, r, ship.cls, ship.up, k)!;
                          return (
                            <li key={k} className="inline-flex items-center gap-1 text-xs">
                              <ResourceIcon id={k} scale={1} />
                              {fmt(lr.min)}–{fmt(lr.max)} {RESOURCE_LABEL[k]}
                              {lr.chanceBp < 10000 ? <span className="opacity-70">({pct(lr.chanceBp)})</span> : null}
                            </li>
                          );
                        })}
                      </ul>
                      <p className="mt-1 text-xs">
                        Rare finds: relic {pct(r.relicChanceBp)}
                        {r.blueprintChanceBp ? ` · blueprint ${pct(r.blueprintChanceBp)}` : ""}
                      </p>
                    </div>
                  ) : null}
                  <p className="text-xs">
                    <span className="opacity-80">Risks:</span>{" "}
                    {r.hazards.map((h) => `${h.name} ${pct(h.chanceBp)} (keeps ${pct(h.lootKeptBp)} of the loot${h.extraWear ? `, −${h.extraWear} hull` : ""})`).join(" · ")} · hull wear {r.wear}
                  </p>
                </div>
                <button type="button" className="g-btn mt-3 w-full px-3" disabled={!!reason} onClick={() => ship && game.send(ship.id, rid)}>
                  {reason ?? `Send ${ship!.name}`}
                </button>
              </Row>
            );
          })}
        </div>
        <p className="mt-3 text-xs">
          <b>Diamonds at sea:</b> a voyage&apos;s Diamonds are its ship&apos;s share by power of every ship at sea. Your ships at sea: {fleetPowerAtSea(s).toFixed(1)} of {totalPowerAtSea(s).toFixed(1)} power. They depend on everyone&apos;s ships — nothing is promised.
          <span className="opacity-80"> The pool and the other players&apos; ships are modelled.</span>
        </p>
        <p className="mt-3 inline-flex items-center gap-1 text-xs">
          <Icon name="swords" scale={1} /> {readySoldiers(s)} soldiers ready to sail · {crewAtSea(s)} at sea · {woundedCount(s)} wounded
        </p>
        <p className="mt-3 text-xs opacity-80">Hazards can take part of a voyage&apos;s Gold and Wood. Gold earned at sea stays in the game.</p>
      </Section>
    </>
  );
}

export function VaultPanel({ game }: { game: IslandGame }) {
  const s = game.state;
  const slots = CFG.effects.relicSlotsByVaultLevel[s.buildings.vault - 1] ?? 6;
  const stores: [ResourceId, number][] = [
    ["wood", matCap(s)],
    ["food", foodCap(s)],
  ];
  const finds = s.log.filter((l) => l.kind === "voyage" || l.kind === "hazard").slice(0, 6);
  // building the Vault comes first; once it stands, its upgrade is at the bottom
  const vault = (
    <Section title={s.buildings.vault < 1 ? "Build the Treasure Vault" : "Upgrade the Vault"}>
      {s.buildings.vault < 1 ? <p className="mb-2 text-xs">Until it stands, the harbour master&apos;s strongbox keeps your Gold (as much as a level 1 Vault).</p> : null}
      <UpgradeBlock game={game} building="vault" effect={`Holds up to ${fmt(CFG.effects.goldCapacityByVaultLevel[s.buildings.vault] ?? goldCap(s))} Gold and ${CFG.effects.relicSlotsByVaultLevel[s.buildings.vault] ?? slots} relics.`} />
    </Section>
  );
  return (
    <>
      {s.buildings.vault < 1 ? vault : null}
      <Section title="Treasure">
        <Row>
          <div className="flex items-center gap-2">
            <ResourceIcon id="gold" />
            <p className="g-num text-lg">
              {fmt(s.wallet.gold)} <span className="text-sm font-normal opacity-75">/ {fmt(goldCap(s))} Gold</span>
            </p>
          </div>
          <div className="mt-2">
            <Bar value={s.wallet.gold} max={goldCap(s)} tone="gold" label="Vault Gold capacity" />
          </div>
          <p className="mt-2 text-xs">
            Gold comes in from your Stellar account, one token for one Gold, to build, upgrade and buy ships. Voyages and battles pay Gold too, with Diamonds: that Gold is game Gold and stays in the game. Diamonds rank you on the weekly leaderboard.
          </p>
          <VaultGold game={game} />
          <div className="mt-3 grid grid-cols-2 gap-2">
            {stores.map(([k, cap]) => (
              <div key={k} className="g-slot flex flex-col items-center py-1 text-[#f8ecd2]">
                <ResourceIcon id={k} />
                <span className="g-num text-sm">{fmt(s.wallet[k])}</span>
                <span className="text-[10px] opacity-70">/ {fmt(cap)}</span>
              </div>
            ))}
          </div>
        </Row>
      </Section>
      <Section title={`Relic shelves · ${s.relics.length} / ${slots}`}>
        <div className="grid grid-cols-6 gap-1">
          {Array.from({ length: slots }, (_, i) => {
            const r = s.relics[i];
            return (
              <div key={i} className="g-slot grid aspect-square place-items-center" title={r ? `${r.name} — found by ${r.ship}` : "Empty shelf"}>
                {r ? <Icon name="relic" label={r.name} /> : null}
              </div>
            );
          })}
        </div>
        {s.relics[0] ? <p className="mt-1 text-xs">Latest: {s.relics[0].name}, found by {s.relics[0].ship}.</p> : <p className="mt-1 text-xs">Relics turn up on voyages — rarely on the coast, often on long ones.</p>}
      </Section>
      {finds.length ? (
        <Section title="Captain's log">
          <ul className="grid gap-1 text-xs">
            {finds.map((l, i) => (
              <li key={`${l.at}-${i}`}>{l.text}</li>
            ))}
          </ul>
        </Section>
      ) : null}
      {s.buildings.vault >= 1 ? vault : null}
      <MoveRow game={game} id="vault" />
    </>
  );
}

export function PlotPanel({ building }: { building: BuildingId }) {
  const b = CFG.buildings[building];
  return (
    <Section title="Building plot">
      <Row>
        <p className="g-pixel font-semibold">{b.name}</p>
        <p className="mt-1 text-sm">{b.role}</p>
        <p className="mt-2 inline-flex items-center gap-2 text-sm">
          <Icon name="lock" scale={1} /> Arrives in a later update of the game.
        </p>
      </Row>
    </Section>
  );
}
