"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * The way into the Sea Battle: the battle's own Map button — a rolled treasure map with an island, a
 * dotted course and an X — beside the Build button and as big as it, instead of a small swords button by the zoom.
 */
export function SeaBattleButton({ hint = false }: { hint?: boolean }) {
  return (
    <Link
      href="/battle"
      aria-label="Sea Battle"
      title="Sea Battle"
      className="group relative flex size-[90px] shrink-0 flex-col items-center justify-center transition-transform hover:-translate-y-0.5 hover:scale-105 active:translate-y-0 md:size-[108px]"
    >
      <svg viewBox="0 0 64 52" className="w-full drop-shadow-[0_3px_4px_rgb(0_0_0/0.7)]" aria-hidden="true">
        <path d="M8 8 Q20 4 32 8 T56 8 L56 44 Q44 48 32 44 T8 44 Z" fill="#e6d3a2" stroke="#6b4a2a" strokeWidth="1.6" />
        <path d="M8 8 Q20 4 32 8 T56 8 L56 44 Q44 48 32 44 T8 44 Z" fill="none" stroke="#b89a5e" strokeWidth="0.8" transform="translate(0 2)" opacity="0.5" />
        <rect x="3" y="5" width="7" height="42" rx="3.5" fill="#c9a96a" stroke="#6b4a2a" strokeWidth="1.4" />
        <rect x="54" y="5" width="7" height="42" rx="3.5" fill="#c9a96a" stroke="#6b4a2a" strokeWidth="1.4" />
        <path d="M17 17 q5 -5 11 -1 q4 4 -1 8 q-6 3 -10 -2 Z" fill="#9db06a" stroke="#5a6a30" strokeWidth="1" />
        <path d="M26 24 q6 6 13 3 t8 6" fill="none" stroke="#8a2a20" strokeWidth="1.6" strokeDasharray="2.5 2" />
        <path d="M44 31 l5 5 m0 -5 l-5 5" stroke="#8a2a20" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M44 14 l0 7 m-3.5 -3.5 l7 0" stroke="#6b4a2a" strokeWidth="1.2" />
      </svg>
      <span className="g-pixel mt-0.5 text-lg leading-none text-[#f8ecd2] drop-shadow-[0_2px_2px_rgb(0_0_0/0.85)]">Battle</span>
      {/* the guide's step for the Sea Battle points here */}
      {hint ? (
        <>
          <span className="g-guide-ring rounded-2xl" aria-hidden />
          <span className="g-guide-arrow" aria-hidden>
            <span className="g-guide-arrow-tag">Tap here</span>
            <svg viewBox="0 0 28 30" className="h-8 w-8">
              <path d="M9 2 h10 v13 h7 L14 28 L2 15 h7 Z" fill="#ffd84d" stroke="#8a5a12" strokeWidth="2" strokeLinejoin="round" />
            </svg>
          </span>
        </>
      ) : null}
    </Link>
  );
}

/**
 * The island's warning that a port the captain holds is under attack ("when they attack, a notice that
 * the port is under attack"): a red banner naming it, with the way to the Sea Battle to defend it. Checked every 20 s.
 */
export function HarbourAlert() {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    // (the sea's map is loaded only once the captain holds a port: the island screen stays light)
    const read = () => {
      let raw: string | null = null;
      try {
        raw = localStorage.getItem("woc-harbours-held-v2");
      } catch {
        raw = null;
      }
      if (!raw || raw === "{}") return setNames([]);
      void import("@/game/battle/sites").then((m) => setNames(m.portsUnderAttack(Date.now()).map((s) => s.name)));
    };
    read();
    const id = window.setInterval(read, 20_000);
    return () => window.clearInterval(id);
  }, []);
  if (!names.length) return null;
  return (
    <Link
      href="/battle"
      className="absolute left-1/2 top-[4.4rem] z-30 flex -translate-x-1/2 animate-pulse items-center gap-2 rounded-lg border-2 border-[#f0c96b] bg-[#7a1410]/95 px-4 py-2 text-sm font-semibold text-[#fff1d6] shadow-[0_6px_18px_rgb(0_0_0/0.45)] hover:bg-[#8e1a14] md:top-[4.8rem]"
    >
      <span aria-hidden>⚔</span>
      {names.length === 1 ? `${names[0]} is under attack! Sail out and defend it` : `${names.join(", ")} are under attack! Sail out and defend them`}
      <span aria-hidden>→</span>
    </Link>
  );
}
