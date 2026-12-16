"use client";

import dynamic from "next/dynamic";

/** The game runs client-only (canvas, browser storage); this keeps it out of server rendering. */
const GameShell = dynamic(() => import("@/components/game/game-shell").then((m) => m.GameShell), {
  ssr: false,
  loading: () => (
    <div className="g-root grid place-items-center">
      <div className="g-wood px-8 py-6 text-center">
        <p className="g-pixel text-2xl font-bold text-[#f0c96b]">WAR OF CAPTAINS</p>
        <p className="mt-2 text-sm">Raising the sails…</p>
      </div>
    </div>
  ),
});

export function GameRoot() {
  return <GameShell />;
}
