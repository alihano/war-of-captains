/**
 * My Island — Phaser 3 scene. Renders the generated pixel-art atlases at integer zoom, animates the harbour, and
 * reports clicks back to React. It holds no game rules: React passes an `IslandView` and the scene draws it.
 */
import type { IslandView, TimeOfDay } from "@/game/island-view";
import type PhaserNS from "phaser";
import { BERTHS, BUILDING_SLOTS, PATH_EDGES, PATH_NODES, WORLD, type PathNode } from "@/game/island/layout";
import { gameAsset, type AtlasFrame, type GameManifest } from "@/components/game/manifest";

type PhaserModule = typeof PhaserNS;
type Sprite = PhaserNS.GameObjects.Sprite;
type Image = PhaserNS.GameObjects.Image;

export type { IslandView, ShipArt, TimeOfDay } from "@/game/island-view";

export interface IslandSceneApi {
  setView(v: IslandView): void;
  zoomStep(dir: 1 | -1): void;
  resize(w: number, h: number): void;
}

export interface IslandSceneOptions {
  width: number;
  height: number;
  dpr: number;
  manifest: GameManifest;
  reducedMotion: boolean;
  onReady(api: IslandSceneApi): void;
  onSelect(target: string | null): void;
  onError(err: unknown): void;
}

/** Real milliseconds a ship takes to sail out of (or back into) view at the start/end of a voyage. */
export const SAIL_MS = 6000;
const HEADINGS = 16;
const SLICE = new Set(["captains_house", "harbor", "shipyard", "vault"]);

/** Chimney / flag points relative to building anchors (art px). */
const CHIMNEY = { x: 19, y: -47 };
const HOUSE_FLAG = { x: -33, y: -68 };

export function createIslandGame(Phaser: PhaserModule, parent: HTMLElement, o: IslandSceneOptions): PhaserNS.Game {
  const M = o.manifest;
  const bFrames = M.atlases.buildings.frames;
  const sFrames = M.atlases.ships.frames;
  const mFrames = M.atlases.misc.frames;

  class IslandScene extends Phaser.Scene implements IslandSceneApi {
    private view: IslandView | null = null;
    private zoomIdx = 0;
    private zooms: number[] = [];
    private buildings = new Map<string, { sprite: Image; lights: Image | null; frame: string }>();
    private ships = new Map<string, { sprite: Sprite; flags: Sprite[]; marker: Sprite; frame: string; flip: boolean }>();
    private berthMarks: Image[] = [];
    private halo!: Image;
    private scaffold!: Image;
    private houseFlag!: Sprite;
    private overlay!: PhaserNS.GameObjects.Rectangle;
    private lightsAlpha = 0;
    private waves!: PhaserNS.GameObjects.TileSprite;
    private foam!: Image;
    private drag = { active: false, moved: false, x: 0, y: 0, sx: 0, sy: 0 };
    private pinch: { d: number; zoom: number } | null = null;
    private sailors: { s: Sprite; from: PathNode; to: PathNode; t: number; speed: number }[] = [];
    private nextSmoke = 0;
    private nextDust = 0;
    private nextSparkle = 0;

    constructor() {
      super("island");
    }

    preload() {
      this.load.image("sea", gameAsset(M, "world/sea.png"));
      this.load.image("island", gameAsset(M, "world/island.png"));
      this.load.spritesheet("foam", gameAsset(M, "world/foam.png"), { frameWidth: M.sheets.foam.w, frameHeight: M.sheets.foam.h });
      this.load.spritesheet("waves", gameAsset(M, "world/waves.png"), { frameWidth: M.sheets.waves.w, frameHeight: M.sheets.waves.h });
      this.load.image("buildings", gameAsset(M, M.atlases.buildings.file));
      this.load.image("buildings-lights", gameAsset(M, M.atlases.buildings.lights));
      this.load.image("ships", gameAsset(M, M.atlases.ships.file));
      this.load.image("misc", gameAsset(M, M.atlases.misc.file));
      this.load.on("loaderror", (f: { key: string }) => o.onError(new Error(`asset ${f.key}`)));
    }

    create() {
      const addFrames = (key: string, frames: Record<string, AtlasFrame>) => {
        const t = this.textures.get(key);
        for (const [name, f] of Object.entries(frames)) t.add(name, 0, f.x, f.y, f.w, f.h);
      };
      addFrames("buildings", bFrames);
      addFrames("buildings-lights", bFrames);
      addFrames("ships", sFrames);
      addFrames("misc", mFrames);
      const anim = (key: string, frames: string[], frameRate: number, repeat = -1) => {
        if (!this.anims.exists(key)) this.anims.create({ key, frames: frames.map((frame) => ({ key: "misc", frame })), frameRate, repeat });
      };
      anim("flag", [0, 1, 2, 3].map((i) => `flag_${i}`), 8);
      anim("pennant", [0, 1, 2, 3].map((i) => `pennant_${i}`), 8);
      anim("gull", ["gull_0", "gull_1"], 5);
      anim("worker", ["worker_0", "worker_1"], 4);
      anim("sparkle", ["sparkle_0", "sparkle_1", "sparkle_2", "sparkle_1", "sparkle_0"], 10, 0);
      anim("dust", [0, 1, 2, 3].map((i) => `dust_${i}`), 8, 0);
      for (const id of ["a", "b", "c", "d"]) anim(`walk_${id}`, [0, 1, 2, 3].map((i) => `sailor_${id}_${i}`), 8);

      // world layers
      this.add.image(0, 0, "sea").setOrigin(0, 0).setDepth(0);
      this.waves = this.add.tileSprite(0, 0, WORLD.w, WORLD.h, "waves", 0).setOrigin(0, 0).setDepth(1).setAlpha(0.85);
      this.add.image(0, 0, "island").setOrigin(0, 0).setDepth(2);
      this.foam = this.add.image(0, 0, "foam", 0).setOrigin(0, 0).setDepth(3);
      if (!o.reducedMotion) {
        this.time.addEvent({ delay: 420, loop: true, callback: () => this.foam.setFrame((Number(this.foam.frame.name) + 1) % M.sheets.foam.frames) });
        this.time.addEvent({ delay: 240, loop: true, callback: () => (this.waves.tilePositionX = (this.waves.tilePositionX + 1) % M.sheets.waves.w) });
      }
      for (const d of M.decor) this.placeMisc(d.frame, d.x, d.y);

      // buildings: slice buildings follow the view; the rest are locked plots
      for (const slot of BUILDING_SLOTS) {
        if (SLICE.has(slot.building)) continue;
        const plot = this.placeFrame("buildings", "plot", slot.x, slot.y);
        this.clickable(plot, `p:${slot.building}`);
      }
      this.halo = this.add.image(0, 0, "misc", "halo_l").setVisible(false).setDepth(5);
      this.tweens.add({ targets: this.halo, alpha: 0.35, duration: 700, yoyo: true, repeat: -1 });
      this.scaffold = this.add.image(0, 0, "buildings", "scaffold").setVisible(false);
      const house = BUILDING_SLOTS.find((s) => s.building === "captains_house")!;
      this.houseFlag = this.add.sprite(house.x + HOUSE_FLAG.x, house.y + HOUSE_FLAG.y, "misc", "flag_0").setOrigin(0, 0.15).setDepth(house.y + 11).play("flag");
      // workers and sailors
      const yard = BUILDING_SLOTS.find((s) => s.building === "shipyard")!;
      this.add.sprite(yard.x + 22, yard.y + 2, "misc", "worker_0").setOrigin(0.5, 1).setDepth(yard.y + 3).play("worker");
      if (!o.reducedMotion) this.spawnAmbience();

      // night: multiply overlay in screen space + additive window/lantern lights in the world
      this.overlay = this.add.rectangle(0, 0, 10, 10, 0xffffff, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(5000).setBlendMode(Phaser.BlendModes.MULTIPLY);

      this.setupCamera();
      this.setupInput();
      o.onReady(this);
    }

    // ---- placement helpers -------------------------------------------------------------------

    private placeFrame(key: "buildings" | "misc", frame: string, x: number, y: number, depthBias = 10): Image {
      const f = (key === "buildings" ? bFrames : mFrames)[frame]!;
      return this.add
        .image(x, y, key, frame)
        .setOrigin(f.ax / f.w, f.ay / f.h)
        .setDepth(y + depthBias);
    }

    private placeMisc(frame: string, x: number, y: number) {
      if (!mFrames[frame]) return null;
      return this.placeFrame("misc", frame, x, y);
    }

    /** A tap that started and ended on the canvas itself (not on HTML panels laid over it). */
    private onCanvas(p: PhaserNS.Input.Pointer) {
      return p.downElement === this.game.canvas && p.upElement === this.game.canvas;
    }

    private clickable(obj: Image | Sprite, id: string) {
      obj.setInteractive({ useHandCursor: true, pixelPerfect: false });
      obj.on("pointerup", (p: PhaserNS.Input.Pointer) => {
        if (this.onCanvas(p) && !this.drag.moved && p.getDistance() < 6) o.onSelect(id);
      });
      obj.setData("target", id);
    }

    // ---- view sync ---------------------------------------------------------------------------

    setView(v: IslandView) {
      const prev = this.view;
      this.view = v;
      // buildings
      const frameFor = (b: string, lvl: number) => (b === "captains_house" ? `captains_house_${lvl >= 2 ? 2 : 1}` : b === "shipyard" ? `shipyard_${lvl >= 2 ? 2 : 1}` : b === "vault" ? `vault_${lvl >= 2 ? 2 : 1}` : "quay_1");
      for (const slot of BUILDING_SLOTS) {
        if (!SLICE.has(slot.building)) continue;
        const lvl = v.buildings[slot.building] ?? 1;
        const frame = frameFor(slot.building, lvl);
        this.syncBuilding(slot.building, frame, slot.x, slot.y);
        if (slot.building === "harbor") {
          this.syncBuilding("quay_east", lvl >= 2 ? "quay_east" : null, slot.x, slot.y);
          this.syncBuilding("quay_west", lvl >= 3 ? "quay_west" : null, slot.x, slot.y);
        }
      }
      // free berths (dim mooring rings)
      this.berthMarks.forEach((m) => m.destroy());
      this.berthMarks = [];
      const berths = Math.min(6, Math.max(1, v.buildings.harbor) * 2); // two berths per port
      const used = new Set(v.ships.map((s) => s.berth));
      for (const b of BERTHS.slice(0, berths)) {
        if (used.has(b.index)) continue;
        const m = this.add.image(b.x, b.y, "misc", "halo_s").setAlpha(0.45).setDepth(b.y - 2);
        this.clickable(m, "b:harbor");
        this.berthMarks.push(m);
      }
      // ships
      const seen = new Set<string>();
      for (const s of v.ships) {
        seen.add(s.id);
        if (!this.ships.has(s.id)) this.ships.set(s.id, this.createShip(s.id));
      }
      for (const [id, sh] of this.ships) {
        if (seen.has(id)) continue;
        sh.sprite.destroy();
        sh.flags.forEach((f) => f.destroy());
        sh.marker.destroy();
        this.ships.delete(id);
      }
      this.applyTimeOfDay(v.timeOfDay, !prev);
      this.updateDynamic();
    }

    private syncBuilding(key: string, frame: string | null, x: number, y: number) {
      const cur = this.buildings.get(key);
      if (cur && cur.frame === frame) return;
      if (cur) {
        cur.sprite.destroy();
        cur.lights?.destroy();
        this.buildings.delete(key);
      }
      if (!frame) return;
      const sprite = this.placeFrame("buildings", frame, x, y);
      const target = key.startsWith("quay") ? "b:harbor" : `b:${key}`;
      this.clickable(sprite, target);
      const f = bFrames[frame]!;
      const lights = this.add
        .image(x, y, "buildings-lights", frame)
        .setOrigin(f.ax / f.w, f.ay / f.h)
        // above the night overlay (depth 5000) so the multiply tint never dims the lamps themselves
        .setDepth(5001 + y / 1000)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(this.lightsAlpha);
      this.buildings.set(key, { sprite, lights, frame });
      if (cur) this.puff(x, y - 10, 5);
    }

    private createShip(id: string) {
      const sprite = this.add.sprite(0, 0, "ships", "ship_dinghy_0_moor");
      this.clickable(sprite, `s:${id}`);
      const marker = this.add.sprite(0, 0, "misc", "chest_0").setOrigin(0.5, 1).setScale(0.5).setVisible(false).setDepth(4000);
      marker.setInteractive({ useHandCursor: true });
      marker.on("pointerup", (p: PhaserNS.Input.Pointer) => this.onCanvas(p) && o.onSelect(`s:${id}`));
      return { sprite, flags: [] as Sprite[], marker, frame: "", flip: false };
    }

    private setShipFrame(sh: { sprite: Sprite; flags: Sprite[]; frame: string; flip: boolean }, frame: string, flip: boolean, docked: boolean) {
      if (sh.frame === frame && sh.flip === flip) return;
      sh.frame = frame;
      sh.flip = flip;
      const f = sFrames[frame]!;
      sh.sprite.setFrame(frame).setOrigin(f.ax / f.w, f.ay / f.h).setFlipX(flip);
      sh.flags.forEach((fl) => fl.destroy());
      sh.flags = [];
      if (!docked) return;
      for (const top of M.atlases.ships.tops[frame] ?? []) {
        sh.flags.push(this.add.sprite(0, 0, "misc", "pennant_0").setOrigin(0, 0.15).setData("dx", top.x).setData("dy", top.y).play({ key: "pennant", startFrame: Math.floor(Math.random() * 4) }));
      }
    }

    /** Positions moving things for the current time (called every frame). */
    private updateDynamic() {
      const v = this.view;
      if (!v) return;
      const now = Date.now();
      // ships: docked, sailing out, away, sailing home, or home with loot to collect
      for (const s of v.ships) {
        const sh = this.ships.get(s.id);
        const berth = BERTHS[s.berth];
        if (!sh || !berth) continue;
        const base = `ship_${s.art}_${s.tier}`;
        let x = berth.x;
        let y = berth.y;
        let visible = true;
        let docked = true;
        const voyage = s.voyage;
        const loot = voyage !== null && now >= voyage.endsAt;
        if (voyage && !loot) {
          const len = Math.min(SAIL_MS, (voyage.endsAt - voyage.startedAt) / 3);
          const out = (now - voyage.startedAt) / len;
          const back = (now - (voyage.endsAt - len)) / len;
          if (out < 1 || back > 0) {
            const t = out < 1 ? Math.max(0, out) : 1 - Math.min(1, back);
            const p = sailPath(berth.x, berth.y, t * t * (3 - 2 * t));
            const ahead = sailPath(berth.x, berth.y, Math.min(1, t * t * (3 - 2 * t) + 0.02));
            const dir = out < 1 ? Math.atan2(ahead.y - p.y, ahead.x - p.x) : Math.atan2(p.y - ahead.y, p.x - ahead.x);
            const { index, flip } = headingFrame(dir);
            x = p.x;
            y = p.y;
            docked = false;
            this.setShipFrame(sh, `${base}_h${index}`, flip, false);
            if (!o.reducedMotion && Math.random() < 0.35) this.wake(x, y);
          } else visible = false;
        }
        if (docked) this.setShipFrame(sh, `${base}_moor`, false, true);
        const bob = docked && !o.reducedMotion ? Math.round(Math.sin(now / 900 + s.berth * 1.3) * 0.6) : 0;
        sh.sprite.setPosition(x, y + bob).setVisible(visible).setDepth(y + 10);
        for (const f of sh.flags) f.setPosition(x + (f.getData("dx") as number), y + bob + (f.getData("dy") as number)).setDepth(y + 11).setVisible(visible);
        if (loot) {
          // chest floats just above the highest masthead
          const mast = Math.min(-24, ...(M.atlases.ships.tops[`${base}_moor`] ?? []).map((t) => t.y));
          const hop = o.reducedMotion ? 0 : Math.round(Math.sin(now / 160) * 1.5);
          sh.marker.setPosition(x, y + bob + mast - 4 + hop);
        }
        sh.marker.setVisible(loot);
      }
      // selection halo
      const sel = v.selected;
      let target: { x: number; y: number; big: boolean } | null = null;
      if (sel?.startsWith("b:") || sel?.startsWith("p:")) {
        const slot = BUILDING_SLOTS.find((b) => b.building === sel.slice(2));
        if (slot) target = { x: slot.x, y: slot.y + 2, big: slot.hw > 40 };
      } else if (sel?.startsWith("s:")) {
        const sh = this.ships.get(sel.slice(2));
        if (sh?.sprite.visible) target = { x: sh.sprite.x, y: sh.sprite.y + 2, big: false };
      }
      if (target) this.halo.setVisible(true).setTexture("misc", target.big ? "halo_l" : "halo_s").setPosition(target.x, target.y).setOrigin(0.5).setDepth(target.y - 1);
      else this.halo.setVisible(false);
      // construction scaffold and dust
      const c = v.construction;
      if (c && now < c.endsAt) {
        const slot = BUILDING_SLOTS.find((b) => b.building === c.building)!;
        const f = bFrames.scaffold!;
        this.scaffold.setVisible(true).setPosition(slot.x, slot.y).setOrigin(f.ax / f.w, f.ay / f.h).setDepth(slot.y + 12);
        if (now > this.nextDust && !o.reducedMotion) {
          this.nextDust = now + 700;
          this.puff(slot.x + (Math.random() - 0.5) * 50, slot.y - Math.random() * 20, 1);
        }
      } else this.scaffold.setVisible(false);
    }

    // ---- ambience ---------------------------------------------------------------------------

    private spawnAmbience() {
      const nodes = Object.keys(PATH_NODES) as PathNode[];
      ["a", "b", "c", "d"].forEach((id, i) => {
        const from = nodes[(i * 3) % nodes.length]!;
        const s = this.add.sprite(PATH_NODES[from][0], PATH_NODES[from][1], "misc", `sailor_${id}_0`).setOrigin(0.5, 1).play(`walk_${id}`);
        this.sailors.push({ s, from, to: this.nextNode(from), t: Math.random(), speed: 0.00045 + i * 0.00006 });
      });
      for (let i = 0; i < 3; i++) {
        const g = this.add.sprite(Math.random() * WORLD.w, Math.random() * WORLD.h, "misc", "gull_0").setDepth(4500).play({ key: "gull", startFrame: i % 2 });
        this.tweens.add({ targets: g, x: `+=${WORLD.w + 200}`, y: `+=${-80 + i * 60}`, duration: 38000 + i * 7000, repeat: -1, onRepeat: () => g.setPosition(-60, 80 + Math.random() * (WORLD.h - 160)) });
      }
      for (let i = 0; i < 5; i++) {
        const fx = 60 + Math.random() * (WORLD.w - 120);
        const fy = i < 3 ? 520 + Math.random() * 90 : 40 + Math.random() * 60;
        const f = this.add.image(fx, fy, "misc", "fish").setDepth(1.5).setAlpha(0.8);
        this.tweens.add({ targets: f, x: fx + 60 - Math.random() * 120, y: fy + 10 - Math.random() * 20, duration: 5000 + Math.random() * 4000, yoyo: true, repeat: -1, ease: "Sine.easeInOut", onYoyo: () => f.setFlipX(!f.flipX) });
      }
    }

    private nextNode(from: PathNode): PathNode {
      const opts = PATH_EDGES.filter(([a, b]) => a === from || b === from).map(([a, b]) => (a === from ? b : a));
      return opts[Math.floor(Math.random() * opts.length)] ?? from;
    }

    private wake(x: number, y: number) {
      const w = this.add.image(x + (Math.random() - 0.5) * 6, y + 2, "misc", "wake").setDepth(4);
      this.tweens.add({ targets: w, alpha: 0, duration: 1400, onComplete: () => w.destroy() });
    }

    private puff(x: number, y: number, n: number) {
      for (let i = 0; i < n; i++) {
        const d = this.add.sprite(x + (Math.random() - 0.5) * 20, y + (Math.random() - 0.5) * 8, "misc", "dust_0").setDepth(y + 30).play("dust");
        d.once("animationcomplete", () => d.destroy());
      }
    }

    override update(_t: number, delta: number) {
      this.updateDynamic();
      const now = Date.now();
      for (const w of this.sailors) {
        w.t += w.speed * delta;
        if (w.t >= 1) {
          w.t = 0;
          w.from = w.to;
          w.to = this.nextNode(w.from);
        }
        const [x0, y0] = PATH_NODES[w.from];
        const [x1, y1] = PATH_NODES[w.to];
        const x = x0 + (x1 - x0) * w.t;
        const y = y0 + (y1 - y0) * w.t;
        w.s.setPosition(Math.round(x), Math.round(y)).setFlipX(x1 < x0).setDepth(y + 9);
      }
      if (!o.reducedMotion && now > this.nextSmoke) {
        this.nextSmoke = now + 650;
        const house = BUILDING_SLOTS.find((s) => s.building === "captains_house")!;
        const sm = this.add.image(house.x + CHIMNEY.x, house.y + CHIMNEY.y, "misc", "smoke").setDepth(house.y + 40).setAlpha(0.8).setScale(0.6);
        this.tweens.add({ targets: sm, y: sm.y - 26, x: sm.x + 10, alpha: 0, scale: 1.4, duration: 3200, onComplete: () => sm.destroy() });
      }
      if (!o.reducedMotion && now > this.nextSparkle) {
        this.nextSparkle = now + 300;
        const view = this.cameras.main.worldView;
        const s = this.add.sprite(view.x + Math.random() * view.width, view.y + Math.random() * view.height, "misc", "sparkle_0").setDepth(1.6).setAlpha(0.7).play("sparkle");
        s.once("animationcomplete", () => s.destroy());
      }
    }

    // ---- time of day ------------------------------------------------------------------------

    private applyTimeOfDay(t: TimeOfDay, instant: boolean) {
      const cfg = { day: { color: 0xffffff, alpha: 0, lights: 0 }, sunset: { color: 0xffb98a, alpha: 0.42, lights: 0.55 }, night: { color: 0x2c4685, alpha: 0.76, lights: 1 } }[t];
      this.overlay.setFillStyle(cfg.color, 1);
      const apply = (a: number, l: number) => {
        this.overlay.setAlpha(a);
        this.lightsAlpha = l;
        for (const b of this.buildings.values()) b.lights?.setAlpha(l);
      };
      if (instant) apply(cfg.alpha, cfg.lights);
      else {
        const from = { a: this.overlay.alpha, l: this.lightsAlpha };
        this.tweens.addCounter({ from: 0, to: 1, duration: 900, onUpdate: (tw) => {
          const k = tw.getValue() ?? 1;
          apply(from.a + (cfg.alpha - from.a) * k, from.l + (cfg.lights - from.l) * k);
        } });
      }
    }

    // ---- camera & input ---------------------------------------------------------------------

    private setupCamera() {
      const cam = this.cameras.main;
      cam.setBackgroundColor("#0b4f69");
      cam.setRoundPixels(true);
      this.computeZooms();
      cam.setBounds(0, 0, WORLD.w, WORLD.h);
      cam.centerOn(480, 340);
    }

    private computeZooms() {
      const W = this.scale.width;
      const H = this.scale.height;
      // never smaller than the world (no empty edges) and at least one device pixel per CSS pixel
      const minZoom = Math.max(Math.round(o.dpr), Math.ceil(Math.max(W / WORLD.w, H / WORLD.h) - 0.001));
      const fit = Math.max(minZoom, Math.floor(Math.min(W / 700, H / 440)));
      this.zooms = [minZoom, minZoom + 1, minZoom + 2, minZoom + 3].filter((z, i, a) => a.indexOf(z) === i);
      if (!this.zooms.includes(fit)) this.zooms.push(fit);
      this.zooms.sort((a, b) => a - b);
      this.zoomIdx = this.zooms.indexOf(fit);
      this.cameras.main.setZoom(fit);
      this.overlay?.setSize(W, H);
    }

    zoomStep(dir: 1 | -1) {
      const next = Math.max(0, Math.min(this.zooms.length - 1, this.zoomIdx + dir));
      if (next === this.zoomIdx) return;
      this.zoomIdx = next;
      this.cameras.main.zoomTo(this.zooms[next]!, o.reducedMotion ? 0 : 220, "Sine.easeInOut");
    }

    resize(w: number, h: number) {
      this.scale.resize(w, h);
      const center = this.cameras.main.midPoint.clone();
      this.computeZooms();
      this.cameras.main.centerOn(center.x, center.y);
    }

    private setupInput() {
      const cam = this.cameras.main;
      this.input.addPointer(1);
      this.input.on("pointerdown", (p: PhaserNS.Input.Pointer) => {
        this.drag = { active: true, moved: false, x: p.x, y: p.y, sx: cam.scrollX, sy: cam.scrollY };
      });
      this.input.on("pointermove", (p: PhaserNS.Input.Pointer) => {
        const p1 = this.input.pointer1;
        const p2 = this.input.pointer2;
        if (p1.isDown && p2.isDown) {
          const d = Phaser.Math.Distance.Between(p1.x, p1.y, p2.x, p2.y);
          if (!this.pinch) this.pinch = { d, zoom: this.zoomIdx };
          else if (d / this.pinch.d > 1.35 && this.zoomIdx === this.pinch.zoom) this.zoomStep(1);
          else if (d / this.pinch.d < 0.74 && this.zoomIdx === this.pinch.zoom) this.zoomStep(-1);
          this.drag.moved = true;
          return;
        }
        if (!this.drag.active || !p.isDown) return;
        const dx = p.x - this.drag.x;
        const dy = p.y - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 5) this.drag.moved = true;
        if (this.drag.moved) cam.setScroll(this.drag.sx - dx / cam.zoom, this.drag.sy - dy / cam.zoom);
      });
      this.input.on("pointerup", (up: PhaserNS.Input.Pointer, over: PhaserNS.GameObjects.GameObject[]) => {
        if (this.onCanvas(up) && !this.drag.moved && over.length === 0) o.onSelect(null);
        this.drag.active = false;
        if (!this.input.pointer2.isDown) this.pinch = null;
        this.time.delayedCall(0, () => (this.drag.moved = false));
      });
      this.input.on("wheel", (_p: unknown, _o: unknown, _dx: number, dy: number) => this.zoomStep(dy > 0 ? -1 : 1));
      this.input.keyboard?.on("keydown", (e: KeyboardEvent) => {
        const step = 24 / cam.zoom;
        if (e.key === "ArrowLeft") cam.scrollX -= step;
        else if (e.key === "ArrowRight") cam.scrollX += step;
        else if (e.key === "ArrowUp") cam.scrollY -= step;
        else if (e.key === "ArrowDown") cam.scrollY += step;
        else if (e.key === "+" || e.key === "=") this.zoomStep(1);
        else if (e.key === "-") this.zoomStep(-1);
      });
    }
  }

  return new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    width: o.width,
    height: o.height,
    backgroundColor: "#0b4f69",
    banner: false,
    audio: { noAudio: true },
    pixelArt: true,
    roundPixels: true,
    scale: { mode: Phaser.Scale.NONE },
    input: { keyboard: true },
    scene: [IslandScene],
  });
}

/** Leaving the harbour: a curve from the berth out to the south edge of the map. */
export function sailPath(bx: number, by: number, t: number) {
  const p0 = { x: bx, y: by };
  const p1 = { x: bx - 70, y: by + 46 };
  const p2 = { x: bx - 30, y: WORLD.h + 70 };
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y };
}

/** Heading → sailing frame index and mirror (frames cover −90°…+90°; the rest are mirrored). */
export function headingFrame(angle: number): { index: number; flip: boolean } {
  let a = Math.atan2(Math.sin(angle), Math.cos(angle));
  let flip = false;
  if (a > Math.PI / 2) {
    a = Math.PI - a;
    flip = true;
  } else if (a < -Math.PI / 2) {
    a = -Math.PI - a;
    flip = true;
  }
  const half = HEADINGS / 2;
  return { index: Math.max(0, Math.min(half, Math.round(((a + Math.PI / 2) / Math.PI) * half))), flip };
}
