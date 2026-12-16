/**
 * Master palette for all game art (docs/ART_BIBLE.md §2). Ramps run dark → light.
 * Generators only use these colours; `snapToPalette` enforces it for anything drawn with blending.
 */

export const RAMP = {
  sea: ["#0b4f69", "#0f5f7a", "#1789a3", "#22a6bb", "#39c0cc", "#6fd8d4"],
  sand: ["#8e6638", "#a87c48", "#c99d5f", "#e9c789", "#f6e0aa"],
  grass: ["#1b4224", "#24532b", "#2f6b31", "#4f9a3f", "#78bd55", "#a5d867"],
  rock: ["#2e3138", "#3f434a", "#5d6269", "#7f858c", "#a9aeb2"],
  cliff: ["#33231a", "#4f3a2a", "#6e533a", "#8f6f4d", "#b08d65"],
  wood: ["#2c1a0e", "#4a2d17", "#6b4322", "#8d5d2f", "#b88148"],
  plank: ["#3d2617", "#5e3d22", "#82582f", "#a8743f", "#c99558"],
  roof: ["#4a1412", "#6e1f1c", "#9a2c25", "#c23e32", "#de6a55"],
  teal: ["#0f3640", "#1d4f5c", "#2f7684", "#4fa3ad"],
  stone: ["#3d3a36", "#4e4b46", "#6f6b63", "#948e83", "#bdb6a7", "#ddd6c4"],
  brass: ["#6a4912", "#9b7224", "#cfa240", "#f3d47a"],
  iron: ["#15171b", "#262a31", "#3e444d", "#5f6773"],
  cloth: ["#7a7064", "#a39883", "#c9bfa6", "#e3dbc3", "#f4efdd"],
  parchment: ["#b89a5c", "#d9bf84", "#efdcae", "#f8ecd2"],
  navy: ["#071c24", "#0b2a35", "#143847", "#1f4d5e"],
  crimson: ["#5c1612", "#8f241c", "#c23b30", "#e8695a"],
  skin: ["#8a5634", "#b97a50", "#e0ac7e", "#f2c9a0"],
  leaf: ["#1d4a22", "#2c6a2e", "#3f8a35", "#5fae45", "#8fd05e"],
} as const;

export const C = {
  ink: "#1c110a",
  foam: "#eafcf7",
  spray: "#c4f1f0",
  shadowWater: "#0e5a6e",
  lantern: "#ffd36a",
  lanternHi: "#fff4c2",
  glass: "#23323b",
  glassHi: "#5f7f8c",
  white: "#fffbea",
  gold: "#e9bd52",
  black: "#0c0c0e",
  flower1: "#f5f0e0",
  flower2: "#f2c94c",
  flower3: "#e8695a",
} as const;

export type Hex = string;

const hexCache = new Map<string, [number, number, number]>();
export function rgbOf(hex: Hex): [number, number, number] {
  let v = hexCache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1, 7), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    hexCache.set(hex, v);
  }
  return v;
}

/** Every colour in the master palette (for palette snapping and the art-rules test). */
export const ALL_COLORS: Hex[] = [...new Set<Hex>([...Object.values(RAMP).flat(), ...Object.values(C)])];

/** Packs a hex colour to 0xrrggbb (used by the 3D rasterizer). */
export const hexNum = (h: Hex) => parseInt(h.slice(1, 7), 16);
export const rampNum = (r: readonly Hex[]) => r.map(hexNum);
