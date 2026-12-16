// The homepage's 3D island: the game's own island as the backdrop of #home,
// its camera flying from shot to shot as the visitor scrolls the story (hero → island → fleet → Gold → outro). Ships
// take turns sailing out on voyages and coming home with loot. Loaded on demand by island-stage.tsx, so Three.js never
// weighs on the first paint.
import * as THREE from "three";
import { classicLayout } from "@/components/game3d/island-map";
import { mountIsland3D, type Island3DApi } from "@/components/game3d/scene";
import { lay } from "@/components/game3d/terrain";
import { SEA_HAZE } from "@/components/game3d/water";
import type { IslandView, ShipArt, TimeOfDay } from "@/game/island-view";

type V3 = [number, number, number];
interface Pose {
  position: V3;
  target: V3;
  /** Vertical field of view (degrees) on a 16:9 screen; narrower screens widen it (see `fitFov`). */
  fov: number;
  tod: TimeOfDay;
  /** Portrait screens: the chapter cards sit at the bottom, so the subject is framed higher (and centred). */
  tall: { position: V3; target: V3 };
}

const v = (x: number, y: number, z: number): V3 => [lay(x), y, lay(z)];

/** One shot per chapter of the story, in page order (the `data-chapter` blocks in #home). */
export const POSES: Pose[] = [
  // hero: the island at sunset from the sea, framed to the right of the headline
  { position: v(66, 20, 150), target: v(-18, 30, 19), fov: 34, tod: "sunset", tall: { position: v(66, 20, 150), target: v(12, 30, 8) } },
  // (chapters 1–3: the cards stand at the bottom of the screen — side by side on large screens — so each subject is framed
  // centred in the upper part)
  // the island: the town from the south-west by day
  { position: v(-58, 44, 70), target: [-11, 0, 13], fov: 32, tod: "day", tall: { position: [-60, 44, 74], target: [-28, 0, 38] } },
  // the fleet: the harbour from high in the west; ships cast off left to right and away
  { position: [-100, 34, 96], target: [-15, 0, 51], fov: 32, tod: "day", tall: { position: [-78, 34, 84], target: [-30, 0, 58] } },
  // Gold on Stellar: the ships at the quay in the golden hour
  { position: [-30, 11, 72], target: [7, 0, 39], fov: 30, tod: "sunset", tall: { position: [-30, 16, 84], target: [-8, 0, 60] } },
  // outro: high above the island by night, the town's windows lit
  { position: v(30, 96, 150), target: v(4, 0, 0), fov: 32, tod: "night", tall: { position: v(24, 110, 140), target: v(4, 0, 6) } },
];

/** Sky gradients and a light colour grade per time of day (the trailer's; below the horizon, the far water's haze). */
type Sky = { zenith: string; horizon: string; glow: string; sea: string };
const SKY: Record<TimeOfDay, Sky> = {
  day: { zenith: "#2a7fd4", glow: "#e2f5ff", horizon: "#a9dcf5", sea: SEA_HAZE.day },
  sunset: { zenith: "#203f74", glow: "#ffd08f", horizon: "#ff9257", sea: SEA_HAZE.sunset },
  night: { zenith: "#020816", glow: "#21437a", horizon: "#0f2747", sea: SEA_HAZE.night },
};
export const GRADE: Record<TimeOfDay, string> = {
  day: "saturate(1.12) contrast(1.06) brightness(1.02)",
  sunset: "saturate(1.16) contrast(1.08) brightness(1.04)",
  night: "saturate(1.1) contrast(1.05) brightness(1.35)",
};

/** The finished town of the trailer. */
const LEVELS = { captains_house: 8, harbor: 3, shipyard: 6, vault: 6, fishery: 5, lumber_camp: 5, training_grounds: 5, marketplace: 1, tavern: 1 };
/** One ship per berth (three ports, two berths each). */
const FLEET: ShipArt[] = ["manowar", "galleon", "ghost", "brigantine", "sloop", "dinghy"];
/** A voyage: 14 s out of the bay, out of sight, 14 s home; the chest of loot floats over the ship a while after. */
const VOYAGE_MS = 70_000;
const LOOT_SHOWN_MS = 9_000;
const DEPART_EVERY_MS = 22_000;

/**
 * The sky: a dome round the camera with the trailer's zenith → glow → horizon | sea gradient (the scene's `setSky`
 * stops), drawn behind everything. Its colours are uniforms, so the time of day can blend them every frame — a new
 * `setSky` texture per frame would cost a cube-map conversion each time and stutter.
 */
function skyDome() {
  const uniforms = { uZenith: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSea: { value: new THREE.Color() } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith; uniform vec3 uGlow; uniform vec3 uHorizon; uniform vec3 uSea;
      varying vec3 vDir;
      void main() {
        float v = 0.5 - asin(clamp(normalize(vDir).y, -1.0, 1.0)) / 3.14159265;
        vec3 c = v < 0.3 ? uZenith
          : v < 0.47 ? mix(uZenith, uGlow, (v - 0.3) / 0.17)
          : v < 0.5 ? mix(uGlow, uHorizon, (v - 0.47) / 0.03)
          : v < 0.503 ? mix(uHorizon, uSea, (v - 0.5) / 0.003)
          : uSea;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), material);
  mesh.renderOrder = -1e6;
  mesh.frustumCulled = false;
  const from = { zenith: new THREE.Color(), glow: new THREE.Color(), horizon: new THREE.Color(), sea: new THREE.Color() };
  const to = { zenith: new THREE.Color(), glow: new THREE.Color(), horizon: new THREE.Color(), sea: new THREE.Color() };
  const keys = ["zenith", "glow", "horizon", "sea"] as const;
  const uniform = { zenith: uniforms.uZenith, glow: uniforms.uGlow, horizon: uniforms.uHorizon, sea: uniforms.uSea };
  return {
    mesh,
    /** Blend from the colours on screen now towards `sky` (t: 0 → 1 over the transition). */
    start(sky: Sky) {
      for (const k of keys) {
        from[k].copy(uniform[k].value);
        to[k].set(sky[k]);
      }
    },
    blend(t: number) {
      for (const k of keys) uniform[k].value.lerpColors(from[k], to[k], t);
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const smootherstep = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);

/** Portrait and narrow screens see less sideways: widen the view so the island still fits (capped against fish-eye). */
export function fitFov(fov: number, aspect: number) {
  const base = 16 / 9;
  if (aspect >= base) return fov;
  const k = Math.pow(base / aspect, 0.62);
  return Math.min(68, (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * k) * 180) / Math.PI);
}

export interface VoyageOptions {
  /** Where the visitor is in the story: 0 = the hero, 1 = the first chapter… (fractions in between). Read every frame. */
  story: () => number;
  onReady: () => void;
  /** Poster renders: no drift and no pointer parallax. */
  still?: boolean;
}

export interface Voyage {
  setPaused(paused: boolean): void;
  dispose(): void;
}

export function startVoyage(host: HTMLElement, o: VoyageOptions): Voyage {
  const last = POSES.length - 1;
  const curve = (pts: V3[]) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, "centripetal");
  const wide = { position: curve(POSES.map((p) => p.position)), target: curve(POSES.map((p) => p.target)) };
  const tall = { position: curve(POSES.map((p) => p.tall.position)), target: curve(POSES.map((p) => p.tall.target)) };
  const P = new THREE.Vector3();
  const T = new THREE.Vector3();
  const right = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  // (the scene draws its first frame while mounting, before `api` is set)
  let api: Island3DApi | null = null;

  let shown = clamp(o.story(), 0, last);
  let tod = POSES[Math.round(shown)]!.tod;
  const sky = skyDome();
  sky.start(SKY[tod]);
  sky.blend(1);
  let skyT = 1;
  const pointer = { x: 0, y: 0 };
  const lean = { x: 0, y: 0 };

  // ships: one leaves every so often, on a rota round the berths
  const voyages = new Map<number, { startedAt: number; endsAt: number }>();
  let rota = 0;
  let lastDeparture = Date.now() - DEPART_EVERY_MS + 5_000;
  const layout = classicLayout(LEVELS, 3, 8);
  const view = (): IslandView => ({
    now: Date.now(),
    buildings: { ...LEVELS },
    construction: null,
    shipBuild: false,
    ships: FLEET.map((art, berth) => ({ id: `home-${art}`, art, tier: 1, berth, voyage: voyages.get(berth) ?? null })),
    selected: null,
    timeOfDay: tod,
    layout,
    placing: null,
  });
  const depart = (now: number) => {
    for (let i = 0; i < FLEET.length; i++) {
      const berth = (rota + i) % FLEET.length;
      if (voyages.has(berth)) continue;
      voyages.set(berth, { startedAt: now, endsAt: now + VOYAGE_MS });
      rota = berth + 1;
      break;
    }
    lastDeparture = now;
    api?.setView(view());
  };
  const tick = () => {
    const now = Date.now();
    let changed = false;
    for (const [berth, voyage] of voyages) {
      if (now > voyage.endsAt + LOOT_SHOWN_MS) {
        voyages.delete(berth);
        changed = true;
      }
    }
    if (now - lastDeparture > DEPART_EVERY_MS) depart(now);
    else if (changed) api?.setView(view());
  };

  let fleetCue = shown > 1.5;
  const onFrame = (t: number, dt: number) => {
    if (!api) return;
    const goal = clamp(o.story(), 0, last);
    shown += (goal - shown) * (1 - Math.exp(-dt * 2.6));
    if (Math.abs(goal - shown) < 1e-4) shown = goal;

    // between two shots the camera eases out of one and into the next, so it rests while a chapter is read
    const i = Math.min(last - 1, Math.floor(shown));
    const e = smootherstep(shown - i);
    const aspect = host.clientWidth / Math.max(1, host.clientHeight);
    const path = aspect < 1 ? tall : wide;
    path.position.getPoint((i + e) / last, P);
    path.target.getPoint((i + e) / last, T);
    const fov = fitFov(THREE.MathUtils.lerp(POSES[i]!.fov, POSES[i + 1]!.fov, e), aspect);

    if (!o.still) {
      // a slow drift, and a lean towards the mouse
      const d = P.distanceTo(T);
      P.x += Math.sin(t * 0.06) * d * 0.025;
      P.z += Math.cos(t * 0.05) * d * 0.02;
      P.y += Math.sin(t * 0.09) * d * 0.012;
      const k = 1 - Math.exp(-dt * 2.5);
      lean.x += (pointer.x - lean.x) * k;
      lean.y += (pointer.y - lean.y) * k;
      right.subVectors(T, P).cross(UP).normalize();
      P.addScaledVector(right, lean.x * d * 0.035);
      P.y += lean.y * d * 0.02;
    }
    api.setCamera({ position: [P.x, P.y, P.z], target: [T.x, T.y, T.z], fov });
    sky.mesh.position.copy(P);

    // time of day follows the chapter in view; the sky and the colour grade blend with the scene's lights (1.2 s)
    const want = POSES[Math.round(shown)]!.tod;
    if (want !== tod) {
      tod = want;
      api.setView(view());
      sky.start(SKY[tod]);
      skyT = 0;
      host.style.filter = GRADE[tod];
    }
    if (skyT < 1) {
      skyT = Math.min(1, skyT + dt / 1.2);
      sky.blend(smootherstep(skyT));
    }

    // reaching the fleet: a ship casts off (unless one just did)
    if (shown > 1.5 && !fleetCue) {
      fleetCue = true;
      if (Date.now() - lastDeparture > 8_000) depart(Date.now());
    } else if (shown < 1) fleetCue = false;
  };

  // a backdrop: no input (the page scrolls over it), the medium tier at most, a modest pixel ratio
  const scene = mountIsland3D(host, { mode: "game", onReady: o.onReady, onFrame, maxPixelRatio: 1.25, maxTier: "medium", interactive: false });
  api = scene;
  scene.setView(view());
  scene.stage().root.add(sky.mesh);
  host.style.filter = GRADE[tod];
  const timer = window.setInterval(tick, 1000);

  const onPointer = (ev: PointerEvent) => {
    if (ev.pointerType !== "mouse") return;
    pointer.x = (ev.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (ev.clientY / window.innerHeight) * 2 - 1;
  };
  if (!o.still) window.addEventListener("pointermove", onPointer, { passive: true });

  return {
    setPaused: (p) => scene.setPaused(p),
    dispose: () => {
      window.clearInterval(timer);
      window.removeEventListener("pointermove", onPointer);
      sky.dispose();
      scene.dispose();
    },
  };
}
