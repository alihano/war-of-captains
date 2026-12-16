/**
 * Tiny palette-free raster canvas for authoring pixel art in code.
 * Binary alpha only (a pixel is either fully opaque or empty) except where a colour with an explicit
 * alpha is drawn (used for soft water shadows). No anti-aliasing anywhere: every primitive samples
 * pixel centres, so output is crisp at any integer scale.
 */

export type RGBA = readonly [number, number, number, number];
export type Color = string | RGBA;
export type Point = readonly [number, number];

const cache = new Map<string, RGBA>();

/** "#rrggbb" or "#rrggbbaa" → RGBA. */
export function rgba(c: Color): RGBA {
  if (typeof c !== "string") return c;
  let v = cache.get(c);
  if (!v) {
    const hex = c.replace("#", "");
    const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    v = [n(0), n(2), n(4), hex.length >= 8 ? n(6) : 255] as const;
    cache.set(c, v);
  }
  return v;
}

export class PixelCanvas {
  readonly data: Uint8ClampedArray;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  /** Opaque test (alpha > 0). */
  has(x: number, y: number): boolean {
    return this.inBounds(x, y) && this.data[(y * this.w + x) * 4 + 3]! > 0;
  }

  get(x: number, y: number): RGBA | null {
    if (!this.has(x, y)) return null;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    return [d[i]!, d[i + 1]!, d[i + 2]!, d[i + 3]!];
  }

  /** Writes a pixel. Colours with alpha < 255 are blended over what is there. */
  set(x: number, y: number, c: Color | null | undefined) {
    if (c == null) return;
    x = Math.floor(x);
    y = Math.floor(y);
    if (!this.inBounds(x, y)) return;
    const [r, g, b, a] = rgba(c);
    const i = (y * this.w + x) * 4;
    const d = this.data;
    if (a >= 255 || d[i + 3] === 0) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = a;
      return;
    }
    const t = a / 255;
    d[i] = d[i]! * (1 - t) + r * t;
    d[i + 1] = d[i + 1]! * (1 - t) + g * t;
    d[i + 2] = d[i + 2]! * (1 - t) + b * t;
    d[i + 3] = Math.max(d[i + 3]!, a);
  }

  clear(x: number, y: number) {
    if (!this.inBounds(x, y)) return;
    this.data.fill(0, (y * this.w + x) * 4, (y * this.w + x) * 4 + 4);
  }

  fillRect(x: number, y: number, w: number, h: number, c: Color | ((x: number, y: number) => Color | null)) {
    for (let yy = y; yy < y + h; yy++) {
      for (let xx = x; xx < x + w; xx++) this.set(xx, yy, typeof c === "function" ? c(xx, yy) : c);
    }
  }

  /** Scanline polygon fill sampled at pixel centres (even-odd rule). */
  fillPoly(points: readonly Point[], c: Color | ((x: number, y: number) => Color | null)) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of points) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(this.h - 1, Math.ceil(maxY)); y++) {
      const cy = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i]!;
        const [x1, y1] = points[(i + 1) % points.length]!;
        if ((y0 <= cy && y1 > cy) || (y1 <= cy && y0 > cy)) xs.push(x0 + ((cy - y0) / (y1 - y0)) * (x1 - x0));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.ceil(xs[k]! - 0.5);
        const to = Math.floor(xs[k + 1]! - 0.5);
        for (let x = from; x <= to; x++) this.set(x, y, typeof c === "function" ? c(x, y) : c);
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, c: Color | ((x: number, y: number) => Color | null)) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, typeof c === "function" ? c(x, y) : c);
      }
    }
  }

  /** Bresenham line. */
  line(x0: number, y0: number, x1: number, y1: number, c: Color) {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  /** Adds a 1 px outline on empty pixels touching opaque ones (4-neighbour, or 8 with `diagonal`). */
  outline(c: Color, { diagonal = false, onlyBelowAlpha = 255 }: { diagonal?: boolean; onlyBelowAlpha?: number } = {}) {
    const marks: number[] = [];
    const solid = (x: number, y: number) => {
      if (!this.inBounds(x, y)) return false;
      const a = this.data[(y * this.w + x) * 4 + 3]!;
      return a >= onlyBelowAlpha;
    };
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.has(x, y)) continue;
        const n = solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1);
        const d = diagonal && (solid(x - 1, y - 1) || solid(x + 1, y - 1) || solid(x - 1, y + 1) || solid(x + 1, y + 1));
        if (n || d) marks.push(x, y);
      }
    }
    for (let i = 0; i < marks.length; i += 2) this.set(marks[i]!, marks[i + 1]!, c);
  }

  /** Re-colours every opaque pixel via `fn` (return null to keep it). */
  map(fn: (x: number, y: number, current: RGBA) => Color | null) {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const cur = this.get(x, y);
        if (!cur) continue;
        const next = fn(x, y, cur);
        if (next != null) {
          this.clear(x, y);
          this.set(x, y, next);
        }
      }
    }
  }

  /** Composites another canvas (alpha-aware) at an integer offset. */
  draw(src: PixelCanvas, dx = 0, dy = 0, { flipX = false }: { flipX?: boolean } = {}) {
    for (let y = 0; y < src.h; y++) {
      for (let x = 0; x < src.w; x++) {
        const c = src.get(flipX ? src.w - 1 - x : x, y);
        if (c) this.set(dx + x, dy + y, c);
      }
    }
  }

  clone(): PixelCanvas {
    const c = new PixelCanvas(this.w, this.h);
    c.data.set(this.data);
    return c;
  }
}

/** 4×4 ordered (Bayer) threshold in [0, 1). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function bayer(x: number, y: number): number {
  return (BAYER[(((y % 4) + 4) % 4) * 4 + (((x % 4) + 4) % 4)]! + 0.5) / 16;
}

/**
 * Picks a colour from a dark→light ramp for a continuous value t ∈ [0, 1], with ordered dithering
 * between neighbouring shades (only within the middle `band` of each step, so flats stay flat).
 */
export function ramp(colors: readonly Color[], t: number, x: number, y: number, band = 0.5): Color {
  const n = colors.length;
  const v = Math.min(0.9999, Math.max(0, t)) * (n - 1);
  const i = Math.floor(v);
  const f = v - i;
  if (i >= n - 1) return colors[n - 1]!;
  const lo = 0.5 - band / 2;
  const hi = 0.5 + band / 2;
  if (f < lo) return colors[i]!;
  if (f > hi) return colors[i + 1]!;
  return (f - lo) / (hi - lo) > bayer(x, y) ? colors[i + 1]! : colors[i]!;
}

/** Deterministic small PRNG for art (mulberry32). Never used by game logic. */
export function artRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Packs equally sized frames into a grid sheet. */
export function packSheet(frames: readonly PixelCanvas[], columns: number): PixelCanvas {
  const fw = frames[0]!.w;
  const fh = frames[0]!.h;
  const rows = Math.ceil(frames.length / columns);
  const sheet = new PixelCanvas(fw * Math.min(columns, frames.length), fh * rows);
  frames.forEach((f, i) => sheet.draw(f, (i % columns) * fw, Math.floor(i / columns) * fh));
  return sheet;
}
