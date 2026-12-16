// The trailer's sea battle: two pirate ships catch a navy galleon
// between them on the open sea south of the island. The pirate Galleon fires a broadside, the navy answers, then the
// Man-o'-War's three gun decks finish it: cannonballs in flight, splashes, splintering hits, fires and a magazine
// blast, the navy ship listing as it burns. Everything follows the battle clock (seconds from the first battle frame),
// so the volleys land on the score's beats (music.py: the same volley times).
import * as THREE from "three";
import type { BuiltShip } from "../../src/components/game3d/ships3d";
import type { Island3DStage } from "../../src/components/game3d/scene";
import { lay } from "../../src/components/game3d/terrain";

type V3 = [number, number, number];
type Side = 1 | -1;

/** Where the battle is fought (well clear of the island, the fishing boats and the sea lanes). */
const C = new THREE.Vector3(lay(10), 0, lay(125));
/** The ships' speed east (+x), units a second. */
const SPEED = 2.2;
export const BATTLE_LENGTH = 6;
/** Who fires when: the battle clock, the gun deck side, the gap between guns (bow to stern). Hits / misses by index. */
export const VOLLEYS = [
  { at: 0.5, from: "galleon", side: -1, step: 0.07, target: "navy", hit: (i: number) => i % 2 === 0 },
  { at: 2.0, from: "navy", side: 1, step: 0.08, target: "galleon", hit: (i: number) => i % 5 === 2 },
  { at: 3.3, from: "navy", side: -1, step: 0.06, target: "manowar", hit: () => false },
  { at: 4.0, from: "manowar", side: 1, step: 0.03, target: "navy", hit: (i: number) => i % 3 !== 1 },
] as const;
/** The navy galleon's magazine goes up (on the beat). */
export const BLAST = 5.0;

type Name = "galleon" | "navy" | "manowar";
interface Hull {
  s: BuiltShip;
  /** Station: ahead (+x) of the formation, and across (z) from the battle centre. */
  dx: number;
  z: number;
  phase: number;
  spray: { play(): void; pause(): void };
}

function rng(seed: number) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const ease = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, t)));

export function stageBattle(stage: Island3DStage) {
  const { vfx, root } = stage;
  const rnd = rng(4242);
  const below = C.clone().setY(-30);

  const make = (s: BuiltShip, dx: number, z: number, phase: number): Hull => {
    s.group.position.set(C.x + dx, 0, C.z + z);
    const spray = vfx.toggle(vfx.bowSpray(s.group, new THREE.Vector3(s.length / 2 + 0.6, 0.25, 0)));
    spray.pause();
    return { s, dx, z, phase, spray };
  };
  const hulls: Record<Name, Hull> = {
    galleon: make(stage.ship("galleon", { wake: true, crew: 3 }), 2, lay(11), 0.3),
    // the king's navy: royal-blue sides, white sails, blue pennants (no Jolly Roger)
    navy: make(stage.ship({ kind: "galleon", paint: "#2f5fa8", sail: "#f7f3ea", trim: "#e8c25a", seed: 977 }, { wake: true, crew: 3, jolly: false, blue: true }), 0, 0, 1.7),
    manowar: make(stage.ship("manowar", { wake: true, crew: 3 }), -3, -lay(12.5), 2.9),
  };
  hulls.navy.s.group.scale.setScalar(0.9);
  root.visible = false;

  // ---- where a ship is at battle time t (rocking, the kick of its own broadsides, the navy's list as it burns)
  const recoil = (name: Name, t: number) => {
    let r = 0;
    for (const v of VOLLEYS) {
      if (v.from !== name) continue;
      const d = t - v.at;
      if (d > 0) r += -v.side * 0.05 * Math.min(1, d / 0.3) * Math.exp(-d * 1.4);
    }
    return r;
  };
  const sink = (t: number) => ease((t - BLAST) / 1.0);
  const euler = new THREE.Euler();
  const pose = (name: Name, t: number) => {
    const h = hulls[name];
    const pos = new THREE.Vector3(C.x + h.dx + SPEED * t, Math.sin(t * 1.1 + h.phase) * 0.08, C.z + h.z);
    let roll = 0.02 * Math.sin(t * 0.8 + h.phase) + recoil(name, t);
    if (name === "navy") {
      roll -= 0.24 * sink(t);
      pos.y -= 0.8 * sink(t);
    }
    euler.set(roll, 0, 0.02 * Math.sin(t * 0.6 + h.phase), "YXZ");
    return { pos, quat: new THREE.Quaternion().setFromEuler(euler) };
  };
  const matrixAt = (name: Name, t: number) => {
    const p = pose(name, t);
    return new THREE.Matrix4().compose(p.pos, p.quat, hulls[name].s.group.scale);
  };
  const worldAt = (name: Name, t: number, local: THREE.Vector3) => local.clone().applyMatrix4(matrixAt(name, t));
  const dirAt = (name: Name, t: number, side: Side) => new THREE.Vector3(0, 0, side).applyQuaternion(pose(name, t).quat);

  // ---- effects: gun flashes and smoke, hit flashes, splashes, splinters, fires on the navy's deck, the blast
  const gunfire = vfx.muzzlePool(56, 1.25);
  const impact = vfx.muzzlePool(24, 1.9);
  const blast = vfx.blastPool(2, 2.4);
  const splash = vfx.burstPool("splash", 28, 2.1);
  const FIRE_AT: V3[] = [
    [-2.6, 2.0, 0.7],
    [2.2, 1.9, -0.8],
    [4.4, 2.3, 0.2],
    [-5.0, 3.0, -0.2],
    [0.2, 1.9, 0.9],
    [-0.8, 2.0, -0.6],
  ];
  const fires = FIRE_AT.map(([x, y, z], i) => {
    const [flame, smoke] = vfx.fire(below, i === 5 ? 4.6 : 3.4);
    const f = vfx.toggle(flame);
    const sm = vfx.toggle(smoke);
    f.pause();
    sm.pause();
    return { local: new THREE.Vector3(x, y, z), flame, smoke, f, sm, on: false };
  });
  const light = (i: number) => {
    const fr = fires[i]!;
    fr.on = true;
    fr.f.play();
    fr.sm.play();
  };

  const ballGeo = new THREE.SphereGeometry(0.2, 10, 8);
  const ballMat = new THREE.MeshStandardMaterial({ color: "#1b1b1d", roughness: 0.35, metalness: 0.6 });
  const trailGeo = new THREE.SphereGeometry(1, 8, 6);
  const TRAIL = 6;
  const trailMats = Array.from({ length: TRAIL }, (_, k) => new THREE.MeshBasicMaterial({ color: "#f3f1ec", transparent: true, opacity: 0.42 * (1 - k / TRAIL), depthWrite: false }));
  const splinterGeo = new THREE.BoxGeometry(0.42, 0.09, 0.14);
  const splinterMat = new THREE.MeshStandardMaterial({ color: "#7c4b29", roughness: 0.8, flatShading: true });

  interface Ball {
    t0: number;
    t1: number;
    p0: THREE.Vector3;
    p1: THREE.Vector3;
    arc: number;
    mesh: THREE.Mesh;
    trail: THREE.Mesh[];
  }
  interface Splinter {
    t0: number;
    p0: THREE.Vector3;
    v: THREE.Vector3;
    spin: THREE.Vector3;
    mesh: THREE.Mesh;
  }
  const balls: Ball[] = [];
  const splinters: Splinter[] = [];
  const events: { t: number; run: () => void }[] = [];
  /** Sounds for the score (music.py mixes a cannon, a splintering hit, a splash or the blast at each). */
  const cues: { t: number; kind: "gun" | "hit" | "splash" | "blast"; at: THREE.Vector3 }[] = [];
  const splintersAt = (t0: number, at: THREE.Vector3, out: THREE.Vector3, count: number, power = 1) => {
    for (let i = 0; i < count; i++) {
      const v = out.clone().multiplyScalar((2.5 + rnd() * 4) * power).add(new THREE.Vector3((rnd() - 0.5) * 4 * power, (3 + rnd() * 5) * power, (rnd() - 0.5) * 2));
      const mesh = new THREE.Mesh(splinterGeo, splinterMat);
      mesh.visible = false;
      mesh.castShadow = true;
      mesh.scale.setScalar(0.6 + rnd() * 0.9);
      root.add(mesh);
      splinters.push({ t0, p0: at.clone(), v, spin: new THREE.Vector3(rnd() * 14 - 7, rnd() * 14 - 7, rnd() * 14 - 7), mesh });
    }
  };

  // every volley, gun by gun: a flash and smoke at the muzzle, a ball on its arc, then a splash or a splintering hit
  let navyHits = 0;
  const NAVY_FIRES: Record<number, number> = { 1: 0, 3: 1, 9: 2, 13: 4, 17: 3 };
  for (const v of VOLLEYS) {
    const from = hulls[v.from];
    const guns = from.s.guns.filter((g) => g.side === v.side);
    const target = hulls[v.target];
    const facing = -v.side as Side; // the target's side that faces the guns
    const targetGuns = target.s.guns.filter((g) => g.side === facing);
    guns.forEach((g, i) => {
      const tf = v.at + i * v.step;
      const muzzle = worldAt(v.from, tf, g.at);
      const dir = dirAt(v.from, tf, v.side);
      events.push({ t: tf, run: () => gunfire(muzzle, dir) });
      cues.push({ t: tf, kind: "gun", at: muzzle });
      const hit = v.hit(i);
      // the landing point: on the target's facing hull (hits), or in the sea short of it or beyond (misses)
      const len = target.s.length * 0.42;
      const local = hit
        ? targetGuns[Math.floor(rnd() * targetGuns.length)]!.at.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.6, 0.25 + rnd() * 0.5, 0))
        : new THREE.Vector3((rnd() - 0.5) * 2 * len, 0, rnd() < 0.6 ? facing * (2.4 + rnd() * 4.5) : -facing * (2.6 + rnd() * 3.5));
      const dist0 = muzzle.distanceTo(worldAt(v.target, tf, local));
      const t1 = tf + Math.max(0.42, dist0 / 24);
      const p1 = worldAt(v.target, t1, local);
      if (!hit) p1.y = 0.05;
      const mesh = new THREE.Mesh(ballGeo, ballMat);
      mesh.visible = false;
      const trail = trailMats.map((m, k) => {
        const tr = new THREE.Mesh(trailGeo, m);
        tr.scale.setScalar(0.17 - k * 0.018);
        tr.visible = false;
        root.add(tr);
        return tr;
      });
      root.add(mesh);
      balls.push({ t0: tf, t1, p0: muzzle, p1, arc: 0.6 + dist0 * 0.07, mesh, trail });
      cues.push({ t: t1, kind: hit ? "hit" : "splash", at: p1 });
      if (hit) {
        const out = dirAt(v.target, t1, facing);
        events.push({ t: t1, run: () => impact(p1, out) });
        splintersAt(t1, p1, out, 6);
        if (v.target === "navy") {
          const fire = NAVY_FIRES[navyHits++];
          if (fire !== undefined) events.push({ t: t1, run: () => light(fire) });
        }
      } else events.push({ t: t1, run: () => splash(p1) });
    });
  }
  // the navy's magazine: a fireball out of its waist, wreckage flung high, the big fire amidships
  {
    const at = worldAt("navy", BLAST, new THREE.Vector3(-0.8, 2.2, 0));
    events.push({ t: BLAST, run: () => blast(at) });
    events.push({ t: BLAST + 0.12, run: () => blast(at.clone().add(new THREE.Vector3(2.2, 0.8, -0.6))) });
    events.push({ t: BLAST, run: () => light(5) });
    cues.push({ t: BLAST, kind: "blast", at });
    splintersAt(BLAST, at, new THREE.Vector3(0, 0.6, -0.8), 26, 1.5);
  }
  events.sort((a, b) => a.t - b.t);

  let next = 0;
  let last = -1;
  const tmp = new THREE.Vector3();
  return {
    centre: C,
    cues: cues.sort((a, b) => a.t - b.t),
    /** Where the navy galleon is at battle time t (for cameras). */
    navyAt: (t: number) => pose("navy", t).pos,
    /** Shows or hides the battle (outside its shots, nothing of it is on screen or emitting). */
    show(on: boolean) {
      root.visible = on;
      for (const h of Object.values(hulls)) {
        if (on) h.spray.play();
        else h.spray.pause();
      }
      if (!on)
        for (const fr of fires) {
          fr.f.pause();
          fr.sm.pause();
        }
    },
    /** Battle time t: the ships, the effects that start by now, the balls and splinters in the air. */
    update(t: number) {
      if (t < last) {
        next = 0;
        for (const fr of fires) fr.on = false;
      }
      last = t;
      for (const name of Object.keys(hulls) as Name[]) {
        const p = pose(name, t);
        const g = hulls[name].s.group;
        g.position.copy(p.pos);
        g.quaternion.copy(p.quat);
        g.updateMatrixWorld(true);
      }
      while (next < events.length && events[next]!.t <= t) events[next++]!.run();
      for (const fr of fires) {
        if (!fr.on) continue;
        const w = worldAt("navy", t, fr.local);
        fr.flame.emitter.position.copy(w);
        fr.smoke.emitter.position.copy(w).y += 1.7;
      }
      for (const b of balls) {
        const s = (t - b.t0) / (b.t1 - b.t0);
        const flying = s >= 0 && s < 1;
        b.mesh.visible = flying;
        if (flying) b.mesh.position.lerpVectors(b.p0, b.p1, s).y += 4 * b.arc * s * (1 - s);
        b.trail.forEach((tr, k) => {
          const sk = s - (k + 1) * 0.035;
          tr.visible = flying && sk > 0;
          if (tr.visible) tr.position.lerpVectors(b.p0, b.p1, sk).y += 4 * b.arc * sk * (1 - sk);
        });
      }
      for (const sp of splinters) {
        const d = t - sp.t0;
        const y = sp.p0.y + sp.v.y * d - 7 * d * d;
        sp.mesh.visible = d >= 0 && d < 1.6 && y > -0.2;
        if (!sp.mesh.visible) continue;
        tmp.copy(sp.p0).addScaledVector(sp.v, d);
        sp.mesh.position.set(tmp.x, y, tmp.z);
        sp.mesh.rotation.set(sp.spin.x * d, sp.spin.y * d, sp.spin.z * d);
      }
    },
  };
}
