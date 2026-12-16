"use client";

import { createContext, useContext } from "react";
import type { Amounts, ResourceId } from "@/game/config/types";
import type { GameManifest } from "@/components/game/manifest";

export const ManifestContext = createContext<GameManifest | null>(null);
export const useManifest = () => useContext(ManifestContext);

export const RESOURCE_LABEL: Record<ResourceId, string> = {
  gold: "Gold",
  wood: "Wood",
  food: "Food",
};

const ICON_FOR: Record<ResourceId, string> = { gold: "gold", wood: "wood", food: "food" };

export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** A 16 × 16 pixel icon from the generated icon sheet, drawn at an integer scale. */
export function Icon({ name, scale = 2, className = "", label }: { name: string; scale?: number; className?: string; label?: string }) {
  const m = useManifest();
  const names = m?.icons.names ?? [];
  const i = Math.max(0, names.indexOf(name));
  const s = 16 * scale;
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`g-crisp inline-block shrink-0 ${className}`}
      style={{
        width: s,
        height: s,
        backgroundImage: m ? `url(/game/${m.icons.file}?v=${m.files[m.icons.file]?.hash})` : undefined,
        backgroundSize: `${names.length * s}px ${s}px`,
        backgroundPosition: `-${i * s}px 0`,
      }}
    />
  );
}

export function ResourceIcon({ id, scale = 2 }: { id: ResourceId; scale?: number }) {
  return <Icon name={ICON_FOR[id]} scale={scale} label={RESOURCE_LABEL[id]} />;
}

/** "120 Gold · 40 Wood" as icon chips; missing amounts tinted red. */
export function CostList({ cost, have, scale = 1 }: { cost: Amounts; have?: Partial<Record<ResourceId, number>>; scale?: number }) {
  const entries = Object.entries(cost).filter(([, v]) => v) as [ResourceId, number][];
  if (!entries.length) return <span className="text-sm opacity-80">Free</span>;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {entries.map(([k, v]) => {
        const short = have && (have[k] ?? 0) < v;
        return (
          <span key={k} className={`inline-flex items-center gap-1 text-sm font-semibold ${short ? "text-[#a8241c]" : ""}`}>
            <ResourceIcon id={k} scale={scale} />
            {fmt(v)}
          </span>
        );
      })}
    </span>
  );
}

export function Bar({ value, max, tone = "green", label }: { value: number; max: number; tone?: "green" | "gold" | "red"; label: string }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  const bg = tone === "gold" ? "linear-gradient(#f3d47a,#9b7224)" : tone === "red" ? "linear-gradient(#e8695a,#8f241c)" : undefined;
  return (
    <div className="g-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)}>
      <span style={{ width: `${pct}%`, background: bg }} />
    </div>
  );
}

/** A ship sprite cropped from the generated atlas. */
export function ShipImage({ frame, scale = 2, className = "" }: { frame: string; scale?: number; className?: string }) {
  const m = useManifest();
  const f = m?.atlases.ships.frames[frame];
  if (!m || !f) return <span className={className} style={{ width: 64, height: 48 }} />;
  const file = m.atlases.ships.file;
  const meta = m.files[file]!;
  return (
    <span
      aria-hidden
      className={`g-crisp inline-block ${className}`}
      style={{
        width: f.w * scale,
        height: f.h * scale,
        backgroundImage: `url(/game/${file}?v=${meta.hash})`,
        backgroundSize: `${meta.w * scale}px ${meta.h * scale}px`,
        backgroundPosition: `-${f.x * scale}px -${f.y * scale}px`,
      }}
    />
  );
}

/** A frame from the misc atlas (chest, coins…). */
export function MiscImage({ frame, scale = 2, className = "" }: { frame: string; scale?: number; className?: string }) {
  const m = useManifest();
  const f = m?.atlases.misc.frames[frame];
  if (!m || !f) return null;
  const file = m.atlases.misc.file;
  const meta = m.files[file]!;
  return (
    <span
      aria-hidden
      className={`g-crisp inline-block ${className}`}
      style={{
        width: f.w * scale,
        height: f.h * scale,
        backgroundImage: `url(/game/${file}?v=${meta.hash})`,
        backgroundSize: `${meta.w * scale}px ${meta.h * scale}px`,
        backgroundPosition: `-${f.x * scale}px -${f.y * scale}px`,
      }}
    />
  );
}

export function formatClock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export function formatHours(seconds: number) {
  if (seconds === 0) return "instant";
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${Math.round(seconds / 3600)} h`;
}
