"use client";

import { useEffect, useRef } from "react";
import { rowIsPinned, storyPosition } from "@/components/home/voyage/story";

/**
 * The chapter cards side by side, pinned to the bottom of the screen on wide screens (xl) while the camera visits each
 * card's shot (see story.ts). The card whose shot is on screen stays bright; the others dim. Smaller screens stack the
 * chapters one under another and nothing dims.
 */
export function StoryRow({ className, children }: { className?: string; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = row.current;
    const home = el?.closest<HTMLElement>("[data-voyage]");
    if (!el || !home) return;
    const chapters = Array.from(home.querySelectorAll<HTMLElement>("[data-chapter]"));
    const cards = chapters.filter((c) => el.contains(c));
    const first = chapters.indexOf(cards[0]!);
    const last = chapters.indexOf(cards[cards.length - 1]!);
    let raf = 0;
    const update = () => {
      raf = 0;
      const pinned = rowIsPinned(chapters, el);
      // (before and after the row's stretch, the nearest card stays bright)
      const active = Math.min(last, Math.max(first, Math.round(storyPosition(chapters, el))));
      for (const c of cards) c.toggleAttribute("data-dim", pinned && chapters.indexOf(c) !== active);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <div ref={row} data-story-row="" className={className}>
      {children}
    </div>
  );
}
