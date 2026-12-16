"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Voyage } from "@/components/home/voyage/director";
import { storyPosition } from "@/components/home/voyage/story";

const MOTION_KEY = "woc-motion";
const motionListeners = new Set<() => void>();

function readMotionOff() {
  try {
    return window.localStorage.getItem(MOTION_KEY) === "off";
  } catch {
    return false;
  }
}

function setMotionOff(off: boolean) {
  try {
    if (off) window.localStorage.setItem(MOTION_KEY, "off");
    else window.localStorage.removeItem(MOTION_KEY);
  } catch {
    // storage blocked: the choice lasts until the page is left
  }
  for (const l of motionListeners) l();
}

/** The visitor's "pause motion" choice, remembered on this device. */
function useMotionOff() {
  return useSyncExternalStore(
    (cb) => {
      motionListeners.add(cb);
      return () => motionListeners.delete(cb);
    },
    readMotionOff,
    () => false,
  );
}

/**
 * Whether this device should get the live 3D island: WebGL2, no "reduce motion" or data-saver setting, enough memory;
 * automated browsers (tests) keep the poster unless the page is opened with ?3d.
 */
function wants3D(search: URLSearchParams) {
  if (search.has("3d")) return true;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.webdriver || nav.connection?.saveData || (nav.deviceMemory !== undefined && nav.deviceMemory <= 2)) return false;
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

/**
 * The live 3D island behind #home (see director.ts), over the poster the server rendered. It loads after the page is
 * up, fades in once the scene has settled, pauses while #home is off screen, and offers a pause button.
 */
export function IslandStage() {
  const host = useRef<HTMLDivElement>(null);
  const voyage = useRef<Voyage | null>(null);
  const [live, setLive] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const motionOff = useMotionOff();
  const paused = motionOff || !onScreen;

  useEffect(() => {
    const el = host.current;
    // the 3D story (after the key-art hero): its chapters drive the camera, and the island runs only while it is on screen
    const home = el?.closest<HTMLElement>("[data-voyage]");
    if (!el || !home) return;
    const search = new URLSearchParams(window.location.search);
    if (!wants3D(search)) return;
    const chapters = Array.from(home.querySelectorAll<HTMLElement>("[data-chapter]"));
    const row = home.querySelector<HTMLElement>("[data-story-row]");
    let cancelled = false;
    let reveal = 0;
    const start = () =>
      import("@/components/home/voyage/director")
        .then(({ startVoyage }) => {
          if (cancelled) return;
          voyage.current = startVoyage(el, {
            story: () => storyPosition(chapters, row),
            still: search.has("still"),
            // the lights blend into the first shot's time of day: show the island once it has settled
            onReady: () => (reveal = window.setTimeout(() => setLive(true), 1400)),
          });
          if (readMotionOff()) voyage.current.setPaused(true);
        })
        .catch((err: unknown) => console.warn("[home] the 3D island could not start", err));
    // after the page has loaded, so the island never competes with the first paint
    let idle = 0;
    const later = () => (idle = window.setTimeout(start, 200));
    if (document.readyState === "complete") later();
    else window.addEventListener("load", later, { once: true });

    const io = new IntersectionObserver(([entry]) => setOnScreen(Boolean(entry?.isIntersecting)), { rootMargin: "0px" });
    io.observe(home);
    return () => {
      cancelled = true;
      window.clearTimeout(idle);
      window.clearTimeout(reveal);
      window.removeEventListener("load", later);
      io.disconnect();
      voyage.current?.dispose();
      voyage.current = null;
    };
  }, []);

  useEffect(() => {
    voyage.current?.setPaused(paused);
  }, [paused, live]);

  return (
    <>
      <div
        ref={host}
        aria-hidden="true"
        data-stage=""
        data-live={live || undefined}
        // the page scrolls over the island: wheel and touch must reach the page, not the canvas
        className="pointer-events-none absolute inset-0 opacity-0 transition-[opacity,filter] duration-[1200ms] ease-out data-[live]:opacity-100"
      />
      {/* in <body>: the sticky stage is a stacking context of its own, under the story that scrolls over it */}
      {live && onScreen
        ? createPortal(
            <button
              type="button"
              onClick={() => setMotionOff(!motionOff)}
              aria-pressed={motionOff}
              className="fixed bottom-4 right-4 z-40 rounded-full border border-gold/40 bg-abyss/85 px-3.5 py-2 text-xs font-semibold text-cream transition-colors hover:border-gold hover:text-gold-bright sm:bottom-6 sm:right-6"
            >
              {motionOff ? "Play motion" : "Pause motion"}
            </button>,
            document.body,
          )
        : null}
    </>
  );
}
