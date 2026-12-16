/**
 * Render quality tiers for the 3D island. Phones and small GPUs get "low"/"medium" automatically; `?q=low|medium|high`
 * overrides. At runtime `FrameGovernor` lowers the pixel ratio if frames stay slow, so weak devices stay playable.
 */
export type QualityTier = "low" | "medium" | "high";

export interface Quality {
  tier: QualityTier;
  maxPixelRatio: number;
  shadowMapSize: number;
  softShadows: boolean;
  /** Screen-space ambient occlusion (pmndrs/postprocessing SSAO + normal pass). */
  ssao: boolean;
  bloom: boolean;
  /** MSAA samples on the composer (0 = use SMAA instead). */
  msaa: number;
  /** Island walkers (Yuka crowd). */
  walkers: number;
  /** Multiplier for particle emission rates (three.quarks). */
  particles: number;
  grass: boolean;
}

const TIERS: Record<QualityTier, Quality> = {
  high: { tier: "high", maxPixelRatio: 2, shadowMapSize: 4096, softShadows: true, ssao: false, bloom: true, msaa: 4, walkers: 16, particles: 1, grass: true },
  medium: { tier: "medium", maxPixelRatio: 1.5, shadowMapSize: 2048, softShadows: true, ssao: false, bloom: true, msaa: 0, walkers: 10, particles: 0.6, grass: true },
  low: { tier: "low", maxPixelRatio: 1, shadowMapSize: 1024, softShadows: false, ssao: false, bloom: false, msaa: 0, walkers: 6, particles: 0.3, grass: false },
};

export function detectQuality(search = typeof window !== "undefined" ? window.location.search : ""): Quality {
  const forced = new URLSearchParams(search).get("q");
  if (forced === "low" || forced === "medium" || forced === "high") return TIERS[forced];
  if (typeof navigator === "undefined") return TIERS.medium;
  const nav = navigator as Navigator & { deviceMemory?: number };
  // automated browsers (tests, screenshots) render with a software GPU: keep them light
  if (nav.webdriver) return TIERS.low;
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const cores = nav.hardwareConcurrency ?? 4;
  const memory = nav.deviceMemory ?? 8;
  if (coarse && (memory <= 4 || cores <= 4)) return TIERS.low;
  if (coarse || memory <= 4 || cores <= 4) return TIERS.medium;
  return TIERS.high;
}

/** The detected tier, but no higher than `max` (a backdrop doesn't need the game's best). */
export function capQuality(q: Quality, max: QualityTier): Quality {
  const order: QualityTier[] = ["low", "medium", "high"];
  return order.indexOf(q.tier) > order.indexOf(max) ? TIERS[max] : q;
}

/** Watches frame times and steps the pixel ratio down (never up) when the device can't keep ~30 fps. */
export class FrameGovernor {
  private acc = 0;
  private frames = 0;
  constructor(
    private ratio: number,
    private readonly apply: (ratio: number) => void,
    private readonly min = 0.75,
  ) {}

  tick(dt: number) {
    this.acc += dt;
    this.frames++;
    if (this.acc < 2) return;
    const avg = this.acc / this.frames;
    this.acc = 0;
    this.frames = 0;
    if (avg > 1 / 30 && this.ratio > this.min) {
      this.ratio = Math.max(this.min, this.ratio - 0.25);
      this.apply(this.ratio);
    }
  }
}
