import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { headingFrame as artHeading } from "../../art/ships";
import { headingFrame as sceneHeading } from "@/components/game/island-scene";
import type { GameManifest } from "@/components/game/manifest";
import { BERTHS, BUILDING_SLOTS, PATH_EDGES, PATH_NODES, WORLD } from "@/game/island/layout";

// Checks the committed output of `npm run art` against the code that consumes it.
const root = path.resolve(import.meta.dirname, "../..");
const gameDir = path.join(root, "public/game");
const manifest = JSON.parse(fs.readFileSync(path.join(gameDir, "manifest.json"), "utf8")) as GameManifest;

describe("generated game art", () => {
  it("every manifest file exists and matches its content hash", () => {
    for (const [rel, f] of Object.entries(manifest.files)) {
      const bytes = fs.readFileSync(path.join(gameDir, rel));
      expect(createHash("sha256").update(bytes).digest("hex").slice(0, 10), rel).toBe(f.hash);
      // PNG IHDR width/height
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], rel).toEqual([f.w, f.h]);
    }
  });

  it("the world matches the island layout", () => {
    expect(manifest.world).toEqual({ w: WORLD.w, h: WORLD.h });
    for (const b of [...BUILDING_SLOTS, ...BERTHS]) {
      expect(b.x).toBeGreaterThan(0);
      expect(b.x).toBeLessThan(WORLD.w);
      expect(b.y).toBeGreaterThan(0);
      expect(b.y).toBeLessThan(WORLD.h);
    }
    for (const [a, b] of PATH_EDGES) {
      expect(PATH_NODES[a], a).toBeDefined();
      expect(PATH_NODES[b], b).toBeDefined();
    }
  });

  it("has every building and ship frame the island scene asks for", () => {
    const bf = manifest.atlases.buildings.frames;
    for (const b of ["captains_house", "shipyard", "vault"]) for (const l of [1, 2]) expect(bf[`${b}_${l}`], `${b}_${l}`).toBeDefined();
    expect(bf.quay_1).toBeDefined();

    const sf = manifest.atlases.ships.frames;
    const frames = manifest.atlases.ships.headings / 2 + 1;
    for (const art of ["dinghy", "sloop", "brigantine", "galleon", "ghost", "manowar"])
      for (const tier of [0, 1]) {
        const base = `ship_${art}_${tier}`;
        expect(sf[`${base}_moor`], base).toBeDefined();
        expect(manifest.atlases.ships.tops[`${base}_moor`]?.length, `${base} masts`).toBeGreaterThan(0);
        for (let i = 0; i < frames; i++) expect(sf[`${base}_h${i}`], `${base}_h${i}`).toBeDefined();
      }

    const mf = manifest.atlases.misc.frames;
    for (const f of ["chest_0", "halo_s", "halo_l", "flag_0", "pennant_0", "dust_0", "sailor_a_0", "sailor_d_3"]) expect(mf[f], f).toBeDefined();
  });

  it("has every icon the UI names", () => {
    const src = ["game-shell.tsx", "panels.tsx", "ui.tsx"].map((f) => fs.readFileSync(path.join(root, "src/components/game", f), "utf8")).join("\n");
    const literal = [...src.matchAll(/<Icon name="(\w+)"/g)].map((m) => m[1]!);
    const tuples = [...src.matchAll(/\["\w+", "(\w+)", "[A-Z][\w ]*"\]/g)].map((m) => m[1]!); // dock + time-of-day tables
    const resources = ["gold", "wood", "sailcloth", "iron", "pearls", "mapFragments"];
    expect(tuples.length).toBeGreaterThanOrEqual(8);
    for (const name of new Set([...literal, ...tuples, ...resources])) expect(manifest.icons.names, name).toContain(name);
  });

  it("scene and art agree on which sailing frame shows each heading", () => {
    for (let deg = -360; deg <= 360; deg += 7.5) {
      const a = (deg * Math.PI) / 180;
      expect(sceneHeading(a), `${deg}°`).toEqual(artHeading(a));
    }
    expect(sceneHeading(-Math.PI / 2)).toEqual({ index: 0, flip: false });
    expect(sceneHeading(Math.PI).flip).toBe(true);
  });
});
