/**
 * Ships' wakes in the open sea (after a reference: "look at the waves behind the ship and their effect
 * on the water — I want the same, much more realistic"). Two parts per ship:
 *
 * - The trail: the water the ship has just sailed through, as a ribbon laid along her real track (so it bends when she
 *   turns). Right behind the stern it is churned white and dense; going back it widens, breaks into lace and patches of
 *   foam, and fades, over pale turquoise aerated water.
 * - The bow wave: foam piled at the stem and running down her sides, with the two diverging arms of the bow wave (the
 *   "moustache") spreading off each bow; all of it grows with her speed.
 *
 * Both are drawn by shaders from world-position noise, so the foam is never a repeating stripe. No React; three.js only.
 */
import * as THREE from "three";

/** Points along a trail (the first is the stern, live); how far apart they are laid; how long the foam lasts. */
const TRAIL_POINTS = 80;
const STEP = 2.4;
const LIFE = 18;
/** How fast the trail widens each side (m/s) as the water it churned spreads. */
const SPREAD = 0.3;

const NOISE = /* glsl */ `
float wh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }
float wf(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { v += wn(p) * a; p = p * 2.03 + 17.1; a *= 0.5; } return v / 0.9375; }
`;

const TRAIL_SHADER = {
  vertexShader: /* glsl */ `
    attribute vec4 aInfo;
    varying vec4 vInfo;
    varying vec2 vW;
    void main() {
      vInfo = aInfo;
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uLife;
    varying vec4 vInfo;
    varying vec2 vW;
    ${NOISE}
    void main() {
      float age = vInfo.x;
      float side = vInfo.y;
      float ac = abs(side);
      float str = vInfo.z;
      float odo = vInfo.w;
      float life = clamp(age / uLife, 0.0, 1.0);
      // drifting noise: big swirls of the churned water, the fine lace of the foam, and streaks running along the track
      float big = wf(vW * 0.16 + vec2(uTime * 0.04, -uTime * 0.03));
      float fine = wf(vW * 0.85 + vec2(-uTime * 0.22, uTime * 0.17));
      float streak = wf(vec2(side * 3.2 + big * 0.8, odo * 0.11 - uTime * 0.05));
      // the churned middle, its edge ragged
      float coreW = mix(0.55, 0.95, life);
      float core = 1.0 - smoothstep(coreW * 0.35, coreW, ac + (big - 0.5) * 0.6);
      // just astern: white water in streaks, holes of dark water through it; then lace and patches that thin out
      float churn = smoothstep(0.32, 0.62, streak * 0.75 + fine * 0.45);
      float dense = core * (1.0 - smoothstep(0.0, 0.2, life)) * churn * (0.55 + 0.45 * fine);
      float lace = core * smoothstep(0.5 + life * 0.18, 0.62 + life * 0.18, fine * 0.55 + streak * 0.35 + big * 0.3);
      // thin broken lines of foam along the outer edges, where the two sides of the wake roll out
      float edge = smoothstep(0.14, 0.0, abs(ac - 0.9)) * smoothstep(0.42, 0.66, fine) * (1.0 - smoothstep(0.0, 0.6, life));
      float foam = max(max(dense * 0.85, lace * 0.8), edge * 0.6);
      float fade = (1.0 - life) * (1.0 - life) * str;
      // the aerated water under it: pale turquoise, softer and wider than the foam
      float aer = (1.0 - smoothstep(0.25, 1.0, ac)) * (1.0 - smoothstep(0.0, 0.8, life)) * str * 0.26;
      vec3 col = mix(vec3(0.5, 0.8, 0.84), vec3(0.97, 0.99, 1.0), clamp(foam * 1.6, 0.0, 1.0));
      float a = clamp(max(foam * fade * 0.95, aer), 0.0, 1.0);
      if (a < 0.003) discard;
      gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
    }`,
};

const BOW_SHADER = {
  vertexShader: /* glsl */ `
    uniform vec2 uSize;
    varying vec2 vQ;
    varying vec2 vW;
    void main() {
      vec3 p = vec3(position.x * uSize.x, position.y, position.z * uSize.y);
      vQ = p.xz;
      vec4 w = modelMatrix * vec4(p, 1.0);
      vW = w.xz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform float uSpeed;
    uniform vec2 uHull;
    varying vec2 vQ;
    varying vec2 vW;
    ${NOISE}
    void main() {
      // vQ: metres in the ship's frame, x forward from amidships, z across
      vec2 h = uHull;
      float x = vQ.x;
      float z = abs(vQ.y);
      // the hull's waterline as an ellipse, a little fuller aft
      float hx = x > 0.0 ? h.x : h.x * 1.08;
      float d = length(vec2(x / hx, z / h.y));
      float fine = wf(vW * 1.1 + vec2(uTime * 0.6, -uTime * 0.4));
      float big = wf(vW * 0.3 - uTime * 0.12);
      // foam hugging the hull, piled up at the bow and thinning aft
      float bowness = smoothstep(-0.1, 0.9, x / h.x);
      float band = 0.06 + 0.26 * bowness * uSpeed;
      float hug = smoothstep(0.97, 1.02, d) * (1.0 - smoothstep(1.02, 1.02 + band, d + (fine - 0.5) * 0.2));
      hug *= bowness * smoothstep(0.3, 0.6, fine * 0.6 + big * 0.5);
      // the bow wave's arms: from the stem, spreading out and back at about 19 degrees, broken and fading as they go
      float back = h.x * 0.92 - x;
      float arm = 0.0;
      if (back > 0.0) {
        float line = z - (h.y * 0.75 + back * 0.36);
        float w = 0.3 + back * 0.04;
        arm = smoothstep(w, 0.0, abs(line + (big - 0.5) * 1.0)) * (1.0 - smoothstep(0.0, h.x * 1.5, back));
        arm *= smoothstep(0.45, 0.7, fine * 0.7 + big * 0.4);
      }
      float foam = max(hug * 0.9, arm * 0.6) * uSpeed;
      if (foam < 0.004) discard;
      gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), clamp(foam, 0.0, 0.95));
      #include <colorspace_fragment>
    }`,
};

interface TrailPoint {
  x: number;
  z: number;
  born: number;
  strength: number;
  odo: number;
}

/** One ship's wake: her trail and her bow wave. */
export interface Wake {
  trail: THREE.Mesh;
  bow: THREE.Mesh;
  pts: TrailPoint[];
  geo: THREE.BufferGeometry;
  pos: Float32Array;
  info: Float32Array;
  /** How far she has sailed (lays each point's place in the foam pattern). */
  odo: number;
  bowMat: THREE.ShaderMaterial;
}

/** What a wake needs of its ship each frame (world units). */
export interface WakeSource {
  x: number;
  z: number;
  heading: number;
  speed: number;
  maxSpeed: number;
  /** Half the hull's length and half its beam. */
  half: number;
  beam: number;
  /** She is going down: no new wake, the old one fades. */
  sinking: boolean;
}

/** All the wakes of a scene: one shared trail material, a bow material per ship (its speed). */
export function makeWakes(parent: THREE.Object3D) {
  const time = { value: 0 };
  const trailMat = new THREE.ShaderMaterial({
    ...TRAIL_SHADER,
    uniforms: { uTime: time, uLife: { value: LIFE } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const bowGeo = new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2);
  const bowBase = new THREE.ShaderMaterial({ ...BOW_SHADER, uniforms: { uTime: time, uSpeed: { value: 0 }, uHull: { value: new THREE.Vector2(10, 3) }, uSize: { value: new THREE.Vector2(40, 20) } }, transparent: true, depthWrite: false });
  const all: Wake[] = [];
  const index = (() => {
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    return idx;
  })();

  const create = (): Wake => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(TRAIL_POINTS * 2 * 3);
    const info = new Float32Array(TRAIL_POINTS * 2 * 4);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    const trail = new THREE.Mesh(geo, trailMat);
    trail.frustumCulled = false;
    trail.renderOrder = 2;
    trail.visible = false;
    const bowMat = bowBase.clone();
    bowMat.uniforms.uTime = time;
    bowMat.uniforms.uSize = { value: new THREE.Vector2(40, 20) };
    bowMat.uniforms.uHull = { value: new THREE.Vector2(10, 3) };
    bowMat.uniforms.uSpeed = { value: 0 };
    const bow = new THREE.Mesh(bowGeo, bowMat);
    bow.frustumCulled = false;
    bow.renderOrder = 3;
    bow.visible = false;
    parent.add(trail, bow);
    const w: Wake = { trail, bow, pts: [], geo, pos, info, bowMat, odo: 0 };
    all.push(w);
    return w;
  };

  const reset = (w: Wake) => {
    w.pts.length = 0;
    w.geo.setDrawRange(0, 0);
    w.trail.visible = false;
    w.bow.visible = false;
  };

  /** Lays the trail on to where the ship's stern is now, and sets her bow wave. */
  const update = (w: Wake, s: WakeSource, now: number) => {
    const fx = Math.cos(s.heading);
    const fz = -Math.sin(s.heading);
    const sx = s.x - fx * s.half * 0.92;
    const sz = s.z - fz * s.half * 0.92;
    const strength = s.sinking ? 0 : Math.min(1, Math.max(0, (s.speed - 0.4) / (s.maxSpeed * 0.6)));
    // a jump (travel, a new voyage): start the trail afresh where she is
    if (w.pts.length && Math.hypot(w.pts[0]!.x - sx, w.pts[0]!.z - sz) > 40) w.pts.length = 0;
    if (w.pts.length) w.odo += Math.hypot(w.pts[0]!.x - sx, w.pts[0]!.z - sz);
    if (!w.pts.length) w.pts.push({ x: sx, z: sz, born: now, strength, odo: w.odo }, { x: sx, z: sz, born: now, strength, odo: w.odo });
    // the live point follows the stern; a new one is laid each STEP metres
    const head = w.pts[0]!;
    head.x = sx;
    head.z = sz;
    head.born = now;
    head.strength = strength;
    head.odo = w.odo;
    if (Math.hypot(sx - w.pts[1]!.x, sz - w.pts[1]!.z) >= STEP) {
      w.pts.splice(1, 0, { x: sx, z: sz, born: now, strength, odo: w.odo });
      if (w.pts.length > TRAIL_POINTS) w.pts.length = TRAIL_POINTS;
    }
    while (w.pts.length > 2 && now - w.pts[w.pts.length - 1]!.born > LIFE) w.pts.pop();

    const n = w.pts.length;
    for (let i = 0; i < n; i++) {
      const p = w.pts[i]!;
      // the strip's direction here, from its neighbours
      const a = w.pts[Math.max(0, i - 1)]!;
      const b = w.pts[Math.min(n - 1, i + 1)]!;
      let dx = a.x - b.x;
      let dz = a.z - b.z;
      const l = Math.hypot(dx, dz);
      if (l < 1e-4) {
        dx = fx;
        dz = fz;
      } else {
        dx /= l;
        dz /= l;
      }
      const age = now - p.born;
      const half = s.beam * 0.5 + age * SPREAD;
      const px = -dz * half;
      const pz = dx * half;
      const k = i * 6;
      w.pos[k] = p.x + px;
      w.pos[k + 1] = 0.06;
      w.pos[k + 2] = p.z + pz;
      w.pos[k + 3] = p.x - px;
      w.pos[k + 4] = 0.06;
      w.pos[k + 5] = p.z - pz;
      const q = i * 8;
      w.info[q] = age;
      w.info[q + 1] = 1;
      w.info[q + 2] = p.strength;
      w.info[q + 3] = p.odo;
      w.info[q + 4] = age;
      w.info[q + 5] = -1;
      w.info[q + 6] = p.strength;
      w.info[q + 7] = p.odo;
    }
    (w.geo.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
    (w.geo.getAttribute("aInfo") as THREE.BufferAttribute).needsUpdate = true;
    w.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    w.trail.visible = n > 1;

    // the bow wave: a plane round the hull, turned with her
    const bowSpeed = s.sinking ? 0 : Math.min(1, Math.max(0, (s.speed - 0.3) / (s.maxSpeed * 0.75)));
    w.bowMat.uniforms.uSpeed!.value = bowSpeed;
    (w.bowMat.uniforms.uHull!.value as THREE.Vector2).set(s.half * 0.95, s.beam * 0.95);
    w.bow.visible = bowSpeed > 0.01;
    w.bow.position.set(s.x, 0.07, s.z);
    w.bow.rotation.y = s.heading;
    (w.bowMat.uniforms.uSize!.value as THREE.Vector2).set(s.half * 4.6, s.beam * 2 * 4.2);
  };

  return {
    create,
    reset,
    update,
    tick(t: number) {
      time.value = t;
    },
    dispose() {
      for (const w of all) {
        w.geo.dispose();
        w.bowMat.dispose();
        parent.remove(w.trail, w.bow);
      }
      trailMat.dispose();
      bowBase.dispose();
      bowGeo.dispose();
    },
  };
}
