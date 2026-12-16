/**
 * A tiny software rasterizer for pixel art. Triangles (with a depth buffer and per-pixel materials), 1-px lines,
 * upright columns and billboard sprites are drawn without anti-aliasing, then pixel-art passes add inner outlines
 * (where a nearer part overlaps another), a foam line where hulls meet the water, and an outer outline.
 * It works on plain typed arrays (no DOM), so it runs in unit tests too.
 */

/** The pixel's part draws outlines around itself. */
export const CASTER = 1;
/** Hull pixel touching the water: gets a foam edge below it. */
export const WATERLINE = 2;

const EMPTY = -1;
const MAX_ATTR = 8;
const FOAM_PART = 254;
const OUTLINE_PART = 255;

export interface Vtx {
  /** Buffer pixels; pixel centres are at +0.5. */
  x: number;
  y: number;
  /** Depth: larger is nearer the camera. */
  d: number;
  /** Attributes interpolated across the triangle (exact for flat faces under an orthographic camera). */
  a?: readonly number[];
}

export interface Frag {
  x: number;
  y: number;
  /** Interpolated attributes (reused between calls). */
  a: Float64Array;
  /** Per-triangle screen gradient of each attribute (how much it changes per pixel) — for 1-px detail lines. */
  g: Float64Array;
  /** Pixel flags; a material may add WATERLINE. */
  flags: number;
}

/** Returns 0xrrggbb, or -1 to leave the pixel untouched. */
export type Material = (f: Frag) => number;

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Ordered-dither threshold in [0, 1). */
export function bayer4(x: number, y: number) {
  return (BAYER4[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;
}

/** Picks a colour from a dark→light ramp for brightness t (0..1), with optional ordered dithering. */
export function shadeRamp(ramp: readonly number[], t: number, x: number, y: number, dither = 0, offset = 0) {
  const f = t * (ramp.length - 1) + (bayer4(x, y) - 0.5) * dither + offset;
  return ramp[Math.max(0, Math.min(ramp.length - 1, Math.round(f)))]!;
}

/** True when this pixel holds the integer crossing of `v` (which changes by `grad` per pixel): a 1-px line. */
export function onLine(v: number, grad: number) {
  return Math.floor(v) !== Math.floor(v - Math.max(grad, 1e-6));
}

export class Raster {
  readonly color: Int32Array;
  readonly depth: Float32Array;
  readonly part: Uint8Array;
  readonly flags: Uint8Array;
  private readonly frag: Frag = { x: 0, y: 0, a: new Float64Array(MAX_ATTR), g: new Float64Array(MAX_ATTR), flags: 0 };

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    const n = w * h;
    this.color = new Int32Array(n).fill(EMPTY);
    this.depth = new Float32Array(n).fill(-Infinity);
    this.part = new Uint8Array(n);
    this.flags = new Uint8Array(n);
  }

  filled(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.color[y * this.w + x] !== EMPTY;
  }

  /** Writes one pixel if it is nearer than what is already there. */
  plot(x: number, y: number, d: number, color: number, part: number, flags: number) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || color < 0) return;
    const i = y * this.w + x;
    if (d <= this.depth[i]!) return;
    this.depth[i] = d;
    this.color[i] = color;
    this.part[i] = part;
    this.flags[i] = flags;
  }

  tri(p0: Vtx, p1: Vtx, p2: Vtx, mat: Material, part: number, flags = CASTER) {
    const area = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
    if (Math.abs(area) < 1e-9) return;
    const inv = 1 / area;
    const x0 = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x)));
    const x1 = Math.min(this.w - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x)));
    const y0 = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y)));
    const y1 = Math.min(this.h - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y)));
    if (x0 > x1 || y0 > y1) return;
    const f = this.frag;
    const a0 = p0.a ?? [];
    const a1 = p1.a ?? a0;
    const a2 = p2.a ?? a0;
    const na = Math.min(MAX_ATTR, a0.length);
    // barycentric weight gradients → attribute gradients
    const w0dx = -(p2.y - p1.y) * inv;
    const w0dy = (p2.x - p1.x) * inv;
    const w1dx = -(p0.y - p2.y) * inv;
    const w1dy = (p0.x - p2.x) * inv;
    const w2dx = -(w0dx + w1dx);
    const w2dy = -(w0dy + w1dy);
    for (let k = 0; k < na; k++) {
      const gx = a0[k]! * w0dx + a1[k]! * w1dx + a2[k]! * w2dx;
      const gy = a0[k]! * w0dy + a1[k]! * w1dy + a2[k]! * w2dy;
      f.g[k] = Math.max(Math.abs(gx), Math.abs(gy));
    }
    const { w, depth, color } = this;
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const b0 = ((p2.x - p1.x) * (py - p1.y) - (p2.y - p1.y) * (px - p1.x)) * inv;
        if (b0 < -1e-7) continue;
        const b1 = ((p0.x - p2.x) * (py - p2.y) - (p0.y - p2.y) * (px - p2.x)) * inv;
        if (b1 < -1e-7) continue;
        const b2 = 1 - b0 - b1;
        if (b2 < -1e-7) continue;
        const d = b0 * p0.d + b1 * p1.d + b2 * p2.d;
        const i = y * w + x;
        if (d <= depth[i]!) continue;
        for (let k = 0; k < na; k++) f.a[k] = b0 * a0[k]! + b1 * a1[k]! + b2 * a2[k]!;
        f.x = x;
        f.y = y;
        f.flags = flags;
        const c = mat(f);
        if (c < 0) continue;
        depth[i] = d;
        color[i] = c;
        this.part[i] = part;
        this.flags[i] = f.flags;
      }
    }
  }

  quad(p0: Vtx, p1: Vtx, p2: Vtx, p3: Vtx, mat: Material, part: number, flags = CASTER) {
    this.tri(p0, p1, p2, mat, part, flags);
    this.tri(p0, p2, p3, mat, part, flags);
  }

  /** A 1- or 2-px line; `color(t, k)` gets the position along the line (0..1) and the row (0 = top/left). */
  line(p0: Vtx, p1: Vtx, color: (t: number, k: number) => number, part: number, flags = CASTER, thick = 1) {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
    const steep = Math.abs(dy) > Math.abs(dx);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = Math.floor(p0.x + dx * t);
      const y = Math.floor(p0.y + dy * t);
      const d = p0.d + (p1.d - p0.d) * t;
      for (let k = 0; k < thick; k++) this.plot(steep ? x + k : x, steep ? y : y + k, d, color(t, k), part, flags);
    }
  }

  /** An upright strip (a mast): `cols` are the colours left→right; depth runs from the top to the bottom value. */
  column(x: number, yTop: number, yBottom: number, dTop: number, dBottom: number, cols: readonly number[], part: number, flags = CASTER) {
    const left = Math.floor(x) - Math.floor((cols.length - 1) / 2);
    const span = Math.max(1e-6, yBottom - yTop);
    for (let y = Math.floor(yTop); y <= Math.floor(yBottom); y++) {
      const t = Math.min(1, Math.max(0, (y + 0.5 - yTop) / span));
      const d = dTop + (dBottom - dTop) * t;
      for (let c = 0; c < cols.length; c++) this.plot(left + c, y, d, cols[c]!, part, flags);
    }
  }

  /**
   * An upright billboard anchored at its bottom centre. `rows` use one character per pixel ('.' = clear);
   * each row up is `dRow` nearer (it stands up out of the deck).
   */
  sprite(x: number, y: number, d: number, rows: readonly string[], palette: Readonly<Record<string, number>>, part: number, dRow: number, flags = CASTER) {
    const h = rows.length;
    const w = rows[0]?.length ?? 0;
    const left = Math.floor(x) - Math.floor(w / 2);
    const top = Math.floor(y) - h + 1;
    for (let r = 0; r < h; r++) {
      const row = rows[r]!;
      for (let c = 0; c < w; c++) {
        const ch = row[c]!;
        if (ch === "." || ch === " ") continue;
        const col = palette[ch];
        if (col === undefined) continue;
        this.plot(left + c, top + r, d + (h - 1 - r) * dRow, col, part, flags);
      }
    }
  }

  /** Pixels next to a nearer, different outline-casting part become `ink` (contour lines inside the sprite). */
  innerOutline(ink: number, minGap: number) {
    const { w, h, color, depth, part, flags } = this;
    const marks: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (color[i] === EMPTY || !(flags[i]! & CASTER)) continue;
        const near = depth[i]! + minGap;
        const p = part[i];
        const test = (j: number) => color[j] !== EMPTY && (flags[j]! & CASTER) !== 0 && part[j] !== p && depth[j]! > near;
        if ((x > 0 && test(i - 1)) || (x < w - 1 && test(i + 1)) || (y > 0 && test(i - w)) || (y < h - 1 && test(i + w))) marks.push(i);
      }
    }
    for (const i of marks) color[i] = ink;
  }

  /** A light foam line just below hull pixels that touch the water. */
  foam(c: number) {
    const { w, h, color, flags } = this;
    const marks = new Set<number>();
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (color[i] === EMPTY || !(flags[i]! & WATERLINE)) continue;
        for (const dx of [-1, 0, 1]) {
          const nx = x + dx;
          if (nx < 0 || nx >= w) continue;
          const j = i + w + dx;
          if (color[j] === EMPTY) marks.add(j);
        }
      }
    }
    for (const j of marks) {
      color[j] = c;
      this.part[j] = FOAM_PART;
      flags[j] = 0;
    }
  }

  /** Empty pixels touching an outline-casting pixel become `ink`. */
  outerOutline(ink: number) {
    const { w, h, color, flags } = this;
    const caster = (j: number) => color[j] !== EMPTY && (flags[j]! & CASTER) !== 0;
    const marks: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (color[i] !== EMPTY) continue;
        if ((x > 0 && caster(i - 1)) || (x < w - 1 && caster(i + 1)) || (y > 0 && caster(i - w)) || (y < h - 1 && caster(i + w))) marks.push(i);
      }
    }
    for (const i of marks) {
      color[i] = ink;
      this.part[i] = OUTLINE_PART;
      flags[i] = 0;
    }
  }

  /** Bounding box of drawn pixels, or null when empty. */
  bounds(): { x: number; y: number; w: number; h: number } | null {
    let minX = this.w;
    let minY = this.h;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.color[y * this.w + x] === EMPTY) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    return maxX < 0 ? null : { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  /** RGBA bytes of a sub-rectangle (for ImageData). */
  rgba(rx: number, ry: number, rw: number, rh: number): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(rw * rh * 4);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const c = this.color[(ry + y) * this.w + rx + x]!;
        if (c === EMPTY) continue;
        const o = (y * rw + x) * 4;
        out[o] = (c >> 16) & 255;
        out[o + 1] = (c >> 8) & 255;
        out[o + 2] = c & 255;
        out[o + 3] = 255;
      }
    }
    return out;
  }
}
