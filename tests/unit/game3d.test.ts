import * as THREE from "three";
import { AStar } from "yuka";
import { describe, expect, it } from "vitest";
import { pathGraph } from "@/components/game3d/crowd";
import { detectQuality } from "@/components/game3d/quality";
import { buildShip } from "@/components/game3d/ships3d";
import { ALL_SITES, coastSdf, height, lay, PATHS, SITES } from "@/components/game3d/terrain";

describe("3D island layout", () => {
  it("every errand destination on the path graph can reach every other one", () => {
    const { graph, points, destinations } = pathGraph(PATHS);
    // fewer roads: the pier road up the hill, one road west, one road east — four dead ends
    expect(destinations.length).toBeGreaterThanOrEqual(4);
    const near = (x: number, z: number) => points.findIndex(([px, pz]) => Math.hypot(px - x, pz - z) < 0.6);
    expect(destinations).toContain(near(lay(5), lay(20)));
    expect(destinations).toContain(near(lay(10), lay(-9)));
    expect(destinations).toContain(near(lay(-24), lay(1)));
    expect(destinations).toContain(near(lay(34), lay(14)));
    for (const a of destinations)
      for (const b of destinations) {
        if (a === b) continue;
        const search = new AStar(graph, a, b);
        search.search();
        expect(search.found, `${points[a]} → ${points[b]}`).toBe(true);
      }
  });

  it("port plots sit on the beach with open water in front", () => {
    for (const p of SITES.portPlots) {
      expect(coastSdf(p.x, p.z), `plot at ${p.x},${p.z}`).toBeLessThan(0);
      expect(coastSdf(p.x, p.z + 7)).toBeGreaterThan(0);
      expect(height(p.x, p.z + 9)).toBeLessThan(-0.5);
    }
  });

  it("building pads are level and on land", () => {
    for (const s of ALL_SITES) {
      if ((SITES.portPlots as readonly object[]).includes(s)) continue;
      const h0 = height(s.x, s.z);
      expect(h0, `site ${s.x},${s.z}`).toBeGreaterThan(0.5);
      for (const [dx, dz] of [[0.6, 0], [0, 0.6], [-0.6, 0], [0, -0.6]] as const) expect(Math.abs(height(s.x + dx * s.r, s.z + dz * s.r) - h0)).toBeLessThan(0.05);
    }
  });

  it("quality can be forced with ?q=", () => {
    expect(detectQuality("?q=low").tier).toBe("low");
    expect(detectQuality("?q=high")).toMatchObject({ tier: "high", msaa: 4 });
    expect(detectQuality("?q=medium").ssao).toBe(false);
  });

  it("every ship class runs out guns on both sides, muzzles outboard, listed bow to stern (the trailer's broadsides)", () => {
    const mats = { hull: new THREE.MeshStandardMaterial(), sail: new THREE.MeshStandardMaterial(), rigging: new THREE.LineBasicMaterial() };
    for (const kind of ["sloop", "schooner", "brigantine", "galleon", "manowar"] as const) {
      const ship = buildShip({ kind, paint: "#222222", sail: "#eeeeee", trim: "#cc9900", seed: 1 }, mats);
      for (const side of [-1, 1] as const) {
        const guns = ship.guns.filter((g) => g.side === side);
        expect(guns.length, `${kind} ${side}`).toBeGreaterThanOrEqual(3);
        expect(guns.every((g) => Math.sign(g.at.z) === side)).toBe(true);
        expect(guns.every((g, i) => i === 0 || g.at.x <= guns[i - 1]!.at.x)).toBe(true);
      }
      ship.dispose();
    }
  });
  it("crew stations stand clear of the sails, with enough of them for a battle crew", () => {
    const mats = { hull: new THREE.MeshStandardMaterial(), sail: new THREE.MeshStandardMaterial(), rigging: new THREE.LineBasicMaterial() };
    const need = { dinghy: 5, sloop: 7, schooner: 7, brigantine: 10, galleon: 14, manowar: 18 } as const;
    const ray = new THREE.Raycaster();
    for (const kind of ["dinghy", "sloop", "schooner", "brigantine", "galleon", "manowar"] as const) {
      const ship = buildShip({ kind, paint: "#222222", sail: "#eeeeee", trim: "#cc9900", seed: 3 }, mats);
      const sails = ship.group.children.find((c) => (c as THREE.Mesh).isMesh && (c as THREE.Mesh).material === mats.sail) as THREE.Mesh;
      const test = new THREE.Mesh(sails.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      test.updateMatrixWorld(true);
      expect(ship.crew.length, kind).toBeGreaterThanOrEqual(need[kind]);
      expect(ship.crewRole.length).toBe(ship.crew.length);
      expect(ship.crewFacing.length).toBe(ship.crew.length);
      for (const p of ship.crew) {
        // a man 1.2 tall standing there meets no sail
        ray.set(new THREE.Vector3(p.x, p.y + 0.05, p.z), new THREE.Vector3(0, 1, 0));
        ray.far = 1.2;
        expect(ray.intersectObject(test, false).length, `${kind} station ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`).toBe(0);
      }
      ship.dispose();
    }
  });
  it("guns a side: Dinghy (sloop model) 4, Sloop (schooner) 6, Brigantine 8, Galleon 10, Ghost Vessel 15", () => {
    const mats = { hull: new THREE.MeshStandardMaterial(), sail: new THREE.MeshStandardMaterial(), rigging: new THREE.LineBasicMaterial() };
    for (const [kind, ghostly, n] of [["sloop", false, 4], ["schooner", false, 6], ["brigantine", false, 8], ["galleon", false, 10], ["phantom", true, 15]] as const) {
      const ship = buildShip({ kind, paint: "#222222", sail: "#eeeeee", trim: "#cc9900", seed: 1, ghostly }, mats);
      for (const side of [-1, 1] as const) expect(ship.guns.filter((g) => g.side === side).length, `${kind} ghostly ${ghostly}`).toBe(n);
      ship.dispose();
    }
  });
});
