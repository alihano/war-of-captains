/**
 * Sea life and small craft for the 3D island: humpback whales that surface, blow and fluke-dive; pods of leaping
 * dolphins; gulls circling over fishing boats; a fishing net with floats. Models are procedural (lathe bodies, flat
 * fins) and painted with vertex colours; behaviours are simple time-based cycles (no physics).
 */
import * as THREE from "three";
import { Kit, mat, triangles, type PaintFn } from "./models";
import { rng } from "./noise";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const col = (hex: string) => new THREE.Color(hex);
const ease = (t: number) => t * t * (3 - 2 * t);

/** Dark back, pale belly, gentle mottling — for whales and dolphins. */
const cetaceanPaint = (back: string, belly: string): PaintFn => {
  const b = col(back);
  const w = col(belly);
  return (p, n, out) => {
    out.copy(b).lerp(w, THREE.MathUtils.smoothstep(-n.y, 0.05, 0.45));
    out.multiplyScalar(0.92 + 0.1 * Math.sin(p.x * 3.1 + p.z * 2.3));
  };
};

/** Lathe body along +x (snout forward), centred on its middle. */
function body(profile: [number, number][], radial: number, squashY: number, squashZ: number) {
  const len = profile[profile.length - 1]![1];
  const g = new THREE.LatheGeometry(
    profile.map(([r, x]) => new THREE.Vector2(r, x)),
    radial,
  );
  g.rotateZ(-Math.PI / 2);
  g.scale(1, squashY, squashZ);
  g.translate(-len / 2, 0, 0);
  return g;
}

/** A humpback: long body, pleated pale throat, very long pectoral fins, broad flukes. ~8.7 long. */
export function whaleGeometry(seed: number) {
  const k = new Kit();
  const back = "#3c4856";
  const paint = cetaceanPaint(back, "#cfd6db");
  k.add(body([[0.06, 0], [0.22, 0.5], [0.45, 1.5], [0.8, 2.8], [1.1, 4.2], [1.2, 5.5], [1.1, 6.6], [0.85, 7.6], [0.5, 8.3], [0.12, 8.7]], 14, 0.82, 0.92), paint, undefined, 0.05, seed);
  const dark = col(back);
  const pale = col("#dfe4e7");
  const tris: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color][] = [];
  for (const s of [-1, 1]) {
    // flukes (horizontal), notched in the middle
    tris.push([V(-4.2, 0, 0.12 * s), V(-5.7, 0.05, 1.8 * s), V(-5.15, 0, 0.0), dark]);
    tris.push([V(-4.2, 0, 0.12 * s), V(-5.15, 0, 0), V(-4.5, 0, 0), dark]);
    // long pectoral fins, white-edged underneath
    tris.push([V(1.5, -0.45, 0.85 * s), V(0.5, -0.5, 0.95 * s), V(-0.9, -1.15, 3.1 * s), dark]);
    tris.push([V(1.5, -0.5, 0.86 * s), V(-0.9, -1.2, 3.1 * s), V(0.2, -0.75, 1.6 * s), pale]);
  }
  // small dorsal hump
  tris.push([V(-1.6, 0.88, 0), V(-0.6, 0.98, 0), V(-1.0, 1.25, 0), dark]);
  k.add(triangles(tris), "keep", undefined, 0.03, seed + 1);
  for (const s of [-1, 1]) k.add(new THREE.SphereGeometry(0.07, 6, 4), "#0d0f12", mat(3.35, -0.18, 0.83 * s));
  return k.build();
}

/** A bottlenose dolphin, ~2.4 long. */
export function dolphinGeometry(seed: number) {
  const k = new Kit();
  const back = "#5b6d7e";
  k.add(body([[0.03, 0], [0.12, 0.3], [0.26, 0.9], [0.34, 1.4], [0.3, 1.8], [0.2, 2.1], [0.1, 2.3], [0.04, 2.45]], 10, 0.9, 0.85), cetaceanPaint(back, "#e2e8eb"), undefined, 0.04, seed);
  const dark = col(back);
  const tris: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Color][] = [
    [V(-0.35, 0.28, 0), V(0.25, 0.3, 0), V(-0.35, 0.7, 0), dark],
  ];
  for (const s of [-1, 1]) {
    tris.push([V(-1.15, 0, 0.05 * s), V(-1.55, 0.02, 0.48 * s), V(-1.3, 0, 0), dark]);
    tris.push([V(0.45, -0.18, 0.25 * s), V(0.15, -0.2, 0.28 * s), V(-0.1, -0.35, 0.62 * s), dark]);
  }
  k.add(triangles(tris), "keep", undefined, 0.03, seed + 1);
  return k.build();
}

/** A gull: white body, grey-topped wings (two separate meshes so they can flap). */
export function gullParts() {
  const bodyK = new Kit();
  bodyK.add(new THREE.SphereGeometry(0.16, 6, 4), "#f4f4f2", mat(0, 0, 0, 0, 0, 0, 2.2, 0.8, 0.9));
  bodyK.add(new THREE.ConeGeometry(0.04, 0.14, 4), "#e8a33c", mat(0.42, 0, 0, 0, 0, -Math.PI / 2));
  bodyK.add(new THREE.BoxGeometry(0.22, 0.03, 0.2), "#dcdcdc", mat(-0.38, 0, 0));
  const wing = triangles([
    [V(0.15, 0, 0), V(-0.15, 0, 0), V(-0.05, 0.02, 0.85), col("#cfd4d8")],
    [V(-0.05, 0.02, 0.85), V(0.08, 0.02, 0.75), V(0.15, 0, 0), col("#3b4248")],
  ]);
  const wingK = new Kit();
  wingK.add(wing, "keep");
  return { body: bodyK.build(), wing: wingK.build() };
}

/** Fishing net hanging off a boat's side into the water (lines), plus floats on the surface. */
export function fishingNet(seed: number) {
  const r = rng(seed);
  const lines: number[] = [];
  const cols = 9;
  const rows = 6;
  const pt = (i: number, j: number) => {
    const u = i / cols;
    const v = j / rows;
    return V(-1.4 + u * 2.8, 0.6 - v * 2.4 - Math.sin(Math.PI * u) * 0.5 * v, 1.0 + v * 1.6 + Math.sin(Math.PI * u) * 0.3);
  };
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i < cols; i++) {
      const a = pt(i, j);
      const b = pt(i + 1, j);
      lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  for (let i = 0; i <= cols; i++)
    for (let j = 0; j < rows; j++) {
      const a = pt(i, j);
      const b = pt(i, j + 1);
      lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  const net = new THREE.BufferGeometry();
  net.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  const floats = new Kit();
  for (let i = 0; i < 9; i++) {
    const a = -0.9 + (i / 8) * 1.8;
    floats.add(new THREE.SphereGeometry(0.13, 6, 4), i % 2 ? "#e8592b" : "#f2c94c", mat(Math.sin(a) * 3.2, 0.02, 1.2 + Math.cos(a) * 3.2 + r() * 0.2));
  }
  return { net, floats: floats.build() };
}

type Fx = (at: THREE.Vector3) => void;

/** A whale cruising a wide circle: mostly submerged, it surfaces, blows twice, then arches and lifts its flukes. */
export class Whale {
  readonly root = new THREE.Group();
  private lastCycle = -1;
  private blown = 0;
  private slapped = false;
  private readonly tmp = new THREE.Vector3();

  constructor(
    mesh: THREE.Object3D,
    private readonly c: { x: number; z: number; r: number; speed: number; start: number; cycle: number; offset: number },
    private readonly fx: { spout: Fx; splash: Fx },
  ) {
    this.root.add(mesh);
  }

  update(t: number) {
    const { x, z, r, speed, start, cycle, offset } = this.c;
    const a = start + (t * speed) / r;
    const heading = Math.atan2(-Math.cos(a), -Math.sin(a));
    const n = Math.floor((t + offset) / cycle);
    const p = ((t + offset) % cycle) / cycle;
    if (n !== this.lastCycle) {
      this.lastCycle = n;
      this.blown = 0;
      this.slapped = false;
    }
    let y = -3.2;
    let pitch = 0;
    if (p >= 0.5 && p < 0.6) {
      const u = ease((p - 0.5) / 0.1);
      y = THREE.MathUtils.lerp(-3.2, -0.42, u);
      pitch = 0.14 * Math.sin(Math.PI * u);
    } else if (p >= 0.6 && p < 0.8) {
      y = -0.42 + Math.sin(t * 1.4) * 0.07;
      pitch = Math.sin(t * 1.1) * 0.03;
    } else if (p >= 0.8 && p < 0.92) {
      // arch nose-down first (the flukes rise clear of the water), then slide under
      const u = (p - 0.8) / 0.12;
      pitch = -0.72 * ease(Math.min(1, u * 2));
      y = u < 0.55 ? THREE.MathUtils.lerp(-0.42, -1.3, ease(u / 0.55)) : THREE.MathUtils.lerp(-1.3, -4.6, ease((u - 0.55) / 0.45));
    } else if (p >= 0.92) {
      const u = (p - 0.92) / 0.08;
      pitch = -0.72 * (1 - ease(u));
      y = THREE.MathUtils.lerp(-4.6, -3.2, ease(u));
    }
    this.root.position.set(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
    this.root.rotation.set(0, heading, pitch, "YZX");
    // blows while surfaced, a fluke splash as it dives
    const blowAt = [0.63, 0.72];
    if (this.blown < blowAt.length && p >= blowAt[this.blown]!) {
      this.fx.spout(this.root.localToWorld(this.tmp.set(3.0, 1.0, 0)).setY(0.6));
      this.blown++;
    }
    if (!this.slapped && p >= 0.88) {
      this.fx.splash(this.root.localToWorld(this.tmp.set(-4.8, 0, 0)).setY(0.05));
      this.slapped = true;
    }
  }
}

/** A pod of dolphins swimming an ellipse; each one leaps in turn, with a splash out and back in. */
export class DolphinPod {
  readonly root = new THREE.Group();
  private readonly members: { obj: THREE.Object3D; along: number; side: number; period: number; phase: number; wasUp: boolean }[] = [];

  constructor(
    meshes: THREE.Object3D[],
    private readonly c: { x: number; z: number; rx: number; rz: number; speed: number; start: number },
    private readonly splash: Fx,
    seed: number,
  ) {
    const r = rng(seed);
    meshes.forEach((obj, i) => {
      this.root.add(obj);
      this.members.push({ obj, along: -i * 1.6 - r() * 0.6, side: (i % 2 ? 1 : -1) * (0.4 + r() * 1.1), period: 3.2 + r() * 2.2, phase: r() * 5, wasUp: false });
    });
  }

  update(t: number) {
    const { x, z, rx, rz, speed, start } = this.c;
    const avgR = (rx + rz) / 2;
    for (const m of this.members) {
      const a = start + (t * speed + m.along) / avgR;
      const px = x + Math.cos(a) * rx;
      const pz = z + Math.sin(a) * rz;
      const dx = -Math.sin(a) * rx;
      const dz = Math.cos(a) * rz;
      const len = Math.hypot(dx, dz);
      const heading = Math.atan2(-dz, dx);
      const lx = (-dz / len) * m.side;
      const lz = (dx / len) * m.side;
      // leap: 1.1 s parabola every `period` seconds
      const cyc = (t + m.phase) % m.period;
      const jump = 1.1;
      let y = -0.45 + Math.sin(t * 3 + m.phase) * 0.05;
      let pitch = 0;
      const up = cyc < jump;
      if (up) {
        const u = cyc / jump;
        y = -0.45 + 4 * 1.5 * u * (1 - u);
        pitch = Math.atan((4 * 1.5 * (1 - 2 * u)) / jump / (speed * 1.2));
      }
      if (up !== m.wasUp) this.splash(new THREE.Vector3(px + lx, 0.05, pz + lz));
      m.wasUp = up;
      m.obj.position.set(px + lx, y, pz + lz);
      m.obj.rotation.set(0, heading, pitch, "YZX");
    }
  }
}

/** Gulls circling over a point, flapping and gliding. */
export class GullFlock {
  readonly root = new THREE.Group();
  private readonly birds: { g: THREE.Group; l: THREE.Object3D; r: THREE.Object3D; rad: number; h: number; speed: number; phase: number }[] = [];

  constructor(parts: { body: THREE.BufferGeometry; wing: THREE.BufferGeometry }, material: THREE.Material, centre: THREE.Vector3, count: number, seed: number) {
    const r = rng(seed);
    this.root.position.copy(centre);
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(parts.body, material));
      const l = new THREE.Mesh(parts.wing, material);
      const rw = new THREE.Mesh(parts.wing, material);
      rw.scale.z = -1;
      g.add(l, rw);
      this.root.add(g);
      this.birds.push({ g, l, r: rw, rad: 2.5 + r() * 3, h: 5 + r() * 3, speed: (0.5 + r() * 0.4) * (r() < 0.3 ? -1 : 1), phase: r() * 6.28 });
    }
  }

  update(t: number) {
    for (const b of this.birds) {
      const a = b.phase + t * b.speed;
      b.g.position.set(Math.cos(a) * b.rad, b.h + Math.sin(t * 0.7 + b.phase) * 0.4, Math.sin(a) * b.rad);
      b.g.rotation.set(Math.sign(b.speed) * 0.35, Math.atan2(-Math.cos(a), -Math.sin(a)) + (b.speed < 0 ? Math.PI : 0), 0, "YXZ");
      const flap = Math.sin(t * 7 + b.phase) > 0.2 ? Math.sin(t * 14 + b.phase) * 0.6 : 0.12;
      b.l.rotation.x = -flap;
      b.r.rotation.x = flap;
    }
  }
}
