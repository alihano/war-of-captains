/**
 * The fixed layout of every player's island (art pixels, world 960 × 640, y grows south / towards the camera).
 * Shared by the art generator (paths, decor exclusion) and the 2D renderer (sprite placement). Positions are the ground
 * anchor of each thing (bottom centre of a building, a ship's
 * waterline centre).
 */
import type { BuildingId } from "../config/types";

export const WORLD = { w: 960, h: 640 } as const;
/** Terrain elevation steps (art px): beach 0, plateau 10, terrace 20. */
export const ELEVATION = { beach: 0, plateau: 10, terrace: 20 } as const;

export interface BuildingSlot {
  id: string;
  building: BuildingId;
  x: number;
  y: number;
  /** Footprint half-size kept free of decor. */
  hw: number;
  hh: number;
  level: "beach" | "plateau" | "terrace";
}

export const BUILDING_SLOTS: BuildingSlot[] = [
  { id: "terrace", building: "captains_house", x: 480, y: 214, hw: 46, hh: 26, level: "terrace" },
  { id: "west_yard", building: "shipyard", x: 236, y: 360, hw: 64, hh: 34, level: "beach" },
  { id: "east_rock", building: "vault", x: 706, y: 300, hw: 42, hh: 26, level: "plateau" },
  { id: "harbor_quay", building: "harbor", x: 470, y: 438, hw: 150, hh: 14, level: "beach" },
  { id: "village", building: "tavern", x: 610, y: 238, hw: 36, hh: 22, level: "plateau" },
  { id: "north_west", building: "warehouse", x: 338, y: 250, hw: 38, hh: 22, level: "plateau" },
  { id: "harbor_east", building: "repair_dock", x: 662, y: 438, hw: 40, hh: 16, level: "beach" },
  { id: "south_cape", building: "lighthouse", x: 812, y: 452, hw: 22, hh: 18, level: "plateau" },
];

export interface Berth {
  index: number;
  /** Waterline centre of the moored ship. */
  x: number;
  y: number;
  /** Heading in radians (π = bow pointing west). */
  heading: number;
  /** Harbor level that adds this berth (1 = starter). */
  harborLevel: number;
}

/** Main port berths: along the quay first, then the finger piers added by harbor upgrades. */
export const BERTHS: Berth[] = [
  { index: 0, x: 410, y: 470, heading: Math.PI, harborLevel: 1 },
  { index: 1, x: 540, y: 472, heading: Math.PI, harborLevel: 1 },
  { index: 2, x: 670, y: 494, heading: Math.PI, harborLevel: 2 },
  { index: 3, x: 300, y: 500, heading: Math.PI, harborLevel: 3 },
  { index: 4, x: 470, y: 560, heading: 0, harborLevel: 4 },
  { index: 5, x: 610, y: 566, heading: 0, harborLevel: 5 },
  { index: 6, x: 350, y: 574, heading: 0, harborLevel: 6 },
];

/** Coves where additional ports can be drawn (2D island; the unlock levels live in `extraPortCosts`). */
export const PORT_SLOTS = [
  { index: 1, x: 860, y: 300, label: "East Cove" },
  { index: 2, x: 120, y: 250, label: "West Point" },
  { index: 3, x: 520, y: 70, label: "North Bay" },
] as const;

/** Path network on the plateau (node ids → points) used by the terrain painter and walking sailors. */
export const PATH_NODES = {
  quay: [480, 430],
  stairs_bottom: [480, 412],
  stairs_top: [480, 386],
  square: [480, 300],
  terrace_steps: [480, 246],
  shipyard_ramp: [300, 348],
  west_fork: [380, 300],
  vault_door: [690, 312],
  east_fork: [590, 300],
  tavern: [610, 254],
  warehouse: [338, 266],
  cape: [790, 420],
} as const satisfies Record<string, readonly [number, number]>;

export type PathNode = keyof typeof PATH_NODES;

export const PATH_EDGES: [PathNode, PathNode][] = [
  ["quay", "stairs_bottom"],
  ["stairs_top", "square"],
  ["square", "terrace_steps"],
  ["square", "west_fork"],
  ["west_fork", "shipyard_ramp"],
  ["west_fork", "warehouse"],
  ["square", "east_fork"],
  ["east_fork", "vault_door"],
  ["east_fork", "tavern"],
  ["vault_door", "cape"],
];
