/**
 * Generates every game sprite from code (`npm run art`): public/game/** PNG atlases + public/game/manifest.json,
 * and concept previews in docs/art/. Deterministic: same code → byte-identical files.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { BERTHS, BUILDING_SLOTS, WORLD } from "../src/game/island/layout";
import { renderBuildings } from "../art/buildings";
import { renderFx } from "../art/fx";
import { buildTerrain, paintFoam, paintIsland, paintSea, paintWaveTile, type Terrain } from "../art/island";
import { packAtlas, rasterFrame, trimFrame, type FrameIn, type FrameOut } from "../art/lib/atlas";
import { PixelCanvas } from "../art/lib/canvas";
import { BUILDING_LIGHT } from "../art/lib/model";
import { pixelNoise } from "../art/lib/noise";
import { writePng } from "../art/lib/png";
import { ALL_COLORS, RAMP } from "../art/palette";
import { renderProps } from "../art/props";
import { frameAngle, FRAME_COUNT, renderShipClass, SHIP_ART, type ShipArt } from "../art/ships";
import { brassButton, iconSheet, ICON_NAMES, parchmentFrame, slotFrame, woodFrame } from "../art/ui";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public/game");
const DOCS = path.join(ROOT, "docs/art");
const files: Record<string, { w: number; h: number; hash: string }> = {};

async function save(rel: string, c: PixelCanvas) {
  const file = path.join(OUT, rel);
  await writePng(c, file, 1);
  files[rel] = { w: c.w, h: c.h, hash: createHash("sha256").update(fs.readFileSync(file)).digest("hex").slice(0, 10) };
}

function stack(frames: PixelCanvas[], vertical: boolean) {
  const w = vertical ? frames[0]!.w : frames[0]!.w * frames.length;
  const h = vertical ? frames[0]!.h * frames.length : frames[0]!.h;
  const c = new PixelCanvas(w, h);
  frames.forEach((f, i) => c.draw(f, vertical ? 0 : i * f.w, vertical ? i * f.h : 0));
  return c;
}

// ---------------------------------------------------------------------------------------------
// decor placement (deterministic, avoids paths, buildings, cliffs, the harbour and berths)
// ---------------------------------------------------------------------------------------------

interface Decor {
  frame: string;
  x: number;
  y: number;
}

function placeDecor(t: Terrain): Decor[] {
  const W = WORLD.w;
  const H = WORLD.h;
  const out: Decor[] = [];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x);
  const nearBuilding = (x: number, y: number, pad: number) => BUILDING_SLOTS.some((s) => Math.abs(x - s.x) < s.hw + pad && y < s.y + pad && y > s.y - s.hh * 2 - pad - 30);
  const harbour = (x: number, y: number) => x > 290 && x < 740 && y > 404;
  const lane = (x: number, y: number) => BERTHS.some((b) => Math.abs(x - b.x) < 70 && Math.abs(y - b.y) < 40) || (y > 440 && x > 250 && x < 760);
  const clearOf = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const i = at(x + dx, y + dy);
        if (i < 0 || t.path[i] || t.stairs[i] || t.plateauFace[i] || t.terraceFace[i] || t.hillFace[i] || t.terrace[i]) return false;
      }
    return true;
  };
  const far = (x: number, y: number, d: number, prefix: string) => out.every((o) => !o.frame.startsWith(prefix) || Math.hypot(o.x - x, o.y - y) >= d);
  let seed = 0;
  const rnd = () => pixelNoise(seed++, 7, 3141);
  // palms: beach margins and plateau edges, a few in the open
  for (let k = 0; k < 2600 && out.filter((o) => o.frame.startsWith("palm")).length < 58; k++) {
    const x = Math.floor(rnd() * W);
    const y = Math.floor(rnd() * H);
    const i = at(x, y);
    if (i < 0 || !t.beach[i] || t.hill[i] || nearBuilding(x, y, 10) || harbour(x, y) || !clearOf(x, y, 3)) continue;
    const onBeach = !t.plateau[i];
    const coastal = t.toWater[i]! < 26;
    const plateauEdge = t.plateau[i] && (t.plateauFace[at(x, y + 6)] || !t.plateau[at(x, y - 8)]);
    if (!(onBeach ? coastal && t.toWater[i]! > 5 : plateauEdge || rnd() < 0.03)) continue;
    if (!far(x, y, 15, "palm")) continue;
    out.push({ frame: `palm_${Math.floor(rnd() * 4)}`, x, y });
  }
  // bushes on the plateau, rocks on beaches
  for (let k = 0; k < 2000 && out.filter((o) => o.frame.startsWith("bush")).length < 24; k++) {
    const x = Math.floor(rnd() * W);
    const y = Math.floor(rnd() * H);
    const i = at(x, y);
    if (i < 0 || !t.plateau[i] || t.hill[i] || nearBuilding(x, y, 8) || !clearOf(x, y, 4) || !far(x, y, 12, "bush") || !far(x, y, 9, "palm")) continue;
    out.push({ frame: `bush_${Math.floor(rnd() * 3)}`, x, y });
  }
  for (let k = 0; k < 1500 && out.filter((o) => o.frame.startsWith("rock")).length < 12; k++) {
    const x = Math.floor(rnd() * W);
    const y = Math.floor(rnd() * H);
    const i = at(x, y);
    if (i < 0 || !t.beach[i] || t.plateau[i] || harbour(x, y) || nearBuilding(x, y, 6) || !clearOf(x, y, 2) || !far(x, y, 20, "rock")) continue;
    out.push({ frame: `rock_${Math.floor(rnd() * 2)}`, x, y });
  }
  for (let k = 0; k < 3000 && out.filter((o) => o.frame.startsWith("searock")).length < 14; k++) {
    const x = Math.floor(rnd() * W);
    const y = Math.floor(rnd() * H);
    const i = at(x, y);
    if (i < 0 || t.beach[i] || t.toLand[i]! < 10 || t.toLand[i]! > 70 || lane(x, y) || !far(x, y, 40, "searock")) continue;
    out.push({ frame: `searock_${Math.floor(rnd() * 3)}`, x, y });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

// ---------------------------------------------------------------------------------------------

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const t0 = performance.now();

  // world layers
  const terrain = buildTerrain();
  const sea = paintSea(terrain);
  const island = paintIsland(terrain);
  const foam = [0, 1, 2].map((f) => paintFoam(terrain, f));
  const waves = [0, 1, 2, 3].map((f) => paintWaveTile(f));
  await save("world/sea.png", sea);
  await save("world/island.png", island);
  await save("world/foam.png", stack(foam, true));
  await save("world/waves.png", stack(waves, false));

  // buildings: day atlas + lights atlas with identical rectangles
  const buildings = renderBuildings();
  const dayFrames = buildings.map((b) => rasterFrame(b.name, b.day, b.ax, b.ay));
  const bAtlas = packAtlas(dayFrames, 1024);
  const lightsCanvas = new PixelCanvas(bAtlas.canvas.w, bAtlas.canvas.h);
  for (const b of buildings) {
    const fr = bAtlas.frames[b.name]!;
    const bb = b.day.bounds()!;
    const px = b.lights.rgba(bb.x, bb.y, bb.w, bb.h);
    const tmp = new PixelCanvas(bb.w, bb.h);
    tmp.data.set(px);
    lightsCanvas.draw(tmp, fr.x, fr.y);
  }
  await save("sprites/buildings.png", bAtlas.canvas);
  await save("sprites/buildings-lights.png", lightsCanvas);

  // ships: per class and visual tier, moored (west, island light) + sailing headings (mirrored half)
  const shipFrames: FrameIn[] = [];
  const shipTops: Record<string, { x: number; y: number }[]> = {};
  for (const art of Object.keys(SHIP_ART) as ShipArt[]) {
    for (const tier of [0, 1] as const) {
      const moor = renderShipClass(art, tier, Math.PI, BUILDING_LIGHT);
      const name = `ship_${art}_${tier}_moor`;
      shipFrames.push(rasterFrame(name, moor.raster, moor.px, moor.py));
      shipTops[name] = moor.tops;
      for (let i = 0; i < FRAME_COUNT; i++) {
        const r = renderShipClass(art, tier, frameAngle(i));
        const n = `ship_${art}_${tier}_h${i}`;
        shipFrames.push(rasterFrame(n, r.raster, r.px, r.py));
        shipTops[n] = r.tops;
      }
    }
  }
  const sAtlas = packAtlas(shipFrames, 2048);
  await save("sprites/ships.png", sAtlas.canvas);

  // props + fx
  const misc = [...renderProps(), ...renderFx()].map(trimFrame);
  const mAtlas = packAtlas(misc, 1024);
  await save("sprites/misc.png", mAtlas.canvas);

  // UI
  await save("ui/parchment.png", parchmentFrame());
  await save("ui/wood.png", woodFrame());
  for (const st of ["normal", "hover", "pressed", "disabled"] as const) await save(`ui/button-${st}.png`, brassButton(st));
  await save("ui/slot.png", slotFrame());
  await save("ui/icons.png", iconSheet());

  const decor = placeDecor(terrain);
  const version = createHash("sha256")
    .update(Object.entries(files).map(([k, v]) => `${k}:${v.hash}`).join("|"))
    .digest("hex")
    .slice(0, 12);
  const manifest = {
    version,
    world: { w: WORLD.w, h: WORLD.h },
    files,
    atlases: {
      buildings: { file: "sprites/buildings.png", lights: "sprites/buildings-lights.png", frames: bAtlas.frames },
      ships: { file: "sprites/ships.png", frames: sAtlas.frames, tops: shipTops, headings: FRAME_COUNT },
      misc: { file: "sprites/misc.png", frames: mAtlas.frames },
    },
    sheets: {
      foam: { file: "world/foam.png", frames: 3, w: WORLD.w, h: WORLD.h },
      waves: { file: "world/waves.png", frames: 4, w: waves[0]!.w, h: waves[0]!.h },
    },
    icons: { file: "ui/icons.png", size: 16, names: ICON_NAMES },
    decor,
  };
  fs.writeFileSync(path.join(OUT, "manifest.json"), `${JSON.stringify(manifest)}\n`);

  // previews: palette swatch + a static composite of the starter island
  fs.mkdirSync(DOCS, { recursive: true });
  const swatch = new PixelCanvas(ALL_COLORS.length * 6, 8);
  ALL_COLORS.forEach((c, i) => swatch.fillRect(i * 6, 0, 6, 8, c));
  await writePng(swatch, path.join(DOCS, "palette.png"), 4);
  const comp = composite(sea, waves[0]!, island, foam[0]!, decor, bAtlas, sAtlas, mAtlas);
  await writePng(comp, path.join(DOCS, "island-preview.png"), 1);
  const crop = new PixelCanvas(480, 300);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 480; x++) {
    const px = comp.get(x + 240, y + 180);
    if (px) crop.set(x, y, px);
  }
  await writePng(crop, path.join(DOCS, "island-preview-harbour-3x.png"), 3);
  console.log(`art: ${Object.keys(files).length} files, ${decor.length} decor, version ${version} (${Math.round(performance.now() - t0)} ms)`);
}

function composite(
  sea: PixelCanvas,
  wave: PixelCanvas,
  island: PixelCanvas,
  foam: PixelCanvas,
  decor: Decor[],
  b: { canvas: PixelCanvas; frames: Record<string, FrameOut> },
  s: { canvas: PixelCanvas; frames: Record<string, FrameOut> },
  m: { canvas: PixelCanvas; frames: Record<string, FrameOut> },
) {
  const c = new PixelCanvas(sea.w, sea.h);
  c.draw(sea);
  for (let y = 0; y < c.h; y += wave.h) for (let x = 0; x < c.w; x += wave.w) c.draw(wave, x, y);
  c.draw(island);
  c.draw(foam);
  const blit = (atlas: { canvas: PixelCanvas; frames: Record<string, FrameOut> }, name: string, x: number, y: number) => {
    const f = atlas.frames[name];
    if (!f) return;
    for (let yy = 0; yy < f.h; yy++) for (let xx = 0; xx < f.w; xx++) {
      const px = atlas.canvas.get(f.x + xx, f.y + yy);
      if (px) c.set(Math.round(x - f.ax + xx), Math.round(y - f.ay + yy), px);
    }
  };
  const items: { y: number; draw: () => void }[] = [];
  for (const d of decor) items.push({ y: d.y, draw: () => blit(m, d.frame, d.x, d.y) });
  const slot = (id: string) => BUILDING_SLOTS.find((x) => x.building === id)!;
  items.push({ y: slot("captains_house").y, draw: () => blit(b, "captains_house_1", slot("captains_house").x, slot("captains_house").y) });
  items.push({ y: slot("shipyard").y, draw: () => blit(b, "shipyard_1", slot("shipyard").x, slot("shipyard").y) });
  items.push({ y: slot("vault").y, draw: () => blit(b, "vault_1", slot("vault").x, slot("vault").y) });
  items.push({ y: slot("harbor").y, draw: () => blit(b, "quay_1", slot("harbor").x, slot("harbor").y) });
  for (const id of ["tavern", "warehouse", "repair_dock", "lighthouse"]) items.push({ y: slot(id).y, draw: () => blit(b, "plot", slot(id).x, slot(id).y) });
  items.push({ y: BERTHS[0]!.y, draw: () => blit(s, "ship_dinghy_0_moor", BERTHS[0]!.x, BERTHS[0]!.y) });
  items.push({ y: BERTHS[1]!.y, draw: () => blit(s, "ship_brigantine_1_moor", BERTHS[1]!.x, BERTHS[1]!.y) });
  items.push({ y: 560, draw: () => blit(s, "ship_galleon_1_h5", 640, 560) });
  items.sort((a, z) => a.y - z.y).forEach((it) => it.draw());
  void RAMP;
  return c;
}

await main();
