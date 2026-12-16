/**
 * The island as the building grid sees it (see `src/game/placement.ts`): ground height per 2 m cell, and the cells
 * nothing may be built on — roads, the old harbour, the lighthouse islet and the sea stacks. Also the "classic" layout: a
 * fixed spot for every building, used for test islands, the art-review scene and first suggestions.
 */
import { CELL, centredOn, FOOTPRINTS, GRID, inGrid, type IslandMap, type PlaceKind, type Placement } from "@/game/placement";
import { height, inHarbourZone, lay, onIslet, pathDistance, SEA_STACKS, SITES } from "./terrain";

const REASONS = [null, "A sea stack is in the way.", "There's a road here.", "Keep the old harbour clear.", "The old lighthouse stands here."] as const;

let cached: IslandMap | null = null;

export function islandMap(): IslandMap {
  if (cached) return cached;
  const { cols, rows, x0, z0 } = GRID;
  const h = new Float32Array(cols * rows);
  const why = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = x0 + (c + 0.5) * CELL;
      const z = z0 + (r + 0.5) * CELL;
      const g = height(x, z);
      const i = r * cols + c;
      h[i] = g;
      why[i] = inHarbourZone(x, z) ? 3 : onIslet(x, z) ? 4 : g > 0.2 && pathDistance(x, z) < 1.5 ? 2 : 0;
    }
  const block = (x: number, z: number, radius: number) => {
    const c0 = Math.floor((x - radius - x0) / CELL);
    const c1 = Math.floor((x + radius - x0) / CELL);
    const r0 = Math.floor((z - radius - z0) / CELL);
    const r1 = Math.floor((z + radius - z0) / CELL);
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        if (!inGrid(c, r)) continue;
        // the cell's nearest point to the rock
        const nx = Math.max(x0 + c * CELL, Math.min(x, x0 + (c + 1) * CELL));
        const nz = Math.max(z0 + r * CELL, Math.min(z, z0 + (r + 1) * CELL));
        if (Math.hypot(nx - x, nz - z) < radius && !why[r * cols + c]) why[r * cols + c] = 1;
      }
  };
  // shore rocks and trees don't stop a building: the builders clear them (see the scene); sea stacks do
  for (const [lx, lz, s] of SEA_STACKS) block(lay(lx), lay(lz), s * 1.5);
  const map: IslandMap = {
    height: (c, r) => (inGrid(c, r) ? h[r * cols + c]! : -10),
    blocked: (c, r) => (inGrid(c, r) ? (REASONS[why[r * cols + c]!] ?? null) : "That's off the island."),
  };
  cached = map;
  return map;
}

/** Where each building's model stood before placement was free (world x/z of the model's origin). */
export const CLASSIC: Record<Exclude<PlaceKind, "port" | "house">, { x: number; z: number }> & { ports: { x: number; z: number }[]; houses: { x: number; z: number }[] } = {
  captains_house: SITES.captain,
  vault: SITES.keep,
  shipyard: SITES.shipyard,
  fishery: SITES.fishery,
  lumber_camp: SITES.lumber_camp,
  training_grounds: SITES.training,
  marketplace: SITES.marketplace,
  tavern: SITES.tavern,
  well: SITES.well,
  watchtower: SITES.towerEast,
  ports: SITES.portPlots.map((pp) => ({ x: pp.x, z: pp.z - 0.5 })),
  houses: [...SITES.houses],
};

/** A placement whose model's origin sits as near as the grid allows to (x, z), unturned. */
export function placeAt(id: string, kind: PlaceKind, at: { x: number; z: number }): Placement {
  const f = FOOTPRINTS[kind];
  const cx = at.x - f.ox;
  const cz = at.z - f.oz;
  const a = centredOn(kind, 0, Math.floor((cx - GRID.x0) / CELL), Math.floor((cz - GRID.z0) / CELL));
  return { id, kind, c: a.c, r: a.r, rot: 0 };
}

/**
 * The classic town for an island with these building levels (test islands and the art-review scene): each built
 * building on its classic spot, ports 2 and 3 on their plots, and the town that grows with the island level.
 */
export function classicLayout(levels: Partial<Record<string, number>>, ports: number, islandLevel: number): Placement[] {
  const out: Placement[] = [];
  for (const kind of ["captains_house", "vault", "shipyard", "fishery", "lumber_camp", "training_grounds", "marketplace", "tavern"] as const)
    if ((levels[kind] ?? 0) >= 1) out.push(placeAt(kind, kind, CLASSIC[kind]));
  for (let n = 2; n <= ports; n++) out.push(placeAt(`port${n}`, "port", CLASSIC.ports[n - 2]!));
  CLASSIC.houses.forEach((h, i) => {
    if (islandLevel >= (i < 3 ? 1 : i < 5 ? 2 : 3)) out.push(placeAt(`home${i + 1}`, "house", h));
  });
  if (islandLevel >= 1) out.push(placeAt("well1", "well", CLASSIC.well), placeAt("tower1", "watchtower", CLASSIC.watchtower));
  return out;
}
