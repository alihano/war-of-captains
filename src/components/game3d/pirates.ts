/**
 * Low-poly animated pirates. Each pirate is a body (torso, head, hat, gear) plus two legs and two arms on hip/shoulder
 * pivots, so walking, idling and hammering are simple rotations. Pirates face +z in their local frame.
 */
import * as THREE from "three";
import { Kit, mat } from "./models";
import { rng } from "./noise";

/**
 * Shipboard jobs in battle: "gun" works a gun through firing, sponging,
 * loading, ramming and running out (in step with its broadside when `root.userData.cycle` is set: 0 just fired … 1
 * loaded); "haul" heaves on a rope; "carry" fetches round shot to the guns along `root.userData.path` ({ a, b }).
 */
export type PirateMode = "walk" | "idle" | "work" | "fight" | "chop" | "gun" | "haul" | "carry";
export type PirateGear = boolean | "axe" | "hammer" | "rammer" | "ball";

export interface Pirate {
  root: THREE.Group;
  body: THREE.Group;
  legs: [THREE.Object3D, THREE.Object3D];
  arms: [THREE.Object3D, THREE.Object3D];
  phase: number;
  geometries: THREE.BufferGeometry[];
  /** A carried thing that comes and goes (the carrier's round shot). */
  prop?: THREE.Object3D;
}

const SKIN = ["#eab98f", "#c98d63", "#8d5a3b", "#f2cba6", "#a8704a"];
const SHIRT = ["#f2ece0", "#c8322b", "#2f5d7a", "#e7d9b8", "#3c6e47", "#7a2e5a"];
const VEST = ["#3a2a1e", "#5a1f1a", "#22303a", "#4a3a20"];
const PANTS = ["#3b3f4a", "#6b4a2e", "#2c2c33", "#7a6a55", "#5a4a8a"];
const HAT = ["#1d1a17", "#3a2a1e", "#5a1f1a"];
const BANDANA = ["#c8322b", "#2f5d7a", "#d9a83e", "#f2ece0"];
const CIVIL = ["#f2ece0", "#8fb3d9", "#e9a3b5", "#c9e0b0", "#f3d38a", "#b9a3d9"];
const pick = <T,>(a: readonly T[], r: () => number) => a[Math.floor(r() * a.length)]!;

/**
 * `armed`: holds a cutlass in the right hand (training and sparring pirates), a woodcutter's axe, a builder's hammer, a
 * gun's rammer, or carries a round shot in both hands.
 * `civilian`: a passenger or fisherfolk — no weapons, eyepatch or vest; straw hat or bonnet; some wear a long dress.
 */
export function createPirate(seed: number, material: THREE.Material, captain = false, armed: PirateGear = false, civilian = false): Pirate {
  const r = rng(seed * 977 + 13);
  const skin = pick(SKIN, r);
  const shirt = captain ? "#7a1f1a" : civilian ? pick(CIVIL, r) : pick(SHIRT, r);
  const pants = pick(PANTS, r);
  if (civilian) return civilianPirate(seed, material, r, skin, shirt, pants);
  const geometries: THREE.BufferGeometry[] = [];
  const mesh = (g: THREE.BufferGeometry) => {
    geometries.push(g);
    const m = new THREE.Mesh(g, material);
    m.castShadow = true;
    return m;
  };

  // body: torso, vest, belt, head, face, hat, gear
  const b = new Kit();
  b.add(new THREE.CylinderGeometry(0.2, 0.16, 0.6, 7), shirt, mat(0, 1.06, 0, 0, 0, 0, 1, 1, 0.72), 0.05, seed);
  if (r() < 0.6 || captain) for (const sx of [-1, 1]) b.add(new THREE.BoxGeometry(0.13, 0.52, 0.05), captain ? "#3a1410" : pick(VEST, r), mat(sx * 0.11, 1.07, 0.12, 0, 0, sx * -0.08));
  if (captain) {
    b.add(new THREE.CylinderGeometry(0.24, 0.3, 0.45, 8), "#5a1210", mat(0, 0.86, -0.02, 0, 0, 0, 1, 1, 0.75), 0.05);
    for (let i = 0; i < 3; i++) b.add(new THREE.SphereGeometry(0.025, 5, 3), "#dcaa3f", mat(0.05, 1.2 - i * 0.12, 0.15));
  }
  b.add(new THREE.CylinderGeometry(0.175, 0.175, 0.08, 8), "#3a2416", mat(0, 0.8, 0, 0, 0, 0, 1, 1, 0.75));
  b.add(new THREE.BoxGeometry(0.08, 0.07, 0.03), "#dcaa3f", mat(0, 0.8, 0.135));
  if (r() < 0.4) b.add(new THREE.BoxGeometry(0.06, 0.32, 0.04), "#c8322b", mat(0.14, 0.7, 0.1, 0, 0, 0.2));
  b.add(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 6), skin, mat(0, 1.39, 0));
  b.add(new THREE.IcosahedronGeometry(0.15, 1), skin, mat(0, 1.53, 0, 0, 0, 0, 1, 1.08, 1));
  b.add(new THREE.BoxGeometry(0.04, 0.05, 0.05), skin, mat(0, 1.52, 0.15));
  const patch = r() < 0.25;
  for (const sx of [-1, 1]) b.add(new THREE.BoxGeometry(0.035, 0.035, 0.02), "#1a1410", mat(sx * 0.055, 1.56, 0.135));
  if (patch) {
    b.add(new THREE.BoxGeometry(0.07, 0.06, 0.03), "#111111", mat(0.055, 1.56, 0.145));
    b.add(new THREE.TorusGeometry(0.152, 0.008, 3, 12), "#111111", mat(0, 1.58, 0, Math.PI / 2 - 0.25, 0, 0));
  }
  if (r() < 0.5 || captain) b.add(new THREE.BoxGeometry(0.2, 0.12, 0.08), r() < 0.5 ? "#2a1a10" : "#7a3a1a", mat(0, 1.43, 0.1), 0.05);
  const hatKind = captain ? 2 : Math.floor(r() * 3);
  if (hatKind === 0) {
    const c = pick(HAT, r);
    b.add(new THREE.CylinderGeometry(0.3, 0.3, 0.05, 3), c, mat(0, 1.66, 0.02, 0, Math.PI / 6, 0));
    b.add(new THREE.CylinderGeometry(0.13, 0.16, 0.14, 8), c, mat(0, 1.72, 0));
  } else if (hatKind === 1) {
    const c = pick(BANDANA, r);
    b.add(new THREE.SphereGeometry(0.158, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), c, mat(0, 1.55, 0));
    b.add(new THREE.BoxGeometry(0.08, 0.14, 0.04), c, mat(0.04, 1.47, -0.16, 0.4, 0, 0.3));
  } else {
    b.add(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 3), "#141210", mat(0, 1.67, 0.02, 0, Math.PI / 6, 0));
    b.add(new THREE.CylinderGeometry(0.405, 0.405, 0.03, 3), "#dcaa3f", mat(0, 1.665, 0.02, 0, Math.PI / 6, 0));
    b.add(new THREE.CylinderGeometry(0.15, 0.17, 0.2, 8), "#141210", mat(0, 1.76, 0));
    b.add(new THREE.BoxGeometry(0.05, 0.05, 0.42), "#e8e2d4", mat(-0.12, 1.85, -0.05, 0.6, 0, 0.3));
  }
  if (r() < 0.45 || captain) {
    b.add(new THREE.BoxGeometry(0.04, 0.65, 0.02), "#c9ccd1", mat(-0.21, 0.55, 0.05, 0.25, 0, 0));
    b.add(new THREE.BoxGeometry(0.14, 0.04, 0.06), "#dcaa3f", mat(-0.21, 0.88, 0.0));
  }
  if (captain) {
    // a parrot on the shoulder
    b.add(new THREE.IcosahedronGeometry(0.08, 0), "#2fa84f", mat(0.22, 1.42, 0, 0, 0, 0, 0.8, 1.2, 0.8));
    b.add(new THREE.IcosahedronGeometry(0.05, 0), "#d93a2b", mat(0.22, 1.54, 0.02));
    b.add(new THREE.ConeGeometry(0.025, 0.06, 4), "#f2c94c", mat(0.22, 1.54, 0.07, Math.PI / 2, 0, 0));
    b.add(new THREE.BoxGeometry(0.05, 0.16, 0.04), "#2c6fd1", mat(0.22, 1.3, -0.06, -0.4, 0, 0));
  }
  const body = new THREE.Group();
  body.add(mesh(b.build()));

  const limb = (len: number, rad: number, color: string, end: (k: Kit) => void) => {
    const k = new Kit();
    k.add(new THREE.CylinderGeometry(rad, rad * 0.85, len, 6), color, mat(0, -len / 2, 0), 0.05);
    end(k);
    const pivot = new THREE.Group();
    pivot.add(mesh(k.build()));
    return pivot;
  };
  const legs = [-1, 1].map((sx) => {
    const leg = limb(0.62, 0.085, pants, (k) => {
      k.add(new THREE.BoxGeometry(0.15, 0.17, 0.27), "#1f1712", mat(0, -0.68, 0.04));
      k.add(new THREE.CylinderGeometry(0.095, 0.09, 0.12, 6), "#2a1e16", mat(0, -0.55, 0));
    });
    leg.position.set(sx * 0.1, 0.78, 0);
    return leg;
  }) as [THREE.Group, THREE.Group];
  const arms = [-1, 1].map((sx) => {
    const arm = limb(0.52, 0.065, shirt, (k) => {
      k.add(new THREE.IcosahedronGeometry(0.065, 0), skin, mat(0, -0.56, 0));
      if (armed === "hammer" && sx > 0) {
        k.add(new THREE.BoxGeometry(0.035, 0.035, 0.42), "#8a6038", mat(0, -0.6, 0.18));
        k.add(new THREE.BoxGeometry(0.16, 0.08, 0.08), "#4a4d52", mat(0, -0.6, 0.38));
      } else if (armed === "axe" && sx > 0) {
        k.add(new THREE.BoxGeometry(0.04, 0.04, 0.78), "#8a6038", mat(0, -0.6, 0.3));
        k.add(new THREE.BoxGeometry(0.03, 0.2, 0.14), "#9aa0a6", mat(0, -0.66, 0.64));
      } else if (armed === "rammer" && sx > 0) {
        // the rammer: a long staff with a sponge head
        k.add(new THREE.BoxGeometry(0.035, 0.035, 1.25), "#8a6038", mat(0, -0.6, 0.5));
        k.add(new THREE.CylinderGeometry(0.06, 0.06, 0.16, 6), "#3a2a1e", mat(0, -0.6, 1.15, Math.PI / 2, 0, 0));
      } else if (armed === "ball") {
        // (the round shot is carried in front, added below)
      } else if (armed && sx > 0) {
        k.add(new THREE.BoxGeometry(0.035, 0.06, 0.72), "#d3d7dc", mat(0, -0.6, 0.42));
        k.add(new THREE.BoxGeometry(0.16, 0.05, 0.04), "#dcaa3f", mat(0, -0.6, 0.06));
      }
    });
    arm.position.set(sx * 0.25, 1.3, 0);
    arm.rotation.z = sx * 0.12;
    return arm;
  }) as [THREE.Group, THREE.Group];

  const root = new THREE.Group();
  root.add(body, ...legs, ...arms);
  let prop: THREE.Object3D | undefined;
  if (armed === "ball") {
    const k = new Kit();
    k.add(new THREE.SphereGeometry(0.12, 8, 6), "#26282c", mat(0, 0, 0));
    prop = mesh(k.build());
    prop.position.set(0, 0.98, 0.43);
    root.add(prop);
  }
  return { root, body, legs, arms, phase: r() * Math.PI * 2, geometries, prop };
}

function civilianPirate(seed: number, material: THREE.Material, r: () => number, skin: string, shirt: string, pants: string): Pirate {
  const geometries: THREE.BufferGeometry[] = [];
  const mesh = (g: THREE.BufferGeometry) => {
    geometries.push(g);
    const m = new THREE.Mesh(g, material);
    m.castShadow = true;
    return m;
  };
  const dress = r() < 0.45;
  const b = new Kit();
  b.add(new THREE.CylinderGeometry(0.19, 0.16, 0.6, 7), shirt, mat(0, 1.06, 0, 0, 0, 0, 1, 1, 0.72), 0.05, seed);
  if (dress) b.add(new THREE.CylinderGeometry(0.17, 0.36, 0.9, 9), shirt, mat(0, 0.47, 0), 0.05, seed + 1);
  else b.add(new THREE.CylinderGeometry(0.175, 0.175, 0.08, 8), "#5a4632", mat(0, 0.8, 0, 0, 0, 0, 1, 1, 0.75));
  b.add(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 6), skin, mat(0, 1.39, 0));
  b.add(new THREE.IcosahedronGeometry(0.15, 1), skin, mat(0, 1.53, 0, 0, 0, 0, 1, 1.08, 1));
  b.add(new THREE.BoxGeometry(0.04, 0.05, 0.05), skin, mat(0, 1.52, 0.15));
  for (const sx of [-1, 1]) b.add(new THREE.BoxGeometry(0.035, 0.035, 0.02), "#1a1410", mat(sx * 0.055, 1.56, 0.135));
  if (r() < 0.6) {
    // wide straw hat
    b.add(new THREE.CylinderGeometry(0.34, 0.36, 0.03, 12), "#d9b66a", mat(0, 1.66, 0), 0.06, seed + 2);
    b.add(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 10), "#d1ab5e", mat(0, 1.73, 0));
    b.add(new THREE.CylinderGeometry(0.162, 0.162, 0.04, 10), r() < 0.5 ? "#c8322b" : "#2f5d7a", mat(0, 1.68, 0));
  } else b.add(new THREE.SphereGeometry(0.165, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), pick(CIVIL, r), mat(0, 1.55, -0.01));
  const bodyG = new THREE.Group();
  bodyG.add(mesh(b.build()));
  const limb = (len: number, rad: number, color: string, end: (k: Kit) => void) => {
    const k = new Kit();
    k.add(new THREE.CylinderGeometry(rad, rad * 0.85, len, 6), color, mat(0, -len / 2, 0), 0.05);
    end(k);
    const pivot = new THREE.Group();
    pivot.add(mesh(k.build()));
    return pivot;
  };
  const legs = [-1, 1].map((sx) => {
    const leg = limb(0.62, 0.08, dress ? skin : pants, (k) => k.add(new THREE.BoxGeometry(0.14, 0.14, 0.25), "#3a2a1e", mat(0, -0.68, 0.04)));
    leg.position.set(sx * 0.09, 0.78, 0);
    return leg;
  }) as [THREE.Group, THREE.Group];
  const arms = [-1, 1].map((sx) => {
    const arm = limb(0.52, 0.06, shirt, (k) => k.add(new THREE.IcosahedronGeometry(0.06, 0), skin, mat(0, -0.56, 0)));
    arm.position.set(sx * 0.24, 1.3, 0);
    arm.rotation.z = sx * 0.12;
    return arm;
  }) as [THREE.Group, THREE.Group];
  const root = new THREE.Group();
  root.add(bodyG, ...legs, ...arms);
  return { root, body: bodyG, legs, arms, phase: r() * Math.PI * 2, geometries };
}

/** Poses a pirate for time `t`. */
export function animatePirate(p: Pirate, t: number, mode: PirateMode) {
  const [legL, legR] = p.legs;
  const [armL, armR] = p.arms;
  if (mode === "walk") {
    const s = Math.sin(t * 7 + p.phase);
    legL.rotation.x = s * 0.55;
    legR.rotation.x = -s * 0.55;
    armL.rotation.x = -s * 0.45;
    armR.rotation.x = s * 0.45;
    p.body.position.y = Math.abs(Math.cos(t * 7 + p.phase)) * 0.045;
    p.body.rotation.y = s * 0.06;
  } else if (mode === "fight") {
    // cutlass drill: braced stance, slashing arm, lunging body
    const s = Math.sin(t * 6 + p.phase);
    legL.rotation.x = 0.35;
    legR.rotation.x = -0.3;
    armL.rotation.x = -0.4 + s * 0.15;
    armR.rotation.x = -1.0 - s * 0.85;
    p.body.position.y = 0.0;
    p.body.rotation.y = s * 0.25;
  } else if (mode === "chop") {
    // two-handed axe swing: a slow lift overhead, a fast stroke down
    const u = (t * 0.9 + p.phase) % 1;
    const a = u < 0.7 ? -0.7 - (u / 0.7) * 2.1 : -2.8 + ((u - 0.7) / 0.3) * 2.1;
    legL.rotation.x = 0.2;
    legR.rotation.x = -0.2;
    armL.rotation.x = a;
    armR.rotation.x = a;
    p.body.position.y = u < 0.7 ? 0 : -0.03;
    p.body.rotation.y = 0;
  } else if (mode === "gun") {
    // a gun's crewman, in step with his broadside: the gun fires and he flinches back; he sponges out the bore, loads and
    // rams home, hauls the gun out again; loaded, he waits crouched by it
    const c = typeof p.root.userData.cycle === "number" ? (p.root.userData.cycle as number) : (t * 0.22 + p.phase / (Math.PI * 2)) % 1;
    let la: number;
    let ra: number;
    let ll: number;
    let lr: number;
    let by = 0;
    let ry = 0;
    if (c >= 1) {
      ll = 0.45;
      lr = -0.25;
      la = -0.35;
      ra = -0.55 + Math.sin(t * 1.3 + p.phase) * 0.05;
      by = -0.05;
    } else if (c < 0.1) {
      const k = c / 0.1;
      ll = -0.25 * k;
      lr = 0.3 * k;
      la = -0.9;
      ra = -1.0;
    } else if (c < 0.4) {
      const thrust = Math.sin(((c - 0.1) / 0.3) * Math.PI * 6);
      ll = 0.35;
      lr = -0.3;
      la = -1.25 - 0.25 * thrust;
      ra = -1.35 - 0.35 * thrust;
      ry = thrust * 0.08;
    } else if (c < 0.75) {
      const push = Math.max(0, Math.sin(((c - 0.4) / 0.35) * Math.PI * 4));
      ll = 0.4;
      lr = -0.35;
      la = -1.0 - 0.5 * push;
      ra = -0.9 - 0.8 * push;
      by = -0.02 * push;
    } else {
      const pull = Math.sin(((c - 0.75) / 0.25) * Math.PI * 3);
      ll = 0.3;
      lr = -0.45;
      la = -0.7 + 0.35 * pull;
      ra = -0.7 + 0.35 * pull;
      by = -0.04;
    }
    legL.rotation.x = ll;
    legR.rotation.x = lr;
    armL.rotation.x = la;
    armR.rotation.x = ra;
    p.body.position.y = by;
    p.body.rotation.y = ry;
  } else if (mode === "haul") {
    // heaving on a rope: reach up, haul down hard, reach up again
    const s = (t * 0.9 + p.phase) % 1;
    const pull = s < 0.55 ? s / 0.55 : 1 - (s - 0.55) / 0.45;
    const reach = -2.6 + pull * 1.5;
    armL.rotation.x = reach + 0.15;
    armR.rotation.x = reach - 0.1;
    legL.rotation.x = 0.4;
    legR.rotation.x = -0.35;
    p.body.position.y = -0.05 * pull;
    p.body.rotation.y = 0;
  } else if (mode === "carry") {
    // fetching round shot: pick one up, walk it to the guns, set it down, walk back for the next
    const path = p.root.userData.path as { a: THREE.Vector3; b: THREE.Vector3 } | undefined;
    if (!path) {
      animatePirate(p, t, "idle");
      return;
    }
    const walk = Math.max(0.5, path.a.distanceTo(path.b) / 0.55);
    const pause = 0.9;
    const u = (t + p.phase * 3) % (2 * (walk + pause));
    let carrying = false;
    let moving = false;
    if (u < pause) {
      p.root.position.copy(path.a);
      carrying = u > pause * 0.5;
    } else if (u < pause + walk) {
      p.root.position.lerpVectors(path.a, path.b, (u - pause) / walk);
      p.root.rotation.y = Math.atan2(path.b.x - path.a.x, path.b.z - path.a.z);
      carrying = moving = true;
    } else if (u < 2 * pause + walk) {
      p.root.position.copy(path.b);
      carrying = u < pause + walk + pause * 0.5;
    } else {
      p.root.position.lerpVectors(path.b, path.a, (u - 2 * pause - walk) / walk);
      p.root.rotation.y = Math.atan2(path.a.x - path.b.x, path.a.z - path.b.z);
      moving = true;
    }
    const step = Math.sin(t * 7 + p.phase);
    legL.rotation.x = moving ? step * 0.5 : 0.15;
    legR.rotation.x = moving ? -step * 0.5 : -0.1;
    const hold = carrying ? -1.05 : moving ? step * 0.4 : -1.3;
    armL.rotation.x = carrying || !moving ? hold : -step * 0.4;
    armR.rotation.x = hold;
    p.body.position.y = moving ? Math.abs(Math.cos(t * 7 + p.phase)) * 0.035 : -0.05;
    p.body.rotation.y = 0;
    if (p.prop) p.prop.visible = carrying;
  } else if (mode === "work") {
    legL.rotation.x = 0;
    legR.rotation.x = 0;
    armL.rotation.x = -0.5;
    armR.rotation.x = -1.2 - Math.max(0, Math.sin(t * 5 + p.phase)) * 1.1;
    p.body.position.y = 0;
    p.body.rotation.y = 0;
  } else {
    legL.rotation.x = 0;
    legR.rotation.x = 0;
    armL.rotation.x = Math.sin(t * 0.9 + p.phase) * 0.08;
    armR.rotation.x = Math.sin(t * 0.7 + p.phase) > 0.85 ? -1.6 : Math.sin(t * 1.1 + p.phase) * 0.08;
    p.body.position.y = Math.sin(t * 1.6 + p.phase) * 0.008;
    p.body.rotation.y = Math.sin(t * 0.4 + p.phase) * 0.12;
  }
}
