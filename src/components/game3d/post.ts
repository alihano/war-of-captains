/**
 * Post-processing with pmndrs/postprocessing (Zlib).
 *
 * The sea keeps its light turquoise look: saturation ×1.12 and a soft vignette in linear
 * light, then ACES. Land, buildings and ships get the richer "library" grade (more saturation, contrast, a touch of
 * warmth). The split uses the depth buffer: water writes no depth, so wherever the visible surface reconstructs below
 * y = 0 (or is sky) the pixel is sea. Bloom only takes HDR highlights; the scene raises it at dusk and night for lamps.
 * SSAO stays available but is off on every tier — it darkened the shallows.
 */
import * as THREE from "three";
import {
  BlendFunction,
  BloomEffect,
  Effect,
  EffectAttribute,
  EffectComposer,
  EffectPass,
  NormalPass,
  RenderPass,
  SMAAEffect,
  SSAOEffect,
  ToneMappingEffect,
  ToneMappingMode,
} from "postprocessing";
import type { Quality } from "./quality";

const SPLIT_GRADE = /* glsl */ `
uniform mat4 projInv;
uniform mat4 camWorld;
uniform float seaSaturation;
uniform float landSaturation;
uniform float landContrast;
uniform float landWarmth;
uniform float vignette;

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  vec3 c = inputColor.rgb;
  // world height of the visible surface (the sea reads as the seabed below y = 0; the sky has depth 1)
  vec4 view = projInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  view /= view.w;
  float y = (camWorld * view).y;
  float land = depth >= 0.99999 ? 0.0 : smoothstep(-0.05, 0.3, y);

  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 sea = mix(vec3(l), c, seaSaturation);
  vec3 ground = mix(vec3(l), c, landSaturation);
  ground = max((ground - 0.18) * landContrast + 0.18, 0.0);
  ground *= vec3(1.0 + landWarmth, 1.0, 1.0 - landWarmth);
  c = mix(sea, ground, land);

  vec2 d = (uv - 0.5) * vec2(1.15, 1.0);
  c *= 1.0 - vignette * smoothstep(0.3, 0.85, length(d));
  outputColor = vec4(c, inputColor.a);
}`;

/** Sea: the original grade. Land: richer saturation / contrast / warmth. */
class SplitGradeEffect extends Effect {
  constructor(private readonly camera: THREE.PerspectiveCamera) {
    super("SplitGradeEffect", SPLIT_GRADE, {
      attributes: EffectAttribute.DEPTH,
      uniforms: new Map<string, THREE.Uniform>([
        ["projInv", new THREE.Uniform(new THREE.Matrix4())],
        ["camWorld", new THREE.Uniform(new THREE.Matrix4())],
        ["seaSaturation", new THREE.Uniform(1.12)],
        ["landSaturation", new THREE.Uniform(1.15)],
        ["landContrast", new THREE.Uniform(1.1)],
        ["landWarmth", new THREE.Uniform(0.015)],
        ["vignette", new THREE.Uniform(0.22)],
      ]),
    });
  }

  override update() {
    (this.uniforms.get("projInv")!.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
    (this.uniforms.get("camWorld")!.value as THREE.Matrix4).copy(this.camera.matrixWorld);
  }
}

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, q: Quality) {
  // tone mapping happens in the effect chain, not in the materials
  renderer.toneMapping = THREE.NoToneMapping;
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: q.msaa });
  composer.addPass(new RenderPass(scene, camera));

  const effects: Effect[] = [];
  if (q.ssao) {
    const normals = new NormalPass(scene, camera, { resolutionScale: 0.5 });
    composer.addPass(normals);
    effects.push(
      new SSAOEffect(camera, normals.texture, {
        blendFunction: BlendFunction.MULTIPLY,
        samples: 16,
        rings: 5,
        distanceScaling: true,
        depthAwareUpsampling: true,
        worldDistanceThreshold: 60,
        worldDistanceFalloff: 20,
        worldProximityThreshold: 1.2,
        worldProximityFalloff: 0.6,
        luminanceInfluence: 0.55,
        radius: 0.05,
        intensity: 2.2,
        bias: 0.025,
        fade: 0.02,
        resolutionScale: 0.5,
      }),
    );
  }
  // only HDR highlights (> 1: lamps at dusk / night, sun glints) bloom
  const bloom = q.bloom ? new BloomEffect({ luminanceThreshold: 1.0, luminanceSmoothing: 0.05, intensity: 0.3, mipmapBlur: true, radius: 0.45 }) : null;
  if (bloom) effects.push(bloom);
  effects.push(new SplitGradeEffect(camera), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
  composer.addPass(new EffectPass(camera, ...effects));
  if (q.msaa === 0) composer.addPass(new EffectPass(camera, new SMAAEffect()));

  return {
    composer,
    setSize: (w: number, h: number) => composer.setSize(w, h),
    /** Bloom strength (faint by day so the sea keeps its look; stronger at dusk / night for lamps). */
    setBloom: (intensity: number) => {
      if (bloom) bloom.intensity = intensity;
    },
    render: (dt: number) => composer.render(dt),
    dispose: () => composer.dispose(),
  };
}
