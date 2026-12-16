import { describe, expect, it } from "vitest";
import { islandMap } from "@/components/game3d/island-map";
import { centredOn, GRID, placementProblem, seawardRot, type Placement, type Rot } from "@/game/placement";

// A fishery set on a beach turns its jetty to the sea by itself
describe("seawardRot", () => {
  it("finds a turn that works wherever some turn does, and keeps the captain's turn when it works", () => {
    const map = islandMap();
    let spots = 0, fixed = 0;
    for (let c = 0; c < GRID.cols; c += 3) for (let r = 0; r < GRID.rows; r += 3) {
      const at = (k: Rot): Placement => ({ id: "new", kind: "fishery", rot: k, ...centredOn("fishery", k, c, r) });
      const ok = ([0, 1, 2, 3] as Rot[]).filter((k) => !placementProblem(map, [], at(k)));
      if (!ok.length) continue;
      spots++;
      for (const start of [0, 1, 2, 3] as Rot[]) {
        const k = seawardRot(map, [], "fishery", c, r, start, "new");
        expect(placementProblem(map, [], at(k))).toBeNull();
        if (ok.includes(start)) expect(k).toBe(start);
        else fixed++;
      }
    }
    expect(spots).toBeGreaterThan(20);
    expect(fixed).toBeGreaterThan(0);
  });
  it("leaves buildings that don't need the sea as they are", () => {
    expect(seawardRot(islandMap(), [], "tavern", 80, 60, 1, "new")).toBe(1);
  });
});
