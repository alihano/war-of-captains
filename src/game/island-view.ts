// What the island renderers draw (the 2D Phaser island and the 3D island): React passes an `IslandView`, the scene draws
// it. Kept free of Phaser and Three.js so either renderer, and the homepage, can share it.
import type { Placement } from "@/game/placement";

export type TimeOfDay = "day" | "sunset" | "night";
export type ShipArt = "dinghy" | "xebec" | "sloop" | "galley" | "brigantine" | "junk" | "galleon" | "corsair" | "ghost" | "wargalleon" | "manowar" | "leviathan";

/** Which model each ship class sails as (the island and the Sea Battle's home island). */
export const SHIP_ART: Record<string, ShipArt> = { dinghy: "dinghy", xebec: "xebec", sloop: "sloop", war_galley: "galley", brigantine: "brigantine", junk: "junk", galleon: "galleon", corsair_schooner: "corsair", ghost_vessel: "ghost", war_galleon: "wargalleon", man_o_war: "manowar", black_leviathan: "leviathan" };

export interface IslandView {
  now: number;
  buildings: { captains_house: number; harbor: number; shipyard: number; vault: number } & Record<string, number>;
  /** A ship is being built on the Shipyard's slipway. */
  shipBuild?: boolean;
  /** `toLevel` for the Harbor is the number of the port being built. */
  construction: { building: string; toLevel?: number; startedAt: number; endsAt: number } | null;
  ships: { id: string; art: ShipArt; tier: 0 | 1; berth: number; voyage: { startedAt: number; endsAt: number } | null }[];
  /** "b:<building>" | "s:<shipId>" | "p:<building>" (locked plot) | null */
  selected: string | null;
  timeOfDay: TimeOfDay;
  /** Where the captain put each building, port and decoration (free placement); without it, the classic town. */
  layout?: Placement[];
  /** Placement mode: the building being placed or moved, where it would go, and whether it fits there. */
  placing?: { placement: Placement; ok: boolean } | null;
}
