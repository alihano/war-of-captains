/**
 * Particle effects with three.quarks (MIT): chimney smoke, cannon muzzle blasts and splashes, bow spray on sailing
 * ships, gold sparkles over treasure, and fire. Textures are drawn on canvases (no image files). Rates scale with the
 * quality tier.
 */
import * as THREE from "three";
import {
  ApplyForce,
  BatchedRenderer,
  Bezier,
  ColorOverLife,
  ConeEmitter,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  ParticleSystem,
  PiecewiseBezier,
  PointEmitter,
  RenderMode,
  SizeOverLife,
  SphereEmitter,
  Vector3 as QVec3,
  Vector4 as QVec4,
  type Behavior,
  type EmitterShape,
} from "three.quarks";

function canvasTexture(draw: (g: CanvasRenderingContext2D, s: number) => void, size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const puff = () =>
  canvasTexture((g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.45, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  });

const spark = () =>
  canvasTexture((g, s) => {
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.2, "rgba(255,255,255,0.8)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    g.fillStyle = "rgba(255,255,255,0.9)";
    g.fillRect(s / 2 - 1, 4, 2, s - 8);
    g.fillRect(4, s / 2 - 1, s - 8, 2);
  });

const grow = (a: number, b: number, c: number, d: number) => new SizeOverLife(new PiecewiseBezier([[new Bezier(a, b, c, d), 0]]));
const fade = (rgb: [number, number, number][], alpha: [number, number][]) =>
  new ColorOverLife(new Gradient(rgb.map((c, i) => [new QVec3(...c), i / Math.max(1, rgb.length - 1)] as [QVec3, number]), alpha));

export class Vfx {
  readonly batch = new BatchedRenderer();
  private readonly puffTex = puff();
  private readonly sparkTex = spark();
  private readonly smokeMat: THREE.MeshBasicMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly systems: ParticleSystem[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly rate: number,
  ) {
    scene.add(this.batch);
    this.smokeMat = new THREE.MeshBasicMaterial({ map: this.puffTex, transparent: true, depthWrite: false, blending: THREE.NormalBlending });
    this.glowMat = new THREE.MeshBasicMaterial({ map: this.sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  }

  private system(
    parent: THREE.Object3D,
    at: THREE.Vector3,
    o: {
      life: [number, number];
      speed: [number, number];
      size: [number, number];
      color: [number, number, number, number];
      rate?: number;
      burst?: number;
      looping?: boolean;
      duration?: number;
      shape: EmitterShape;
      glow?: boolean;
      max?: number;
      behaviors: Behavior[];
      up?: boolean;
    },
  ) {
    const ps = new ParticleSystem({
      duration: o.duration ?? 1,
      looping: o.looping ?? true,
      prewarm: o.looping !== false,
      startLife: new IntervalValue(...o.life),
      startSpeed: new IntervalValue(...o.speed),
      startSize: new IntervalValue(...o.size),
      startColor: new ConstantColor(new QVec4(...o.color)),
      worldSpace: true,
      shape: o.shape,
      emissionOverTime: new ConstantValue(o.rate ? Math.max(0.3, o.rate * this.rate) : 0),
      emissionBursts: o.burst ? [{ time: 0, count: new ConstantValue(Math.max(3, Math.round(o.burst * Math.max(0.5, this.rate)))), cycle: 1, interval: 0.01, probability: 1 }] : [],
      material: o.glow ? this.glowMat : this.smokeMat,
      renderMode: RenderMode.BillBoard,
      renderOrder: 3,
    });
    for (const b of o.behaviors) ps.addBehavior(b);
    ps.emitter.position.copy(at);
    // cone emitters fire along the emitter's +z; point it up
    if (o.up) ps.emitter.rotation.x = -Math.PI / 2;
    parent.add(ps.emitter);
    this.batch.addSystem(ps);
    this.systems.push(ps);
    return ps;
  }

  chimneySmoke(at: THREE.Vector3) {
    return this.system(this.batch.parent!, at, {
      life: [3, 5], speed: [0.35, 0.7], size: [0.45, 0.8], color: [0.92, 0.92, 0.94, 0.55], rate: 2.4,
      shape: new ConeEmitter({ radius: 0.12, angle: 0.25 }), up: true,
      behaviors: [grow(1, 1.8, 2.6, 3.2), fade([[1, 1, 1], [0.85, 0.85, 0.88]], [[0.55, 0], [0, 1]]), new ApplyForce(new QVec3(1, 0, 0.2), new ConstantValue(0.18))],
    });
  }

  /** Thick dark smoke out of a steamship's funnel, riding with the ship (`parent` is the ship's group). */
  stackSmoke(parent: THREE.Object3D, at: THREE.Vector3, scale = 1) {
    return this.system(parent, at, {
      life: [3.5, 5.5], speed: [0.9 * scale, 1.5 * scale], size: [0.7 * scale, 1.2 * scale], color: [0.2, 0.19, 0.19, 0.8], rate: 7,
      shape: new ConeEmitter({ radius: 0.25 * scale, angle: 0.2 }), up: true,
      behaviors: [grow(1, 2, 3, 4), fade([[0.22, 0.21, 0.21], [0.42, 0.41, 0.42]], [[0.8, 0], [0, 1]]), new ApplyForce(new QVec3(-1, 0, 0.15), new ConstantValue(0.35))],
    });
  }

  /** A small fire and its smoke (both systems, so a caller can switch them off together). */
  fire(at: THREE.Vector3, scale = 1) {
    const flame = this.system(this.batch.parent!, at, {
      life: [0.4, 0.8], speed: [0.6 * scale, 1.2 * scale], size: [0.25 * scale, 0.45 * scale], color: [1, 0.62, 0.2, 1], rate: 14 * scale, glow: true,
      shape: new ConeEmitter({ radius: 0.2 * scale, angle: 0.2 }), up: true,
      behaviors: [grow(1, 0.8, 0.5, 0.1), fade([[1, 0.85, 0.4], [1, 0.35, 0.08]], [[1, 0], [0, 1]])],
    });
    const smoke = this.system(this.batch.parent!, at.clone().add(new THREE.Vector3(0, 0.5 * scale, 0)), {
      life: [2, 3.5], speed: [0.4 * scale, 0.8 * scale], size: [0.35 * scale, 0.6 * scale], color: [0.25, 0.23, 0.22, 0.5], rate: 3 * scale,
      shape: new ConeEmitter({ radius: 0.15 * scale, angle: 0.2 }), up: true,
      behaviors: [grow(1, 2, 3, 3.5), fade([[0.3, 0.28, 0.26], [0.5, 0.5, 0.5]], [[0.5, 0], [0, 1]]), new ApplyForce(new QVec3(1, 0, 0), new ConstantValue(0.2))],
    });
    return [flame, smoke] as const;
  }

  sparkles(at: THREE.Vector3, radius = 0.7) {
    return this.system(this.batch.parent!, at, {
      life: [0.6, 1.3], speed: [0.05, 0.25], size: [0.1, 0.22], color: [1, 0.84, 0.35, 1], rate: 7, glow: true,
      shape: new SphereEmitter({ radius }),
      behaviors: [grow(0, 1, 1, 0), fade([[1, 0.9, 0.5], [1, 0.75, 0.2]], [[0, 0], [1, 0.3], [0, 1]]), new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.15))],
    });
  }

  /** Spray thrown up at a ship's bow while it sails; parented so it follows the ship. */
  bowSpray(ship: THREE.Object3D, at: THREE.Vector3) {
    return this.system(ship, at, {
      life: [0.5, 0.9], speed: [1.2, 2.4], size: [0.25, 0.55], color: [0.96, 0.99, 1, 0.75], rate: 26,
      shape: new ConeEmitter({ radius: 0.4, angle: 0.9 }), up: true,
      behaviors: [grow(0.6, 1.2, 1.6, 1.8), fade([[1, 1, 1], [0.9, 0.97, 1]], [[0.8, 0], [0, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(4))],
    });
  }

  /** Stops and drops a system (its building moved or came down). */
  remove(ps: ParticleSystem) {
    const i = this.systems.indexOf(ps);
    if (i >= 0) this.systems.splice(i, 1);
    this.batch.deleteSystem(ps);
    ps.emitter.removeFromParent();
  }

  /** Cannon blasts that can go off anywhere (drill cannons wherever the Training Grounds stand): returns `fire(at, dir)`. */
  muzzlePool(count: number, scale = 1) {
    const pool = Array.from({ length: Math.max(1, count) }, () => this.muzzleSystems(new THREE.Vector3(), scale));
    let next = 0;
    return (at: THREE.Vector3, dir: THREE.Vector3) => {
      for (const ps of pool[next++ % pool.length]!) {
        ps.emitter.position.copy(at);
        ps.emitter.lookAt(at.clone().add(dir));
        ps.emitter.updateMatrixWorld();
        ps.restart();
        ps.play();
      }
    };
  }

  /** A one-shot cannon blast: returns a trigger that fires flash + smoke at the muzzle. */
  muzzle(at: THREE.Vector3, dir: THREE.Vector3) {
    const pair = this.muzzleSystems(at);
    for (const ps of pair) ps.emitter.lookAt(at.clone().add(dir));
    return () => {
      for (const ps of pair) {
        ps.restart();
        ps.play();
      }
    };
  }

  private muzzleSystems(at: THREE.Vector3, scale = 1) {
    const flash = this.system(this.batch.parent!, at, {
      life: [0.12, 0.25], speed: [3 * scale, 6 * scale], size: [0.5 * scale, 1.1 * scale], color: [1, 0.75, 0.3, 1], burst: 14, looping: false, duration: 0.3, glow: true,
      shape: new ConeEmitter({ radius: 0.1 * scale, angle: 0.35 }),
      behaviors: [grow(1, 1.3, 0.8, 0.2), fade([[1, 0.95, 0.6], [1, 0.4, 0.1]], [[1, 0], [0, 1]])],
    });
    const smoke = this.system(this.batch.parent!, at, {
      life: [1.6, 2.8], speed: [0.6 * scale, 2.2 * scale], size: [0.6 * scale, 1.1 * scale], color: [0.85, 0.85, 0.85, 0.7], burst: 20, looping: false, duration: 0.4,
      shape: new ConeEmitter({ radius: 0.2 * scale, angle: 0.5 }),
      behaviors: [grow(1, 2, 2.8, 3.4), fade([[0.95, 0.95, 0.95], [0.7, 0.7, 0.72]], [[0.7, 0], [0, 1]]), new ApplyForce(new QVec3(0.4, 0.6, 0), new ConstantValue(0.4))],
    });
    flash.pause();
    smoke.pause();
    return [flash, smoke] as const;
  }

  /**
   * A ship's magazine going up (the trailer's sea battle): a fireball, sparks thrown high and a column of black smoke.
   * Returns `fire(at)`.
   */
  blastPool(count: number, scale = 1) {
    const pool = Array.from({ length: Math.max(1, count) }, () => {
      const at = new THREE.Vector3();
      const systems = [
        this.system(this.batch.parent!, at, {
          life: [0.55, 1.0], speed: [1.5 * scale, 4.5 * scale], size: [1.4 * scale, 2.6 * scale], color: [1, 0.72, 0.28, 1], burst: 46, looping: false, duration: 0.25, glow: true,
          shape: new SphereEmitter({ radius: 0.7 * scale }),
          behaviors: [grow(0.5, 1.3, 1.7, 1.2), fade([[1, 0.96, 0.75], [1, 0.5, 0.12], [0.5, 0.12, 0.03]], [[1, 0], [0, 1]]), new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(1.5 * scale))],
        }),
        this.system(this.batch.parent!, at, {
          life: [0.5, 1.0], speed: [3.5 * scale, 8 * scale], size: [0.1 * scale, 0.2 * scale], color: [1, 0.82, 0.42, 1], burst: 54, looping: false, duration: 0.2, glow: true,
          shape: new SphereEmitter({ radius: 0.3 * scale }),
          behaviors: [fade([[1, 0.9, 0.55], [1, 0.45, 0.1]], [[1, 0], [0, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(14))],
        }),
        this.system(this.batch.parent!, at, {
          life: [3, 4.6], speed: [1.2 * scale, 3.2 * scale], size: [1.3 * scale, 2.3 * scale], color: [0.17, 0.16, 0.15, 0.85], burst: 40, looping: false, duration: 0.7,
          shape: new ConeEmitter({ radius: 0.8 * scale, angle: 0.4 }), up: true,
          behaviors: [grow(0.7, 1.7, 2.5, 3.1), fade([[0.2, 0.18, 0.16], [0.36, 0.34, 0.33]], [[0.85, 0], [0, 1]]), new ApplyForce(new QVec3(0.15, 1, 0), new ConstantValue(0.7 * scale))],
        }),
      ];
      for (const ps of systems) ps.pause();
      return systems;
    });
    let next = 0;
    return (at: THREE.Vector3) => {
      for (const ps of pool[next++ % pool.length]!) {
        ps.emitter.position.copy(at);
        ps.emitter.updateMatrixWorld();
        ps.restart();
        ps.play();
      }
    };
  }

  /**
   * A shot striking a hull: a cloud of brown wood dust and
   * shattered chips bursting out of the side and falling, a brief spark of iron on wood, and thin smoke drifting from the
   * hole; `fiery` (fire shot) adds a flash of flame and dark smoke. Returns `fire(at, out, fiery)`.
   */
  hitPool(count: number, scale = 1) {
    const pool = Array.from({ length: Math.max(1, count) }, () => {
      const at = new THREE.Vector3();
      const dust = this.system(this.batch.parent!, at, {
        life: [0.7, 1.5], speed: [1.5 * scale, 4 * scale], size: [0.35 * scale, 0.8 * scale], color: [0.55, 0.45, 0.34, 0.75], burst: 22, looping: false, duration: 0.15,
        shape: new ConeEmitter({ radius: 0.25 * scale, angle: 0.75 }),
        behaviors: [grow(0.6, 1.4, 2.1, 2.6), fade([[0.6, 0.5, 0.38], [0.5, 0.46, 0.42]], [[0.75, 0], [0, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(1.6))],
      });
      const chips = this.system(this.batch.parent!, at, {
        life: [0.6, 1.3], speed: [4 * scale, 9 * scale], size: [0.07 * scale, 0.16 * scale], color: [0.36, 0.24, 0.14, 1], burst: 30, looping: false, duration: 0.1,
        shape: new ConeEmitter({ radius: 0.15 * scale, angle: 0.6 }),
        behaviors: [fade([[0.42, 0.29, 0.17], [0.3, 0.2, 0.12]], [[1, 0], [0.6, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(12))],
      });
      const spark = this.system(this.batch.parent!, at, {
        life: [0.06, 0.16], speed: [2 * scale, 5 * scale], size: [0.18 * scale, 0.4 * scale], color: [1, 0.85, 0.55, 1], burst: 8, looping: false, duration: 0.05, glow: true,
        shape: new ConeEmitter({ radius: 0.05 * scale, angle: 0.8 }),
        behaviors: [fade([[1, 0.9, 0.6], [1, 0.5, 0.15]], [[1, 0], [0, 1]])],
      });
      const wisp = this.system(this.batch.parent!, at, {
        life: [1.8, 3.2], speed: [0.3 * scale, 0.9 * scale], size: [0.4 * scale, 0.7 * scale], color: [0.6, 0.6, 0.6, 0.45], burst: 10, looping: false, duration: 1.4,
        shape: new ConeEmitter({ radius: 0.2 * scale, angle: 0.4 }),
        behaviors: [grow(0.8, 1.6, 2.4, 3), fade([[0.62, 0.6, 0.58], [0.75, 0.75, 0.76]], [[0.45, 0], [0, 1]]), new ApplyForce(new QVec3(0.2, 1, 0), new ConstantValue(0.6))],
      });
      const flame = this.system(this.batch.parent!, at, {
        life: [0.35, 0.7], speed: [1.5 * scale, 3.5 * scale], size: [0.7 * scale, 1.3 * scale], color: [1, 0.6, 0.2, 1], burst: 18, looping: false, duration: 0.15, glow: true,
        shape: new ConeEmitter({ radius: 0.3 * scale, angle: 0.7 }),
        behaviors: [grow(0.7, 1.3, 1.5, 1), fade([[1, 0.85, 0.45], [1, 0.35, 0.08]], [[1, 0], [0, 1]]), new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(2))],
      });
      const soot = this.system(this.batch.parent!, at, {
        life: [1.6, 2.8], speed: [0.6 * scale, 1.6 * scale], size: [0.7 * scale, 1.2 * scale], color: [0.16, 0.14, 0.13, 0.8], burst: 16, looping: false, duration: 0.6,
        shape: new ConeEmitter({ radius: 0.3 * scale, angle: 0.5 }),
        behaviors: [grow(0.8, 1.6, 2.4, 3), fade([[0.18, 0.16, 0.15], [0.32, 0.3, 0.3]], [[0.8, 0], [0, 1]]), new ApplyForce(new QVec3(0.15, 1, 0), new ConstantValue(0.8))],
      });
      const all = [dust, chips, spark, wisp, flame, soot];
      for (const ps of all) ps.pause();
      return all;
    });
    let next = 0;
    return (at: THREE.Vector3, out: THREE.Vector3, fiery = false) => {
      const set = pool[next++ % pool.length]!;
      set.forEach((ps, i) => {
        if (i >= 4 && !fiery) return;
        ps.emitter.position.copy(at);
        ps.emitter.lookAt(at.clone().add(out));
        ps.emitter.updateMatrixWorld();
        ps.restart();
        ps.play();
      });
    };
  }

  /** A one-shot water splash (cannonball landing). */
  splash(at: THREE.Vector3) {
    const ps = this.system(this.batch.parent!, at, {
      life: [0.6, 1.1], speed: [3, 5.5], size: [0.25, 0.55], color: [0.97, 1, 1, 0.9], burst: 26, looping: false, duration: 0.3,
      shape: new ConeEmitter({ radius: 0.3, angle: 0.35 }), up: true,
      behaviors: [grow(0.8, 1.2, 1.4, 1.2), fade([[1, 1, 1], [0.85, 0.95, 1]], [[0.9, 0], [0, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9))],
    });
    ps.pause();
    return () => {
      ps.restart();
      ps.play();
    };
  }

  /**
   * A pool of one-shot water bursts that can fire anywhere: `kind` "splash" (dolphins, fluke slaps) or "spout"
   * (a whale's blow: a tall, narrow column). Returns `fire(at)`.
   */
  burstPool(kind: "splash" | "spout", count: number, scale = 1) {
    const pool = Array.from({ length: Math.max(1, count) }, () => {
      const ps =
        kind === "spout"
          ? this.system(this.batch.parent!, new THREE.Vector3(), {
              life: [1.1, 1.7], speed: [6 * scale, 9 * scale], size: [0.45 * scale, 0.9 * scale], color: [0.97, 1, 1, 0.8], burst: 40, looping: false, duration: 0.5,
              shape: new ConeEmitter({ radius: 0.15 * scale, angle: 0.12 }), up: true,
              behaviors: [grow(0.8, 1.4, 1.9, 2.2), fade([[1, 1, 1], [0.9, 0.96, 1]], [[0.8, 0], [0, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(7))],
            })
          : this.system(this.batch.parent!, new THREE.Vector3(), {
              life: [0.5, 0.9], speed: [2 * scale, 3.8 * scale], size: [0.18 * scale, 0.4 * scale], color: [0.97, 1, 1, 0.9], burst: 16, looping: false, duration: 0.3,
              shape: new ConeEmitter({ radius: 0.25 * scale, angle: 0.5 }), up: true,
              behaviors: [grow(0.8, 1.2, 1.4, 1.2), fade([[1, 1, 1], [0.85, 0.95, 1]], [[0.9, 0], [0, 1]]), new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9))],
            });
      ps.pause();
      return ps;
    });
    let next = 0;
    return (at: THREE.Vector3) => {
      const ps = pool[next++ % pool.length]!;
      ps.emitter.position.copy(at);
      ps.emitter.updateMatrixWorld();
      ps.restart();
      ps.play();
    };
  }

  /** Quick dust puff (construction, footsteps on the slipway). */
  dust(at: THREE.Vector3) {
    return this.system(this.batch.parent!, at, {
      life: [0.8, 1.4], speed: [0.2, 0.6], size: [0.3, 0.6], color: [0.82, 0.72, 0.55, 0.45], rate: 3,
      shape: new PointEmitter(),
      behaviors: [grow(1, 1.6, 2, 2.2), fade([[0.85, 0.75, 0.6], [0.8, 0.7, 0.55]], [[0.45, 0], [0, 1]])],
    });
  }

  /** On/off for a looping effect: switching off stops emission and lets live particles fade (no frozen puffs). */
  toggle(ps: ParticleSystem) {
    const on = ps.emissionOverTime;
    const off = new ConstantValue(0);
    let active = true;
    return {
      emitter: ps.emitter,
      play: () => {
        if (!active) ps.emissionOverTime = on;
        active = true;
      },
      pause: () => {
        if (active) ps.emissionOverTime = off;
        active = false;
      },
    };
  }

  update(dt: number) {
    this.batch.update(dt);
  }

  dispose() {
    for (const ps of this.systems) {
      this.batch.deleteSystem(ps);
      ps.emitter.removeFromParent();
    }
    this.batch.removeFromParent();
    this.puffTex.dispose();
    this.sparkTex.dispose();
    this.smokeMat.dispose();
    this.glowMat.dispose();
  }
}
