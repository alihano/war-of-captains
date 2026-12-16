"use client";

/**
 * The Sea Chart: an old parchment chart of the waters
 * round War of Captains, with rhumb lines from two compass roses, inked coastlines and named places. Enemy ships cruise near
 * their haunts; tapping one picks that battle (the Sea Battle's start screen then sets sail against it). The harder
 * enemies come out once the captain has won a few battles. The islands and names are our own (a made-up sea), drawn in
 * code; the 3D open sea is the same geography (`@/game/battle/sea-map`). In the open sea the chart is the captain's map:
 * `live` puts his ship, the ships about and the missions' ships on it.
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ENCOUNTER_IDS, ENCOUNTERS, encounterLocked, type EncounterId } from "@/game/battle/rules";
import { ALL_ISLES, CHAINS, CHART_H as H, CHART_ISLE, CHART_W as W, geo, greatLandHeight, HAUNT, HOME, HOME_R, ISLE_SHAPES, LAND_FIELDS, landCoast, landDistance, rnd, SCALE, toChart, toWorld } from "@/game/battle/sea-map";
import { MISSIONS, type MissionKind, type NpcType } from "@/game/battle/world";
import type { LordId } from "@/game/battle/lords";
import { harbourSites, heldStatus, loadHeld } from "@/game/battle/sites";

/** The captain's map in the open sea: where he is, the ships about, the missions' ships and their ports. */
export interface ChartLive {
  at: { x: number; z: number; heading: number };
  ships: { id: number; x: number; z: number; heading: number; type: NpcType; engaged: boolean; struck: boolean; sinking: boolean; mission: MissionKind | null; lord?: LordId }[];
  /** The lord of the Black Tide out now (world position), with her name and title. */
  lord?: { name: string; title: string; x: number; z: number } | null;
  missions: { id: number; kind: MissionKind; x: number; z: number; status: "open" | "struck" | "done" | "failed"; to: { x: number; z: number; name: string } }[];
  /** The course the ship is sailing by herself, if any. */
  course: { label: string; x: number; z: number } | null;
}

/** A tap on the live chart, in chart units. */
/** A tap on the chart, in chart units; `site`: a harbour's button was tapped. */
export type ChartPick = { x: number; y: number; site?: string };

/** A ragged island outline: a circle with harmonics at every scale, smoothed into curves. */
export function islePath(cx: number, cy: number, r: number, seed: number, stretch = 1.35) {
  const R = rnd(seed);
  const n = 72;
  // a coast is rough at every scale: a couple of broad bays and capes, then smaller and smaller wiggles
  const harm = [2, 3, 4, 5, 7, 9, 12, 16].map((k) => ({ a: (0.1 + R() * 0.16) / Math.pow(k / 2, 1.05), p: R() * Math.PI * 2, k }));
  const rot = R() * Math.PI;
  const pts = Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    let k = 1;
    for (const h of harm) k += h.a * Math.sin(t * h.k + h.p);
    k += (R() - 0.5) * 0.05;
    const x = Math.cos(t) * r * k * stretch;
    const y = Math.sin(t) * r * k;
    return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)] as const;
  });
  let d = `M${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % n]!;
    const p3 = pts[(i + 2) % n]!;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0]!.toFixed(1)} ${c1[1]!.toFixed(1)} ${c2[0]!.toFixed(1)} ${c2[1]!.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d + "Z";
}

/** One compass rose: 16 rhumb lines across the chart, and the points of the compass round it. */
function Rose({ x, y, letters }: { x: number; y: number; letters?: boolean }) {
  const pts = ["E", "", "NE", "", "N", "", "NW", "", "W", "", "SW", "", "S", "", "SE", ""];
  return (
    <g>
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        return <line key={i} x1={x} y1={y} x2={x + Math.cos(a) * 1400} y2={y - Math.sin(a) * 1400} stroke="#3d3528" strokeWidth={i % 4 === 0 ? 0.9 : 0.5} opacity={i % 4 === 0 ? 0.42 : 0.24} />;
      })}
      <circle cx={x} cy={y} r="22" fill="none" stroke="#3d3528" strokeWidth="0.8" opacity="0.5" />
      <circle cx={x} cy={y} r="3" fill="#3d3528" opacity="0.6" />
      {letters
        ? pts.map((p, i) =>
            p ? (
              <text key={p} x={x + Math.cos((i / 16) * Math.PI * 2) * 40} y={y - Math.sin((i / 16) * Math.PI * 2) * 40 + 4} textAnchor="middle" fontSize="11" fill="#2d271d" fontFamily="Georgia, serif">
                {p}
              </text>
            ) : null,
          )
        : null}
    </g>
  );
}

/** Open-water places written on the chart (real Caribbean names: banks, passages, the deep), with a small mark each. */
const SEA_MARKS: { x: number; y: number; name: string; mark: "bank" | "passage" | "wreck" }[] = [
  { at: geo(-69.75, 20.35), name: "Silver Bank", mark: "bank" as const },
  { at: geo(-74.1, 19.95), name: "Windward Passage", mark: "passage" as const },
  { at: geo(-67.95, 18.75), name: "Mona Passage", mark: "passage" as const },
  { at: geo(-78.6, 22.85), name: "Old Bahama Channel", mark: "passage" as const },
  { at: geo(-80.9, 24.05), name: "Florida Straits", mark: "passage" as const },
  { at: geo(-69.9, 20.0), name: "Spanish wreck", mark: "wreck" as const },
  { at: geo(-77.9, 16.55), name: "Galleon wreck", mark: "wreck" as const },
].map(({ at, name, mark }) => ({ x: at[0], y: at[1] + 6, name, mark }));

/** Big italic lettering over the waters, as on an old chart: the regions the navy keeps (the same names as the HUD). */
const WATERS: { x: number; y: number; rot: number; size: number; text: string }[] = [
  // the real seas
  { x: 110, y: 150, rot: -8, size: 34, text: "Gulf of Mexico" },
  { x: 560, y: 640, rot: -3, size: 40, text: "Caribbean Sea" },
  { x: 1000, y: 120, rot: 0, size: 32, text: "Atlantic Ocean" },
  // the waters the navy keeps (the HUD's names), smaller
  { x: 250, y: 400, rot: 0, size: 15, text: "The Shallows" },
  { x: 365, y: 318, rot: 0, size: 15, text: "Smugglers' Coves" },
  { x: 640, y: 515, rot: 0, size: 15, text: "The Wide Blue" },
  { x: 800, y: 80, rot: 0, size: 15, text: "The Storm Coast" },
  { x: 1030, y: 595, rot: 0, size: 15, text: "The Forgotten Isles" },
];

/** A little mark above a place's name: a town's flag, a navy fort's tower, a lighthouse, an anchorage. */
function PlaceIcon({ x, y, kind }: { x: number; y: number; kind: "town" | "fort" | "lighthouse" | "home" }) {
  // a town: a little cluster of red-roofed houses round a church
  if (kind === "town")
    return (
      <g transform={`translate(${x} ${y})`} stroke="#2d271d" strokeWidth="0.7" strokeLinejoin="round">
        <path d="M-8.5 6 V0.5 H-3.5 V6 Z" fill="#efe3c8" />
        <path d="M-9.3 0.8 L-6 -3 L-2.7 0.8 Z" fill="#a8322a" />
        <path d="M-2 6 V-3 H2 V6 Z" fill="#e8d6b0" />
        <path d="M-2.6 -2.8 L0 -9.5 L2.6 -2.8 Z" fill="#7a3a24" />
        <path d="M0 -9.5 V-11.5 M-0.9 -10.6 H0.9" strokeWidth="0.6" />
        <path d="M3 6 V1.5 H8.5 V6 Z" fill="#efe3c8" />
        <path d="M2.3 1.8 L5.75 -2 L9.2 1.8 Z" fill="#b04a2c" />
        <path d="M-6.6 6 V3.6 H-5.4 V6 M5.2 6 V4 H6.3 V6" fill="#5a3f28" strokeWidth="0.5" />
      </g>
    );
  if (kind === "fort")
    return (
      <g transform={`translate(${x} ${y})`}>
        <path d="M-5 6 V-3 H-3 V-5 H-1 V-3 H1 V-5 H3 V-3 H5 V6 Z" fill="#6d6a64" stroke="#2d271d" strokeWidth="0.8" />
        <path d="M0 -5 V-10 M0 -10 H5 V-7.5 H0" stroke="#2d271d" strokeWidth="0.7" fill="#2f5fa8" />
      </g>
    );
  if (kind === "lighthouse")
    return (
      <g transform={`translate(${x} ${y})`}>
        <path d="M-2.5 6 L-1.5 -4 H1.5 L2.5 6 Z" fill="#f3ead2" stroke="#2d271d" strokeWidth="0.8" />
        <path d="M-2 1 H2" stroke="#a8322a" strokeWidth="1.6" />
        <circle cx="0" cy="-5.5" r="1.8" fill="#f0c96b" stroke="#2d271d" strokeWidth="0.6" />
        <path d="M3 -7 L9 -9 M3 -5 L9 -4" stroke="#d9ad4a" strokeWidth="0.8" />
      </g>
    );
  // (the captain's own island: its pirate mark is drawn over everything else, see HomeMark)
  return null;
}

/**
 * The captain's harbours on the chart: a small Jolly Roger over each he holds, a pulsing red ring
 * round one under attack. (Every harbour's name plate is the button that sails there: see ChartLabels.) Held ports are
 * read from the browser every few seconds.
 */
function HarbourLayer() {
  const [held, setHeld] = useState<Record<string, "held" | "attacked">>({});
  const [t, setT] = useState(0);
  useEffect(() => {
    const read = () => {
      const m = loadHeld();
      const now = Date.now();
      setHeld(Object.fromEntries(Object.entries(m).map(([id, h]) => [id, heldStatus(h, now) === "attacked" ? "attacked" : "held"])));
    };
    read();
    const slow = window.setInterval(read, 3000);
    const t0 = performance.now();
    const fast = window.setInterval(() => setT((performance.now() - t0) / 1000), 150);
    return () => {
      window.clearInterval(slow);
      window.clearInterval(fast);
    };
  }, []);
  const sites = useMemo(() => harbourSites().map((s) => ({ s, at: toChart(s.fx, s.fz) })), []);
  return (
    <g>
      {sites.map(({ s, at }) => {
        const st = held[s.id];
        return (
          <g key={s.id} transform={`translate(${at.x} ${at.y})`}>
            {st === "attacked" ? <circle r={14 + 3 * Math.sin(t * 4)} fill="none" stroke="#c8322b" strokeWidth="2.4" opacity="0.9" pointerEvents="none" /> : null}
            {st ? (
              <g transform="translate(-2 -6) scale(0.8)" pointerEvents="none">
                <path d="M0 0 V-24" stroke="#2d271d" strokeWidth="1.4" strokeLinecap="round" />
                <path d="M0.6 -24 Q6 -26 11 -23.5 Q16 -21 21 -23 V-12 Q16 -10 11 -12.5 Q6 -15 0.6 -13 Z" fill="#141210" stroke="#2d271d" strokeWidth="0.6" />
                <g transform="translate(10.8 -18.2)">
                  <path d="M-4.2 -0.6 L4.2 4.4 M4.2 -0.6 L-4.2 4.4" stroke="#f3ead2" strokeWidth="1.25" strokeLinecap="round" />
                  <circle cx="0" cy="-1.2" r="2.9" fill="#f3ead2" />
                  <circle cx="-1.05" cy="-1.4" r="0.8" fill="#141210" />
                  <circle cx="1.05" cy="-1.4" r="0.8" fill="#141210" />
                </g>
              </g>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

/**
 * The captain's own island ("put a pirate mark on it — the Jolly Roger's mark, not a yellow badge,
 * and it needn't cover the island"): a black flag with a white skull and crossbones on a staff planted at its edge.
 */
function HomeMark({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none">
      <path d="M0 0 V-24" stroke="#2d271d" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M0.6 -24 Q6 -26 11 -23.5 Q16 -21 21 -23 V-12 Q16 -10 11 -12.5 Q6 -15 0.6 -13 Z" fill="#141210" stroke="#2d271d" strokeWidth="0.6" />
      <g transform="translate(10.8 -18.2)">
        <path d="M-4.2 -0.6 L4.2 4.4 M4.2 -0.6 L-4.2 4.4" stroke="#f3ead2" strokeWidth="1.25" strokeLinecap="round" />
        <circle cx="0" cy="-1.2" r="2.9" fill="#f3ead2" />
        <rect x="-1.6" y="0.9" width="3.2" height="1.8" rx="0.5" fill="#f3ead2" />
        <circle cx="-1.05" cy="-1.4" r="0.8" fill="#141210" />
        <circle cx="1.05" cy="-1.4" r="0.8" fill="#141210" />
      </g>
    </g>
  );
}

const SUB: Record<"town" | "fort" | "lighthouse", string> = { town: "Town · Market", fort: "Navy fort", lighthouse: "Lighthouse" };

/** A name plate as on the reference chart: a dark translucent box, the name, and what is there under it. */
function NamePlate({ x, y, name, sub, bold, button }: { x: number; y: number; name: string; sub?: string; bold?: boolean; button?: boolean }) {
  const w = Math.max(name.length * (bold ? 6.6 : 5.6), (sub?.length ?? 0) * 4.6) + 12;
  const h = sub ? 24 : 14;
  return (
    <g className={button ? "chart-plate-btn" : undefined}>
      <rect x={x - w / 2} y={y} width={w} height={h} rx={button ? 3 : 1.5} fill="#33302a" opacity={button ? 0.86 : 0.74} stroke={button ? "#d7a640" : undefined} strokeWidth={button ? 1.1 : undefined} />
      <text x={x} y={y + 10} textAnchor="middle" fontSize={bold ? 11 : 9.5} fontWeight={bold ? 700 : 400} fill="#efe6cf" fontFamily="Georgia, serif">
        {name}
      </text>
      {sub ? (
        <text x={x} y={y + 20} textAnchor="middle" fontSize="7.5" fill="#d9cfb4" fontFamily="Georgia, serif">
          {sub}
        </text>
      ) : null}
    </g>
  );
}

/** The parchment, the sea's texture, the islands, the roses: everything that never moves (drawn once). */
const ChartBackdrop = memo(function ChartBackdrop() {
  const isles = useMemo(
    () => [
      { d: islePath(HOME.x, HOME.y, HOME_R, 2, 1.25), r: HOME_R, high: true },
      ...ALL_ISLES.map((i, k) => ({ d: islePath(i.x, i.y, i.r * CHART_ISLE, i.seed, i.stretch), r: i.r * CHART_ISLE, high: ISLE_SHAPES[k]!.kind !== "flat" })),
      // the great lands: the same ragged coast the 3D sea has
      ...LAND_FIELDS.map((f) => {
        const c = landCoast(f);
        return { d: "M" + c.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join("L") + "Z", r: 40, high: true };
      }),
    ],
    [],
  );
  /** Mountains on the great lands, drawn as an old chart draws them: little shaded peaks, bigger where the ground is higher. */
  const peaks = useMemo(() => {
    const out: { x: number; y: number; s: number }[] = [];
    const R = rnd(77);
    for (let y = -20; y < H + 40; y += 12)
      for (let x = -20; x < W + 40; x += 14) {
        const cx = x + (R() - 0.5) * 9;
        const cy = y + (R() - 0.5) * 7;
        const w = toWorld(cx, cy);
        if (LAND_FIELDS.every((f) => landDistance(f, w.x, w.z) < 700)) continue;
        const h = greatLandHeight(w.x, w.z);
        if (h < 120) continue;
        out.push({ x: cx, y: cy, s: Math.min(1.7, 0.55 + h / 450) });
      }
    return out;
  }, []);
  // the high ground inside an island (hills and mountains): a smaller, shifted outline of its own, shaded
  const relief = useMemo(
    () =>
      ALL_ISLES.map((i, k) => {
        const sh = ISLE_SHAPES[k]!;
        if (sh.kind === "flat" || i.r * CHART_ISLE < 3) return null;
        const r = i.r * CHART_ISLE;
        const ox = (sh.peakAt.x / SCALE) * 0.8;
        const oy = (sh.peakAt.z / SCALE) * 0.8;
        return { d1: islePath(i.x + ox, i.y + oy, r * (sh.kind === "mountain" ? 0.62 : 0.55), i.seed + 7, i.stretch), d2: sh.kind === "mountain" ? islePath(i.x + ox * 1.2, i.y + oy * 1.2, r * 0.3, i.seed + 13, i.stretch) : null };
      }),
    [],
  );
  return (
    <>
      <defs>
        <filter id="chart-grain" filterUnits="userSpaceOnUse" x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 0.24  0 0 0 0 0.2  0 0 0 0 0.14  0 0 0 0.55 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <filter id="chart-stain" filterUnits="userSpaceOnUse" x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h}>
          <feTurbulence type="fractalNoise" baseFrequency="0.008" numOctaves="3" seed="9" />
          <feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.25  0 0 0 0 0.16  0 0 0 0.35 0" />
        </filter>
        {/* the land's mottle: sun-faded vellum with darker weathering */}
        <filter id="chart-land" filterUnits="userSpaceOnUse" x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h}>
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="4" seed="21" />
          <feColorMatrix values="0 0 0 0 0.42  0 0 0 0 0.36  0 0 0 0 0.25  0 0 0 0.9 -0.32" />
        </filter>
        <filter id="chart-soft" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
        <clipPath id="chart-landclip">
          {isles.map((i, k) => (
            <path key={k} d={i.d} />
          ))}
        </clipPath>
      </defs>
      {/* the sea: an olive-brown parchment, its grain and stains (running past the frame, so no bare bands show) */}
      <rect x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h} fill="#ad9f7c" />
      <rect x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h} filter="url(#chart-stain)" />
      <rect x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h} fill="#ad9f7c" filter="url(#chart-grain)" opacity="0.6" />
      <Rose x={612} y={420} letters />
      <Rose x={200} y={120} />
      {/* the shallows round every coast, as an old chart shades them: bands paling in to the shore, a fine sounding line
          out at the edge of the bank (wider round a bigger island) */}
      {isles.map((i, k) => {
        const w = Math.min(22, 5 + i.r * 0.9);
        return (
          <g key={`s${k}`} strokeLinejoin="round" fill="none">
            <path d={i.d} stroke="#5d513b" strokeWidth={w * 2 + 1} opacity="0.18" />
            {[2, 1.7, 1.42, 1.16, 0.92, 0.7, 0.48, 0.28].map((k, j) => (
              <path key={k} d={i.d} stroke="#ddd2b1" strokeWidth={w * k} opacity={j === 0 ? 0.32 : 0.2} />
            ))}
          </g>
        );
      })}
      {/* the land */}
      {isles.map((i, k) => (
        <path key={`l${k}`} d={i.d} fill="#e7dcbf" />
      ))}
      <g clipPath="url(#chart-landclip)">
        <rect x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h} filter="url(#chart-land)" opacity="0.55" />
        {/* the high ground: hills shaded, the mountains' peaks darker */}
        {relief.map((r, k) =>
          r ? (
            <g key={`r${k}`} filter="url(#chart-soft)">
              <path d={r.d1} fill="#cdbd95" opacity="0.5" />
              {r.d2 ? <path d={r.d2} fill="#b29f78" opacity="0.45" /> : null}
            </g>
          ) : null,
        )}
        {/* the great lands' mountains */}
        {peaks.map((p, k) => (
          <g key={`p${k}`} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${p.s.toFixed(2)})`}>
            <path d="M-6 3 L0 -5 L6 3 Z" fill="#cdbd95" opacity="0.8" />
            <path d="M0 -5 L6 3 L1 3 Z" fill="#9c8a64" opacity="0.75" />
            <path d="M-6 3 L0 -5 L6 3" fill="none" stroke="#5a4c36" strokeWidth="0.7" strokeLinejoin="round" />
          </g>
        ))}
      </g>
      {isles.map((i, k) => (
        <path key={`c${k}`} d={i.d} fill="none" stroke="#4a3f2e" strokeWidth={i.r < 3 ? 0.7 : 1.1} strokeLinejoin="round" />
      ))}
      {/* the waters' names, and the open-water places */}
      {WATERS.map((w) => (
        <text key={w.text} x={w.x} y={w.y} fontSize={w.size} fill="#4a4030" opacity="0.5" fontFamily="Georgia, serif" fontStyle="italic" textAnchor="middle" transform={`rotate(${w.rot} ${w.x} ${w.y})`} letterSpacing="1">
          {w.text}
        </text>
      ))}
      {CHAINS.map((c) => (
        <text key={c.name} x={c.label.x} y={c.label.y} fontSize="12" fill="#3d3528" opacity="0.7" fontFamily="Georgia, serif" fontStyle="italic" textAnchor="middle" transform={`rotate(${c.label.rot} ${c.label.x} ${c.label.y})`}>
          {c.name}
        </text>
      ))}
      {/* the great lands: their names in big italic, their towns along the coast */}
      {LAND_FIELDS.map(({ land }) => (
        <text key={land.name} x={land.label.x} y={land.label.y} fontSize={land.label.size} fill="#3d3528" opacity="0.62" fontFamily="Georgia, serif" fontStyle="italic" textAnchor="middle" transform={`rotate(${land.label.rot} ${land.label.x} ${land.label.y})`} letterSpacing="1.5">
          {land.name}
        </text>
      ))}
    </>
  );
});

/**
 * The backdrop as one image (with the map open the game froze, and the strain on the graphics took
 * the 3D sea down with it). The vector backdrop — thousands of coast points, shallows drawn in bands, texture filters,
 * hundreds of peaks — is drawn once into a hidden svg, turned into a picture and shared by every chart; panning,
 * zooming and the moving ships then only move a picture. Until it is ready the charts show plain parchment.
 */
const RASTER = { x: -80, y: -80, w: W + 160, h: H + 160, scale: 2.4 };
let rasterUrl: string | null = null;
/** The decoded picture, kept so the browser keeps it decoded while charts come and go. */
let _rasterPic: HTMLImageElement | null = null;
let rasterBusy = false;
const rasterWaiters = new Set<(url: string) => void>();

/** Whether the chart's backdrop picture is ready (the Sea Battle holds its loading screen until it is). */
export const useChartReady = () => useBackdropRaster() !== null;

function useBackdropRaster() {
  const [url, setUrl] = useState(rasterUrl);
  useEffect(() => {
    if (url) return;
    const done = (u: string) => setUrl(u);
    rasterWaiters.add(done);
    return () => {
      rasterWaiters.delete(done);
    };
  }, [url]);
  return url;
}

/**
 * Draws the backdrop once, off screen, and hands the picture to the charts (renders nothing once it has). The Sea Battle
 * also mounts it while its loading screen shows (the chart opened as pale, empty parchment for a moment
 * while this ran), so the picture is ready by the time the chart opens.
 */
export function BackdropRasterizer() {
  const ref = useRef<SVGSVGElement>(null);
  const [done, setDone] = useState(rasterUrl !== null);
  useEffect(() => {
    if (rasterUrl || !ref.current) return;
    if (rasterBusy) {
      // another copy is drawing it: this one stops rendering its hidden svg once the picture is there
      const stop = () => setDone(true);
      rasterWaiters.add(stop);
      return () => {
        rasterWaiters.delete(stop);
      };
    }
    rasterBusy = true;
    // a copy without the hiding style (the picture would come out as hidden as the svg is)
    const copy = ref.current.cloneNode(true) as SVGSVGElement;
    copy.removeAttribute("style");
    const xml = new XMLSerializer().serializeToString(copy);
    const src = URL.createObjectURL(new Blob([xml], { type: "image/svg+xml" }));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = Math.round(RASTER.w * RASTER.scale);
      c.height = Math.round(RASTER.h * RASTER.scale);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(src);
      c.toBlob((b) => {
        if (!b) {
          rasterBusy = false;
          return;
        }
        const url = URL.createObjectURL(b);
        // decoded before the charts get it, so a chart shows it at once instead of blank parchment for a moment
        const pic = new Image();
        pic.src = url;
        const ready = () => {
          rasterBusy = false;
          rasterUrl = url;
          _rasterPic = pic;
          for (const w of rasterWaiters) w(url);
          rasterWaiters.clear();
          setDone(true);
        };
        pic.decode().then(ready, ready);
      }, "image/png");
    };
    img.onerror = () => {
      rasterBusy = false;
      URL.revokeObjectURL(src);
    };
    img.src = src;
  }, []);
  if (done) return null;
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={RASTER.w * RASTER.scale}
      height={RASTER.h * RASTER.scale}
      viewBox={`${RASTER.x} ${RASTER.y} ${RASTER.w} ${RASTER.h}`}
      style={{ position: "fixed", left: -100000, top: 0, visibility: "hidden", pointerEvents: "none" }}
      aria-hidden
    >
      <ChartBackdrop />
    </svg>
  );
}

/** One name on the chart: where it hangs (chart units), what it says, its mark, and how much it matters. */
interface ChartLabel {
  key: string;
  x: number;
  y: number;
  name: string;
  sub?: string;
  /** "plate": a name plate under its mark; "italic": small italics (a little island). */
  style: "plate" | "italic";
  icon?: "town" | "fort" | "lighthouse" | "home" | "bank" | "wreck" | "passage";
  /** Where the mark sits, if not just above the plate. */
  iconAt?: { x: number; y: number };
  bold?: boolean;
  /** Higher first: it keeps its place when names would overlap. */
  rank: number;
  /** A harbour that can be taken: its name plate is a button that sails there. */
  site?: string;
}

/** Every name on the chart, made once. */
let chartLabels: ChartLabel[] | null = null;
function allLabels(): ChartLabel[] {
  if (chartLabels) return chartLabels;
  const out: ChartLabel[] = [];
  out.push({ key: "home", x: HOME.x, y: HOME.y + HOME_R + 7, name: "War of Captains", sub: "Your island · Home port", style: "plate", icon: "home", iconAt: { x: HOME.x, y: HOME.y - 6 }, bold: true, rank: 100 });
  for (const { land } of LAND_FIELDS)
    for (const t of land.towns) out.push({ key: `t:${t.name}`, x: t.x, y: t.y + 4, name: t.name, sub: SUB[t.kind], style: "plate", icon: t.kind, iconAt: { x: t.x, y: t.y - 6 }, rank: t.kind === "fort" ? 80 : 70, site: `land:${t.name}` });
  ALL_ISLES.forEach((i, idx) => {
    if (!i.name) return;
    const r = i.r * CHART_ISLE;
    const y = i.y + r * 0.95 + 5;
    if (!i.port && r < 2.6) out.push({ key: `i:${i.name}`, x: i.x, y: y + 5, name: i.name, style: "italic", rank: 20 + r });
    else out.push({ key: `i:${i.name}`, x: i.x, y, name: i.name, sub: i.port ? SUB[i.port] : undefined, style: "plate", icon: i.port, iconAt: i.port ? { x: i.x, y: i.y - r * 0.2 } : undefined, rank: (i.port ? 72 : 40) + Math.min(20, r), site: i.port === "town" || i.port === "fort" ? `isle:${idx}` : undefined });
  });
  for (const m of SEA_MARKS) out.push({ key: `m:${m.name}`, x: m.x, y: m.y, name: m.name, style: "plate", icon: m.mark, iconAt: { x: m.x, y: m.y - 6 }, rank: 30 });
  chartLabels = out.sort((a, b) => b.rank - a.rank);
  return chartLabels;
}

/** A label's footprint in screen-sized chart units (its size at 1:1), for the overlap test. */
const footprint = (l: ChartLabel) => {
  if (l.style === "italic") {
    const w = l.name.length * 4.3 + 4;
    return { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - 7, y1: l.y + 3 };
  }
  const w = Math.max(l.name.length * (l.bold ? 6.6 : 5.6), (l.sub?.length ?? 0) * 4.6) + 12;
  const top = l.iconAt ? Math.min(l.y, l.iconAt.y - 9) : l.y;
  return { x0: l.x - w / 2, x1: l.x + w / 2, y0: top, y1: l.y + (l.sub ? 24 : 14) };
};

/**
 * The chart's names, drawn the same size on screen whatever the zoom (`k`: chart units a screen unit, against the full
 * chart's), each scaled about where it hangs; one that would overlap a more important one is left out until zooming in
 * makes room.
 */
function ChartLabels({ k, onSite }: { k: number; onSite?: (site: string, x: number, y: number) => void }) {
  const shown = useMemo(() => {
    const kept: { l: ChartLabel; box: ReturnType<typeof footprint> }[] = [];
    for (const l of allLabels()) {
      const f = footprint(l);
      // the box at this zoom: scaled about the label's anchor
      const box = { x0: l.x + (f.x0 - l.x) * k, x1: l.x + (f.x1 - l.x) * k, y0: l.y + (f.y0 - l.y) * k, y1: l.y + (f.y1 - l.y) * k };
      const pad = 2 * k;
      if (kept.some((o) => box.x0 < o.box.x1 + pad && box.x1 > o.box.x0 - pad && box.y0 < o.box.y1 + pad && box.y1 > o.box.y0 - pad)) continue;
      kept.push({ l, box });
    }
    return kept.map((x) => x.l);
  }, [k]);
  return (
    <g>
      {shown.map((l) => {
        const at = (x: number, y: number) => `translate(${x} ${y}) scale(${k.toFixed(4)}) translate(${-x} ${-y})`;
        return (
          <g key={l.key}>
            {l.icon && l.iconAt ? (
              <g transform={at(l.iconAt.x, l.iconAt.y)}>
                {l.icon === "bank" ? (
                  <path d={`M${l.iconAt.x - 6} ${l.iconAt.y} q3 -3 6 0 t6 0`} fill="none" stroke="#3d3528" strokeWidth="1" opacity="0.8" />
                ) : l.icon === "wreck" ? (
                  <path d={`M${l.iconAt.x - 5} ${l.iconAt.y} h10 l-2 3 h-6 Z M${l.iconAt.x} ${l.iconAt.y} v-6 M${l.iconAt.x - 3} ${l.iconAt.y - 4} l6 -2`} fill="#3d3528" stroke="#3d3528" strokeWidth="0.8" opacity="0.8" />
                ) : l.icon === "passage" ? (
                  <path d={`M${l.iconAt.x - 7} ${l.iconAt.y} h14 M${l.iconAt.x + 4} ${l.iconAt.y - 3} l3 3 l-3 3`} fill="none" stroke="#3d3528" strokeWidth="1" opacity="0.8" />
                ) : (
                  <PlaceIcon x={l.iconAt.x} y={l.iconAt.y} kind={l.icon} />
                )}
              </g>
            ) : null}
            <g
              transform={at(l.x, l.y)}
              {...(l.site && onSite
                ? {
                    role: "button",
                    "aria-label": `Sail to ${l.name}`,
                    style: { cursor: "pointer" },
                    onClick: (e: React.MouseEvent) => {
                      e.stopPropagation();
                      onSite(l.site!, l.x, l.y);
                    },
                  }
                : {})}
            >
              {l.style === "italic" ? (
                <text x={l.x} y={l.y} textAnchor="middle" fontSize="7.5" fontStyle="italic" fill="#2d271d" fontFamily="Georgia, serif" stroke="#c7b994" strokeWidth="2" paintOrder="stroke">
                  {l.name}
                </text>
              ) : (
                <NamePlate x={l.x} y={l.y} name={l.name} sub={l.sub} bold={l.bold} button={!!(l.site && onSite)} />
              )}
            </g>
          </g>
        );
      })}
    </g>
  );
}

/**
 * The backdrop as the charts draw it: the picture when it is ready, plain parchment until then. If the picture arrives
 * while the chart is open it fades in over the parchment instead of popping in.
 */
function ChartBase() {
  const url = useBackdropRaster();
  const [late] = useState(() => rasterUrl === null);
  return (
    <>
      <rect x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h} fill="#ad9f7c" />
      {url ? <image href={url} x={RASTER.x} y={RASTER.y} width={RASTER.w} height={RASTER.h} preserveAspectRatio="none" className={late ? "chart-fade-in" : undefined} /> : null}
    </>
  );
}

/**
 * A lord of the Black Tide on the chart: a skull in a blood-red ring, her name and title on a dark
 * red plate under it.
 */
function LordMark({ x, y, name, title }: { x: number; y: number; name: string; title: string }) {
  const w = Math.max(name.length * 6.4, title.length * 4.8) + 18;
  return (
    <g>
      <circle cx={x} cy={y} r="19" fill="none" stroke="#8a1010" strokeWidth="2.4" />
      <circle cx={x} cy={y} r="24" fill="none" stroke="#8a1010" strokeWidth="1" strokeDasharray="3 3" opacity="0.8" />
      <g transform={`translate(${x} ${y - 30})`}>
        <circle cx="0" cy="0" r="8.5" fill="#1a0a0a" stroke="#c9a24a" strokeWidth="1" />
        <path d="M-4 -1 a4 4 0 1 1 8 0 v2 h-1.5 v1.5 h-5 v-1.5 h-1.5 Z" fill="#f2ead8" />
        <circle cx="-1.7" cy="-1" r="1.1" fill="#1a0a0a" />
        <circle cx="1.7" cy="-1" r="1.1" fill="#1a0a0a" />
        <path d="M-6 5 L6 -5 M-6 -5 L6 5" stroke="#f2ead8" strokeWidth="1.2" opacity="0.9" />
      </g>
      <rect x={x - w / 2} y={y + 24} width={w} height="27" rx="3" fill="#4a0c0c" opacity="0.92" stroke="#c9a24a" strokeWidth="0.8" />
      <text x={x} y={y + 36} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#f3ead2" fontFamily="Georgia, serif">
        {name}
      </text>
      <text x={x} y={y + 47} textAnchor="middle" fontSize="7.5" fontStyle="italic" fill="#e8c9a0" fontFamily="Georgia, serif">
        {title}
      </text>
    </g>
  );
}

/** Hull and sail colours of each kind of ship on the chart. */
export const MARK_COLOURS: Record<NpcType | "player", { hull: string; sail: string }> = {
  player: { hull: "#3a2414", sail: "#c8322b" },
  navy: { hull: "#2f5fa8", sail: "#f7f3ea" },
  treasure: { hull: "#3a2560", sail: "#e8c25a" },
  packet: { hull: "#e6dcc6", sail: "#2f6b4a" },
  royal: { hull: "#14306e", sail: "#e8c25a" },
  // a lord of the Black Tide: a black hull under blood-red canvas
  lord: { hull: "#111", sail: "#b3121c" },
};

/** A small ship seen from above, bow along +x: the captain's (dark hull, Jolly Roger red), the navy's (blue, white) or a mission ship's. */
function ShipMark({ x, y, a, navy, big, type, small }: { x: number; y: number; a: number; navy?: boolean; big?: boolean; type?: NpcType | "player"; small?: boolean }) {
  const k = (big ? 1.5 : 1.2) * (small ? 0.6 : 1);
  const c = MARK_COLOURS[type ?? (navy ? "navy" : "player")];
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${((a * 180) / Math.PI).toFixed(1)}) scale(${k})`}>
      <path d="M-11 -4 L6 -4 L12 0 L6 4 L-11 4 Z" fill={c.hull} stroke="#1c120b" strokeWidth="1" />
      <path d="M-3 -7 L1 0 L-3 7" fill="none" stroke={c.sail} strokeWidth="2.2" />
      <path d="M-8 -6 L-6 0 L-8 6" fill="none" stroke={c.sail} strokeWidth="1.6" />
    </g>
  );
}

interface View {
  x: number;
  y: number;
  w: number;
  /** Its height (the box's shape; worked out by the pan-zoom). */
  h?: number;
}

/** The whole chart on a wide screen; on a narrow one, War of Captains and the near waters, big enough to read. */
const startView = (boxW: number, centre?: { x: number; y: number }): View =>
  boxW >= 640 ? { x: 0, y: 0, w: W } : centre ? { x: centre.x - 235, y: centre.y - 230, w: 470 } : { x: 170, y: 140, w: 470 };

/**
 * Drag to pan, wheel or pinch to zoom (the chart has to read on a phone). Returns the view, the handlers for the chart,
 * and whether the last press was a drag (then it isn't a tap on a ship).
 */
function usePanZoom(box: React.RefObject<HTMLDivElement | null>, boxWidth: () => number, centre?: { x: number; y: number }) {
  // (rendered in the browser only, so the window's width is there on the first render; at sea a phone opens on the captain)
  /** The box's height over its width: the view takes the same shape, so nothing past the chart shows beside it. */
  const [aspect, setAspect] = useState(H / W);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) setAspect(el.clientHeight / el.clientWidth);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  /**
   * Keeps the view on the chart: no wider or taller
   * than the chart itself, and panned no further than its edges.
   */
  const fitView = (v: View, k = aspect): View => {
    const maxW = Math.min(W, H / k);
    const w = Math.min(maxW, Math.max(200, v.w));
    const h = w * k;
    return { w, x: Math.min(W - w, Math.max(0, v.x)), y: Math.min(H - h, Math.max(0, v.y)) };
  };
  const [raw, setView] = useState<View>(() => startView(boxWidth(), centre));
  const view = fitView(raw);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0);
  const clamp = (v: View): View => fitView(v);
  /** Units of the chart per screen pixel. */
  const scale = () => view.w / Math.max(1, box.current?.clientWidth ?? 1);
  const zoomAt = (factor: number, cx: number, cy: number) => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const s = scale();
    const px = view.x + (cx - r.left) * s;
    const py = view.y + (cy - r.top) * s;
    const w = view.w * factor;
    setView(clamp({ w, x: px - (cx - r.left) * (w / Math.max(1, r.width)), y: py - (cy - r.top) * (w / Math.max(1, r.width)) }));
  };
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.current.size === 1) moved.current = 0;
    },
    onPointerMove: (e: React.PointerEvent) => {
      const prev = pts.current.get(e.pointerId);
      if (!prev) return;
      const next = { x: e.clientX, y: e.clientY };
      if (pts.current.size === 1) {
        const s = scale();
        moved.current += Math.abs(next.x - prev.x) + Math.abs(next.y - prev.y);
        if (moved.current > 6) setView((v) => clamp({ ...v, x: v.x - (next.x - prev.x) * s, y: v.y - (next.y - prev.y) * s }));
      } else if (pts.current.size === 2) {
        const [a, b] = [...pts.current.entries()];
        const other = a![0] === e.pointerId ? b![1] : a![1];
        const d0 = Math.hypot(prev.x - other.x, prev.y - other.y);
        const d1 = Math.hypot(next.x - other.x, next.y - other.y);
        if (d0 > 0 && d1 > 0) zoomAt(d0 / d1, (next.x + other.x) / 2, (next.y + other.y) / 2);
        moved.current = 99;
      }
      pts.current.set(e.pointerId, next);
    },
    onPointerUp: (e: React.PointerEvent) => void pts.current.delete(e.pointerId),
    onPointerCancel: (e: React.PointerEvent) => void pts.current.delete(e.pointerId),
    onWheel: (e: React.WheelEvent) => zoomAt(e.deltaY > 0 ? 1.12 : 0.89, e.clientX, e.clientY),
  };
  // the names' scale: chart units a screen pixel now, against the whole chart across this box at the start
  const px = box.current?.clientWidth ?? 0;
  const k = px > 0 ? clampK(view.w / px / (Math.min(W, H / aspect) / px)) : 1;
  return { view: { ...view, h: view.w * aspect }, handlers, dragged: () => moved.current > 6, k };
}

/** The names never grow past their size on the whole chart, nor shrink to nothing. */
const clampK = (k: number) => Math.min(1, Math.max(0.12, k));

/** Where an enemy is on its patrol at time t (seconds): a slow loop round its haunt, bow along its course. */
function patrolAt(id: EncounterId, t: number) {
  const h = HAUNT[id];
  const w = 0.0015 + ENCOUNTER_IDS.indexOf(id) * 0.0002;
  const ph = ENCOUNTER_IDS.indexOf(id) * 1.7;
  const u = t * w + ph;
  // ships keep off their own island: the loop runs round it, outside the coast
  const rx = h.patrol[0] + h.isle * 1.4;
  const ry = h.patrol[1] + h.isle * 1.05;
  return { x: h.x + Math.cos(u) * rx, y: h.y + Math.sin(u) * ry, a: Math.atan2(Math.cos(u) * ry, -Math.sin(u) * rx) };
}

/** Stars for an enemy's strength, ★ to ★★★★★. */
export const starsFor = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

export function SeaChart({ selected = null, onSelect, wins, className, boxWidth, live, onPick, lordLair }: { selected?: EncounterId | null; onSelect?: (id: EncounterId) => void; wins: number; className: string; boxWidth: () => number; live?: ChartLive; onPick?: (p: ChartPick) => void; lordLair?: { name: string; title: string; x: number; z: number } | null }) {
  const box = useRef<HTMLDivElement>(null);
  const { view, handlers, dragged, k } = usePanZoom(box, boxWidth, live ? toChart(live.at.x, live.at.z) : undefined);
  // the enemies cruise: a slow clock for their patrols
  const [t, setT] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    const id = window.setInterval(() => setT((performance.now() - t0) / 1000), 120);
    return () => window.clearInterval(id);
  }, []);
  const pick = (id: EncounterId) => {
    if (!dragged()) onSelect?.(id);
  };
  /** A tap on the chart (not a drag), in chart units, for the start screen's place card. */
  const tapChart = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onPick || dragged()) return;
    onPick(chartPoint(e, view));
  };
  if (live) return <LiveChart live={live} box={box} view={view} handlers={handlers} className={className} onPick={(p) => !dragged() && onPick?.(p)} k={k} />;
  const sel = selected ? patrolAt(selected, t) : null;
  return (
    <div ref={box} className={`touch-none select-none bg-[#b3a582] shadow-[inset_0_0_120px_rgb(42_32_18/0.55)] ${className}`} {...handlers}>
      <BackdropRasterizer />
      <svg onClick={tapChart} viewBox={`${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${(view.h ?? (view.w * H) / W).toFixed(1)}`} preserveAspectRatio="xMidYMid meet" className={`size-full ${onPick ? "cursor-crosshair" : ""}`} role="img" aria-label="Sea chart: tap an island or the sea to begin your voyage there (drag to look round, pinch or scroll to zoom)">
        <ChartBase />
        <ChartLabels k={k} onSite={onPick ? (site, x, y) => onPick({ x, y, site }) : undefined} />
        {lordLair ? <LordMark x={toChart(lordLair.x, lordLair.z).x} y={toChart(lordLair.x, lordLair.z).y} name={lordLair.name} title={lordLair.title} /> : null}
        {/* the course to the chosen enemy */}
        {sel ? <line x1={HOME.x} y1={HOME.y} x2={sel.x} y2={sel.y} stroke="#8a2a20" strokeWidth="2.4" strokeDasharray="8 6" opacity="0.9" /> : null}
        {/* the captain's ship, at War of Captains */}
        <ShipMark x={HOME.x + 40} y={HOME.y + 6} a={sel ? Math.atan2(sel.y - HOME.y, sel.x - HOME.x) : 0} big />
        <HomeMark x={HOME.x - HOME_R * 0.55} y={HOME.y - HOME_R * 0.35} />
        <HarbourLayer />
        {/* the enemies on patrol: tap one to fight it */}
        {ENCOUNTER_IDS.map((id) => {
          const e = ENCOUNTERS[id];
          const locked = encounterLocked(e, wins);
          const on = id === selected;
          const p = patrolAt(id, t);
          return (
            <g key={id} role="button" tabIndex={0} aria-label={`${e.name} at ${e.place}, ${e.stars} of 5 stars${locked ? `, comes out after ${e.winsNeeded} wins` : ""}`} aria-pressed={on} className="cursor-pointer" onClick={() => pick(id)} onKeyDown={(k) => (k.key === "Enter" || k.key === " ") && onSelect?.(id)} opacity={locked ? 0.55 : 1}>
              <circle cx={p.x} cy={p.y} r="30" fill="#000" opacity="0" />
              {on ? <circle cx={p.x} cy={p.y} r="20" fill="none" stroke="#8a2a20" strokeWidth="2" strokeDasharray="5 4" /> : null}
              {locked ? (
                // far off and unseen: only its sails on the horizon
                <text x={p.x} y={p.y + 5} textAnchor="middle" fontSize="16" fill="#4a4030" fontFamily="Georgia, serif">
                  ?
                </text>
              ) : (
                <ShipMark x={p.x} y={p.y} a={p.a} navy />
              )}
              <rect x={p.x - 66} y={p.y + 16} width="132" height="44" rx="3" fill={on ? "#5a2018" : "#3b372d"} opacity="0.88" />
              <text x={p.x} y={p.y + 29} textAnchor="middle" fontSize="11" fontWeight="700" fill="#f3ead2" fontFamily="Georgia, serif">
                {e.name}
              </text>
              <text x={p.x} y={p.y + 41} textAnchor="middle" fontSize="9" fill="#e4d8bb" fontFamily="Georgia, serif">
                {e.place}
              </text>
              <text x={p.x} y={p.y + 53} textAnchor="middle" fontSize="9" fill={locked ? "#f6b39c" : "#f0c96b"} fontFamily="Georgia, serif">
                {locked ? `Win ${e.winsNeeded} battle${e.winsNeeded > 1 ? "s" : ""} to meet` : `${starsFor(e.stars)} · patrols here`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Where a tap lands on the chart, in chart units (the drawing is fitted into the box, centred). */
function chartPoint(e: React.MouseEvent<SVGSVGElement>, view: View): ChartPick {
  const r = e.currentTarget.getBoundingClientRect();
  const vw = view.w;
  const vh = view.h ?? (view.w * H) / W;
  const k = Math.min(r.width / vw, r.height / vh);
  const ox = (r.width - vw * k) / 2;
  const oy = (r.height - vh * k) / 2;
  return { x: view.x + (e.clientX - r.left - ox) / k, y: view.y + (e.clientY - r.top - oy) / k };
}

/** Heading frame (0 east, turning to port raises it) to the chart's angle (y down). */
const chartAngle = (h: number) => -h;

/** The captain's map at sea: his ship, the ships about (red ring: coming for him), the missions' ships and their ports. */
function LiveChart({ live, box, view, handlers, className, onPick, k }: { live: ChartLive; box: React.RefObject<HTMLDivElement | null>; view: View; handlers: Record<string, unknown>; className: string; onPick: (p: ChartPick) => void; k: number }) {
  const me = toChart(live.at.x, live.at.z);
  const dest = live.course ? toChart(live.course.x, live.course.z) : null;
  const pick = (e: React.MouseEvent<SVGSVGElement>) => onPick(chartPoint(e, view));
  return (
    <div ref={box} className={`touch-none select-none bg-[#b3a582] shadow-[inset_0_0_120px_rgb(42_32_18/0.55)] ${className}`} {...handlers}>
      <BackdropRasterizer />
      <svg onClick={pick} viewBox={`${view.x.toFixed(1)} ${view.y.toFixed(1)} ${view.w.toFixed(1)} ${(view.h ?? (view.w * H) / W).toFixed(1)}`} preserveAspectRatio="xMidYMid meet" className="size-full cursor-crosshair" role="img" aria-label="The Corsair Sea: your ship, the ships about and the missions. Tap a mission, an island or the sea to set a course (drag to look round, pinch or scroll to zoom)">
        <ChartBase />
        <ChartLabels k={k} onSite={onPick ? (site, x, y) => onPick({ x, y, site }) : undefined} />
        {/* the course the ship is sailing by herself */}
        {dest ? (
          <g>
            <line x1={me.x} y1={me.y} x2={dest.x} y2={dest.y} stroke="#f6c83c" strokeWidth="3" strokeDasharray="10 6" opacity="0.95" />
            <path d={`M${dest.x - 6} ${dest.y - 6} L${dest.x + 6} ${dest.y + 6} M${dest.x + 6} ${dest.y - 6} L${dest.x - 6} ${dest.y + 6}`} stroke="#8a2a20" strokeWidth="3" />
          </g>
        ) : null}
        {/* the missions: a dashed course from the captain to each mission's ship, and the port a merchantman runs for */}
        {live.missions
          .filter((m) => m.status === "open" || m.status === "struck")
          .map((m) => {
            const p = toChart(m.x, m.z);
            const port = toChart(m.to.x, m.to.z);
            return (
              <g key={m.id}>
                <line x1={me.x} y1={me.y} x2={p.x} y2={p.y} stroke="#8a2a20" strokeWidth="1.6" strokeDasharray="6 5" opacity="0.75" />
                {m.kind === "treasure" ? <line x1={p.x} y1={p.y} x2={port.x} y2={port.y} stroke="#3a2560" strokeWidth="1.4" strokeDasharray="2 4" opacity="0.8" /> : null}
                <circle cx={p.x} cy={p.y} r="17" fill="none" stroke="#8a2a20" strokeWidth="2" strokeDasharray="4 3" />
                <rect x={p.x - 70} y={p.y + 18} width="140" height="17" rx="3" fill="#5a2018" opacity="0.88" />
                <text x={p.x} y={p.y + 30} textAnchor="middle" fontSize="10" fontWeight="700" fill="#f3ead2" fontFamily="Georgia, serif">
                  {MISSIONS[m.kind].name}
                </text>
              </g>
            );
          })}
        {live.lord
          ? (() => {
              const p = toChart(live.lord.x, live.lord.z);
              return (
                <g>
                  <line x1={me.x} y1={me.y} x2={p.x} y2={p.y} stroke="#8a1010" strokeWidth="1.8" strokeDasharray="10 5" opacity="0.8" />
                  <LordMark x={p.x} y={p.y} name={live.lord.name} title={live.lord.title} />
                </g>
              );
            })()
          : null}
        <HomeMark x={HOME.x - HOME_R * 0.55} y={HOME.y - HOME_R * 0.35} />
        <HarbourLayer />
        {live.ships
          .filter((s) => !s.sinking)
          .map((s) => {
            const p = toChart(s.x, s.z);
            return (
              <g key={s.id}>
                {s.engaged ? <circle cx={p.x} cy={p.y} r="11" fill="none" stroke="#c8322b" strokeWidth="1.6" /> : null}
                <ShipMark x={p.x} y={p.y} a={chartAngle(s.heading)} type={s.type} small />
                {s.struck ? (
                  <text x={p.x} y={p.y - 12} textAnchor="middle" fontSize="9" fill="#f3ead2" stroke="#3b372d" strokeWidth="2.5" paintOrder="stroke" fontFamily="Georgia, serif">
                    struck
                  </text>
                ) : null}
              </g>
            );
          })}
        <circle cx={me.x} cy={me.y} r="16" fill="none" stroke="#f3ead2" strokeWidth="2" opacity="0.9" />
        <ShipMark x={me.x} y={me.y} a={chartAngle(live.at.heading)} big type="player" small />
      </svg>
    </div>
  );
}
