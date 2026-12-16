"use client";

import { useEffect, useRef, useState } from "react";
import type { IslandView } from "@/components/game/island-scene";
import type { Island3DApi } from "@/components/game3d/scene";

/** Three.js r170 needs WebGL2; older browsers fall back to the 2D (Phaser) island. */
export function supportsWebGL2() {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

/**
 * Lazy-loads the 3D island (only on game routes) and keeps it in sync with React. Calls `onFallback` when WebGL2 is
 * missing or the scene fails to start, so the shell can switch to the 2D renderer.
 */
export function Island3DCanvas({
  view,
  reducedMotion,
  onSelect,
  onCell,
  onReady,
  onFallback,
  zoomRef,
}: {
  view: IslandView;
  reducedMotion: boolean;
  onSelect: (target: string | null) => void;
  /** Placement mode: the grid cell under the pointer (`tap`: clicked or tapped). */
  onCell: (c: number, r: number, tap: boolean) => void;
  onReady: () => void;
  onFallback: () => void;
  zoomRef: React.RefObject<((dir: 1 | -1) => void) | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<Island3DApi | null>(null);
  const select = useRef(onSelect);
  const cell = useRef(onCell);
  const ready = useRef(onReady);
  const fallback = useRef(onFallback);
  useEffect(() => {
    select.current = onSelect;
    cell.current = onCell;
    ready.current = onReady;
    fallback.current = onFallback;
  }, [onSelect, onCell, onReady, onFallback]);

  useEffect(() => {
    let cancelled = false;
    let local: Island3DApi | null = null;
    if (!supportsWebGL2()) {
      fallback.current();
      return;
    }
    import("@/components/game3d/scene")
      .then(({ mountIsland3D }) => {
        if (cancelled || !host.current) return;
        try {
          local = mountIsland3D(host.current, { mode: "game", reducedMotion, onSelect: (t) => select.current(t), onCell: (c, r, tap) => cell.current(c, r, tap), onReady: () => ready.current() });
          setApi(local);
        } catch (err) {
          console.warn("[island3d] falling back to the 2D island", err);
          fallback.current();
        }
      })
      .catch((err: unknown) => {
        console.warn("[island3d] could not load the 3D island", err);
        if (!cancelled) fallback.current();
      });
    return () => {
      cancelled = true;
      local?.dispose();
      setApi(null);
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (api) api.setView(view);
  }, [api, view]);

  useEffect(() => {
    zoomRef.current = api ? (d) => api.zoomStep(d) : null;
  }, [api, zoomRef]);

  // the countdown over a building going up: React draws it, the scene keeps it over the scaffold
  const tag = useRef<HTMLDivElement>(null);
  useEffect(() => {
    api?.setTag(tag.current);
    return () => api?.setTag(null);
  }, [api]);

  return (
    <div className="absolute inset-0" data-renderer="3d" role="application" aria-label="Your island. Drag to look around, scroll or use + and − to zoom, right-drag to turn, click a building or ship to open it.">
      <div ref={host} tabIndex={0} className="absolute inset-0 outline-none" />
      <div ref={tag} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-[1]" style={{ visibility: "hidden" }}>
        <ConstructionTag construction={view.construction} />
      </div>
    </div>
  );
}

/** Time left the way Clash of Clans shows it: 14s, 4m 12s, 1h 20m, 2d 3h. */
function countdown(ms: number) {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

/** The time left and a progress bar over a building under construction. */
function ConstructionTag({ construction }: { construction: IslandView["construction"] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!construction) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [construction]);
  if (!construction) return null;
  // (the clock may be from before this construction began until the next tick)
  const at = Math.max(now, construction.startedAt);
  if (construction.endsAt <= at) return null;
  const done = (at - construction.startedAt) / Math.max(1, construction.endsAt - construction.startedAt);
  return (
    <div className="g-build-tag" data-testid="construction-countdown">
      <span>{countdown(construction.endsAt - at)}</span>
      <span className="g-build-tag-bar">
        <span style={{ width: `${Math.min(100, Math.max(0, done * 100)).toFixed(1)}%` }} />
      </span>
    </div>
  );
}
