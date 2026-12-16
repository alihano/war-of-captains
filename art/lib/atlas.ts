/** Shelf-packs named frames (with anchors) into one atlas canvas. */
import { PixelCanvas } from "./canvas";
import type { Raster } from "./raster";

export interface FrameIn {
  name: string;
  canvas: PixelCanvas;
  /** Anchor inside the frame (px). */
  ax: number;
  ay: number;
}

export interface FrameOut {
  x: number;
  y: number;
  w: number;
  h: number;
  ax: number;
  ay: number;
}

/** Copies the drawn part of a raster into a canvas, keeping the anchor in frame coordinates. */
export function rasterFrame(name: string, r: Raster, ax: number, ay: number): FrameIn {
  const bb = r.bounds() ?? { x: Math.floor(ax), y: Math.floor(ay), w: 1, h: 1 };
  const c = new PixelCanvas(bb.w, bb.h);
  c.data.set(r.rgba(bb.x, bb.y, bb.w, bb.h));
  return { name, canvas: c, ax: ax - bb.x, ay: ay - bb.y };
}

/** Trims transparent borders of a canvas frame. */
export function trimFrame(f: FrameIn): FrameIn {
  let minX = f.canvas.w;
  let minY = f.canvas.h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < f.canvas.h; y++)
    for (let x = 0; x < f.canvas.w; x++)
      if (f.canvas.has(x, y)) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
  if (maxX < 0) return f;
  const c = new PixelCanvas(maxX - minX + 1, maxY - minY + 1);
  for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
    const px = f.canvas.get(x + minX, y + minY);
    if (px) c.set(x, y, px);
  }
  return { name: f.name, canvas: c, ax: f.ax - minX, ay: f.ay - minY };
}

export function packAtlas(frames: FrameIn[], width = 1024, pad = 2): { canvas: PixelCanvas; frames: Record<string, FrameOut> } {
  const sorted = [...frames].sort((a, b) => b.canvas.h - a.canvas.h || a.name.localeCompare(b.name));
  const out: Record<string, FrameOut> = {};
  let x = pad;
  let y = pad;
  let rowH = 0;
  for (const f of sorted) {
    if (x + f.canvas.w + pad > width) {
      x = pad;
      y += rowH + pad;
      rowH = 0;
    }
    out[f.name] = { x, y, w: f.canvas.w, h: f.canvas.h, ax: f.ax, ay: f.ay };
    x += f.canvas.w + pad;
    rowH = Math.max(rowH, f.canvas.h);
  }
  const canvas = new PixelCanvas(width, y + rowH + pad);
  for (const f of sorted) {
    const o = out[f.name]!;
    canvas.draw(f.canvas, o.x, o.y);
  }
  return { canvas, frames: out };
}
