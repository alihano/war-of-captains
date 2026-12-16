/**
 * Stylised tropical water: colour by depth (read from the terrain height texture), see-through shallows so the sand and
 * coral show, animated caustic lines, painted foam streaks, shore foam with incoming wave bands, sun glints and fresnel.
 * The sea reaches the horizon: the plane follows the camera out to
 * the far plane, and far water fades into a haze colour that a sky's band below the horizon can match (`SEA_HAZE`).
 */
import * as THREE from "three";
import type { TimeOfDay } from "@/game/island-view";
import { HEIGHT_TEX, TERRAIN } from "./terrain";

/** The colour far water fades into, per time of day; a sky drawn below the horizon uses the same so the seam vanishes. */
export const SEA_HAZE: Record<TimeOfDay, string> = { day: "#5f9fd0", sunset: "#5a88ae", night: "#123f66" };
/** Half the water plane's size: just inside the camera's far plane (1200), centred under the camera. */
const REACH = 1150;

const NOISE = /* glsl */ `
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}
vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float voronoiEdge(vec2 x, float t) {
  vec2 n = floor(x);
  vec2 f = fract(x);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.5 + 0.5 * sin(t + 6.2831 * hash22(n + g));
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  return f2 - f1;
}
`;

const vertexShader = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform sampler2D uHeight;
uniform vec4 uExtent;
uniform vec2 uHeightRange;
uniform vec2 uHeightSize;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform vec3 uSky;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHaze;
uniform vec2 uHazeRange;
/** 0: the stylised tropical sea; 1: the realistic open ocean (deep water only: the shallows stay tropical). */
uniform float uOcean;
uniform vec3 uOceanDeep;
uniform vec3 uOceanScatter;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
varying vec3 vWorld;
${NOISE}

float groundAt(vec2 p) {
  vec2 uv = (p - uExtent.xy) / uExtent.zw;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return uHeightRange.x;
  // one texel per mesh vertex: texel centres sit on the vertices (sampling at uv itself was half a cell off the mesh)
  uv = (uv * (uHeightSize - 1.0) + 0.5) / uHeightSize;
  return texture2D(uHeight, uv).r;
}

/**
 * How much of a wave octave of frequency f to keep where one pixel covers fp world units: all of it while a wave spans
 * five pixels or more, none below about one and a half. Finer, its ripples fell between pixels and the distant sea
 * crawled like ants as they moved; the near sea keeps every octave, so it looks as before.
 */
float octave(float f, float fp) {
  return smoothstep(1.5, 5.0, 1.0 / (f * max(fp, 1e-4)));
}

float waves(vec2 p, float t, float fp) {
  float mid = octave(0.45, fp);
  return snoise(p * 0.16 + vec2(t * 0.07, t * 0.045)) * 0.6 * octave(0.16, fp)
       + snoise(p * 0.45 - vec2(t * 0.11, -t * 0.06)) * 0.3 * mid
       + snoise(p * 1.25 + vec2(t * 0.17, t * 0.13)) * 0.05 * octave(1.25, fp)
       // a long, slow swell takes over where the finer waves fade, so the far sea isn't a flat sheet
       + snoise(p * 0.045 + vec2(t * 0.02, -t * 0.015)) * 0.45 * (1.0 - mid) * octave(0.045, fp);
}

/**
 * The open ocean's surface: long swells running from one quarter (sharpened at the crests, as real waves are), a cross
 * swell, then shorter chop and fine ripples on top — each octave kept only while it spans a few pixels.
 */
float crest(float x) {
  float s = sin(x) * 0.5 + 0.5;
  return pow(s, 1.7) * 2.0 - 1.0;
}
//: the swells roll by at about 2–3 m/s, and the
// small waves don't slide at all — each is two patterns drifting slowly against each other, so the ripples rise and
// fall where they are, and the sun's glitter shimmers in place, as on a real sea
float ripple(vec2 p, float t, float s) {
  return (snoise(p * s + vec2(t * 0.035, -t * 0.02)) + snoise(p * s * 1.13 + vec2(-t * 0.03, t * 0.04) + 17.0)) * 0.5;
}
float swell(vec2 p, float t, float fp) {
  float h = crest(dot(p, vec2(0.046, 0.019)) + t * 0.13) * 0.55 * octave(0.05, fp);
  h += crest(dot(p, vec2(0.028, -0.043)) + t * 0.11) * 0.36 * octave(0.052, fp);
  h += crest(dot(p, vec2(0.105, 0.052)) + t * 0.24) * 0.16 * octave(0.12, fp);
  h += ripple(p, t, 0.19) * 0.22 * octave(0.19, fp);
  h += ripple(p, t * 1.4, 0.62) * 0.05 * octave(0.62, fp);
  h += ripple(p, t * 1.8, 1.8) * 0.012 * octave(1.8, fp);
  // far off, where the finer waves fade, one very long swell keeps the sea from going flat
  h += snoise(p * 0.012 + vec2(t * 0.01, -t * 0.008)) * 0.6 * (1.0 - octave(0.19, fp));
  return h;
}

/** The realistic ocean's colour at a point: the deep body seen through the surface, the sky it mirrors, the sun's glitter. */
vec3 ocean(vec2 p, float t, float fp, float haze, vec3 V) {
  float e = 0.25;
  float h0 = swell(p, t, fp);
  float k = 0.3 * (1.0 - 0.75 * haze);
  vec3 N = normalize(vec3(-(swell(p + vec2(e, 0.0), t, fp) - h0) / e * k, 1.0, -(swell(p + vec2(0.0, e), t, fp) - h0) / e * k));
  // looking down into it the sea is a deep navy; at a glance it mirrors the sky (Schlick's fresnel, water's F0 0.02)
  float cosT = max(dot(N, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
  vec3 R = reflect(-V, N);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.55, R.y));
  // light scattered in the water under the crests that face the sun: a little blue-green in the swells
  float scatter = max(h0, 0.0) * max(dot(N, uSunDir), 0.0) * (0.6 + 0.4 * pow(1.0 - cosT, 2.0));
  vec3 body = uOceanDeep * (0.82 + 0.3 * max(dot(N, uSunDir), 0.0)) + uOceanScatter * scatter * 0.55;
  vec3 col = mix(body, sky, clamp(fres, 0.0, 1.0) * 0.6);
  // the sun: a sharp glitter on the ripples and a broad sheen round it
  vec3 H = normalize(uSunDir + V);
  float nh = max(dot(N, H), 0.0);
  // a soft glitter (finer and fewer sparks, the sun's path rather than single bright pixels) and a broad sheen
  col += uSunColor * (pow(nh, 700.0) * 0.35 + pow(nh, 60.0) * 0.07);
  // a few small whitecaps on the steepest crests, breaking up and fading
  float cap = smoothstep(1.0, 1.25, h0) * smoothstep(0.55, 0.9, snoise(p * 0.35 + vec2(t * 0.2, -t * 0.12)) * 0.5 + 0.5);
  col = mix(col, uFoam * 0.9, cap * 0.3 * (1.0 - haze));
  return col;
}

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  float depth = max(0.0, -groundAt(p));
  // far out the sea calms (no shimmer at grazing angles) and fades into the haze towards the horizon
  float haze = smoothstep(uHazeRange.x, uHazeRange.y, length(p - cameraPosition.xz));
  // the world size of this pixel (large far off and at a grazing angle): sets how much wave detail can be drawn
  float fp = length(fwidth(p));

  float e = 0.2;
  float w0 = waves(p, t, fp);
  float k = 0.35 * (1.0 - 0.8 * haze);
  vec3 N = normalize(vec3(-(waves(p + vec2(e, 0.0), t, fp) - w0) / e * k, 1.0, -(waves(p + vec2(0.0, e), t, fp) - w0) / e * k));
  vec3 V = normalize(cameraPosition - vWorld);

  // body colour by depth
  vec3 col = mix(uShallow, uMid, smoothstep(0.25, 2.6, depth));
  col = mix(col, uDeep, smoothstep(2.6, 9.0, depth));

  // Thin lines are drawn no finer than about a pixel (fwidth): finer, they turned single pixels on and
  // off from frame to frame, and the shallows crawled with a white grain. Each widened line gets
  // dimmer by as much, so it reads the same, only smoother.

  // caustic net in the shallows and over the reef shelf; it fades out where its cells get too small on screen to read
  float edge = voronoiEdge(p * 0.5 + N.xz * 0.6, t * 0.8);
  float lineW = max(0.07, fwidth(edge) * 1.5);
  float cellPx = 1.0 / max(length(fwidth(p * 0.5)), 1e-4);
  float caustic = (1.0 - smoothstep(0.0, lineW, edge)) * (0.07 / lineW) * smoothstep(10.0, 28.0, cellPx);
  col += caustic * 0.16 * (1.0 - smoothstep(0.3, 3.0, depth));

  // long painted foam streaks drifting on open water
  float s = snoise(vec2(p.x * 0.022 + t * 0.006, p.y * 0.08));
  float streakW = max(0.014, fwidth(s) * 1.5);
  float streak = smoothstep(streakW, 0.0, abs(s - 0.3)) * (0.014 / streakW) * (snoise(p * 0.03 + 7.0) * 0.5 + 0.5);
  col = mix(col, uFoam, streak * 0.22 * smoothstep(3.0, 6.0, depth));

  // light: soft diffuse lift, sharp sun glints, sky fresnel
  float diff = max(dot(N, uSunDir), 0.0);
  float spec = pow(max(dot(reflect(-uSunDir, N), V), 0.0), 140.0);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  col = col * (0.84 + 0.26 * diff) + uSky * fres * 0.25 + uSunColor * spec * 0.4;

  // shore: solid foam on the waterline, incoming wave bands behind it
  float breakup = snoise(p * 0.85 + vec2(t * 0.25, -t * 0.2)) * 0.5 + 0.5;
  float shore = 1.0 - smoothstep(0.0, 0.16 + breakup * 0.16, depth);
  float band = sin(depth * 4.5 - t * 1.7 + snoise(p * 0.25) * 2.5) * 0.5 + 0.5;
  float bandW = fwidth(band);
  float bands = smoothstep(0.88 - bandW, 0.97 + bandW, band) * (0.09 / (0.09 + 2.0 * bandW)) * (1.0 - smoothstep(0.25, 1.4, depth)) * breakup;
  float foam = clamp(shore * (0.65 + 0.35 * breakup) + bands * 0.85, 0.0, 1.0);
  col = mix(col, uFoam, foam);

  // the realistic ocean over deep water (the shallows, their caustics and the shore foam stay as they are)
  float deepK = uOcean * smoothstep(1.8, 6.0, depth);
  if (deepK > 0.0) col = mix(col, ocean(p, t, fp, haze, V), deepK);

  col = mix(col, uHaze, haze);

  float alpha = mix(0.55, 0.97, smoothstep(0.0, 3.2, depth));
  alpha = max(alpha, foam * 0.95);
  // The waterline: water and foam fade to nothing over about a pixel where the beach rises out of the sea. The terrain
  // cuts the water off there; at full foam that cut was a hard, stair-stepped white edge that crawled as the view moved.
  alpha *= smoothstep(0.0, max(0.03, fwidth(depth) * 1.5), depth);
  alpha = mix(alpha, 1.0, haze);
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWater(heightTexture: THREE.DataTexture, sunDir: THREE.Vector3) {
  const { cx, cz, sizeX, sizeZ } = TERRAIN;
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: heightTexture },
      uExtent: { value: new THREE.Vector4(cx - sizeX / 2, cz - sizeZ / 2, sizeX, sizeZ) },
      uHeightRange: { value: new THREE.Vector2(HEIGHT_TEX.min, HEIGHT_TEX.max) },
      uHeightSize: { value: new THREE.Vector2(heightTexture.image.width, heightTexture.image.height) },
      uShallow: { value: new THREE.Color("#33d6cc") },
      uMid: { value: new THREE.Color("#0fa6bf") },
      uDeep: { value: new THREE.Color("#0a5890") },
      uFoam: { value: new THREE.Color("#f4fbff") },
      uSky: { value: new THREE.Color("#bfe9ff") },
      uSunDir: { value: sunDir.clone().normalize() },
      uSunColor: { value: new THREE.Color("#fff3d6") },
      uHaze: { value: new THREE.Color(SEA_HAZE.day) },
      uHazeRange: { value: new THREE.Vector2(450, REACH - 40) },
      uOcean: { value: 0 },
      uOceanDeep: { value: new THREE.Color("#0f3d6c") },
      uOceanScatter: { value: new THREE.Color("#1f8a9a") },
      uSkyZenith: { value: new THREE.Color("#3a74b4") },
      uSkyHorizon: { value: new THREE.Color("#8fb1d1") },
    },
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(REACH * 2, REACH * 2, 1, 1).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = 1;
  // (the shader works in world space, so moving the plane changes nothing but its reach)
  const follow = (x: number, z: number) => mesh.position.set(x, 0, z);
  return { mesh, material, follow };
}
