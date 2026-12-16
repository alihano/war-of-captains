"use client";

import { useEffect, useRef, useState } from "react";
import type { GameManifest } from "@/components/game/manifest";
import type { IslandSceneApi, IslandView } from "@/components/game/island-scene";

/**
 * Lazy-loads Phaser (only on game routes) and keeps the island scene in sync with React. The drawing buffer is
 * sized in device pixels (≤ 2×) so pixel art stays crisp at integer zoom.
 */
export function IslandCanvas({
  manifest,
  view,
  reducedMotion,
  onSelect,
  onReady,
  zoomRef,
}: {
  manifest: GameManifest;
  view: IslandView;
  reducedMotion: boolean;
  onSelect: (target: string | null) => void;
  onReady: () => void;
  zoomRef: React.RefObject<((dir: 1 | -1) => void) | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [api, setApi] = useState<IslandSceneApi | null>(null);
  const [failed, setFailed] = useState(false);
  const select = useRef(onSelect);
  const ready = useRef(onReady);
  useEffect(() => {
    select.current = onSelect;
    ready.current = onReady;
  }, [onSelect, onReady]);

  useEffect(() => {
    let game: { destroy(removeCanvas: boolean): void } | null = null;
    let cancelled = false;
    (async () => {
      try {
        const [{ createIslandGame }, mod] = await Promise.all([import("@/components/game/island-scene"), import("phaser")]);
        if (cancelled || !host.current) return;
        const Phaser = ((mod as unknown as { default?: unknown }).default ?? mod) as Parameters<typeof createIslandGame>[0];
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const rect = host.current.getBoundingClientRect();
        game = createIslandGame(Phaser, host.current, {
          width: Math.max(320, Math.round(rect.width * dpr)),
          height: Math.max(240, Math.round(rect.height * dpr)),
          dpr,
          manifest,
          reducedMotion,
          onReady: (a) => {
            if (cancelled) return;
            setApi(a);
            ready.current();
          },
          onSelect: (t) => select.current(t),
          onError: (err) => {
            console.error("[island] asset failed", err);
            if (!cancelled) setFailed(true);
          },
        });
      } catch (err) {
        console.error("[island] failed to start renderer", err);
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      game?.destroy(true);
      setApi(null);
    };
  }, [manifest, reducedMotion]);

  useEffect(() => {
    if (api) api.setView(view);
  }, [api, view]);

  useEffect(() => {
    zoomRef.current = api ? (d) => api.zoomStep(d) : null;
  }, [api, zoomRef]);

  useEffect(() => {
    const el = host.current;
    if (!api || !el) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) api.resize(Math.round(width * dpr), Math.round(height * dpr));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [api]);

  return (
    <div className="absolute inset-0" data-renderer="2d" role="application" aria-label="Your island. Drag to look around, scroll or use + and − to zoom, click a building or ship to open it.">
      <div ref={host} tabIndex={0} className="absolute inset-0 outline-none [&_canvas]:!h-full [&_canvas]:!w-full" />
      {failed ? (
        <p className="absolute inset-0 grid place-items-center bg-[#0b4f69] px-6 text-center text-sm">
          The island view couldn&apos;t start in this browser (WebGL or canvas unavailable). The panels still work.
        </p>
      ) : null}
    </div>
  );
}
