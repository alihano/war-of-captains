/** Effects: treasure chest opening, sparkles, coins, dust, smoke, splashes, ripples, glows and the selection halo. */
import { bayer, PixelCanvas } from "./lib/canvas";
import type { FrameIn } from "./lib/atlas";
import { C, RAMP } from "./palette";

const f = (name: string, c: PixelCanvas, ax: number, ay: number): FrameIn => ({ name, canvas: c, ax, ay });

/** Treasure chest, 6 frames: closed → lid rising → open with gold glowing inside. Anchor bottom centre. */
function chest(frame: number): PixelCanvas {
  const W = 32;
  const H = 30;
  const c = new PixelCanvas(W, H);
  const x0 = 4;
  const x1 = 27;
  const baseTop = 17;
  const bottom = 27;
  // body
  c.fillRect(x0, baseTop, x1 - x0 + 1, bottom - baseTop + 1, (x, y) => (y === bottom ? RAMP.wood[0] : (y - baseTop) % 4 === 3 ? RAMP.wood[1] : x < 12 ? RAMP.wood[3] : RAMP.wood[2]));
  for (const bx of [x0 + 3, x1 - 3]) for (let y = baseTop; y <= bottom; y++) c.set(bx, y, y % 2 ? RAMP.brass[2] : RAMP.brass[3]);
  for (let x = x0; x <= x1; x++) c.set(x, baseTop, RAMP.brass[1]);
  // gold inside when open
  const open = Math.min(1, frame / 3);
  if (frame >= 2) {
    c.fillRect(x0 + 1, baseTop - 2, x1 - x0 - 1, 3, (x, y) => (bayer(x, y) < 0.5 ? RAMP.brass[3] : RAMP.brass[2]));
    for (const [x, y] of [[9, 14], [13, 13], [18, 14], [22, 13], [15, 12]]) {
      c.set(x!, y!, RAMP.brass[3]);
      c.set(x! + 1, y!, RAMP.brass[2]);
    }
    if (frame >= 4) c.set(12, 13, C.white);
  }
  // lid: rotates back (drawn as a shrinking front face that rises)
  const lidH = Math.round(7 * (1 - open * 0.75));
  const lidBottom = baseTop - 1 - Math.round(open * 8);
  c.fillRect(x0, lidBottom - lidH, x1 - x0 + 1, lidH + 1, (x, y) => (y === lidBottom - lidH ? RAMP.wood[4] : x < 12 ? RAMP.wood[3] : RAMP.wood[2]));
  for (const bx of [x0 + 3, x1 - 3]) for (let y = lidBottom - lidH; y <= lidBottom; y++) c.set(bx, y, RAMP.brass[3]);
  for (let x = x0; x <= x1; x++) c.set(x, lidBottom, RAMP.brass[1]);
  // lock plate
  if (frame === 0) {
    c.fillRect(14, 15, 4, 4, RAMP.brass[3]);
    c.set(15, 17, C.ink);
    c.set(16, 17, C.ink);
  }
  c.outline(C.ink);
  // glow rays when open (no outline)
  if (frame >= 3) {
    for (let i = 0; i < 6; i++) {
      const x = 7 + i * 3.6;
      for (let y = 2 + (i % 2) * 2; y < lidBottom - lidH - 1; y += 2) if ((x + y + frame) % 3 !== 0) c.set(x, y, frame % 2 ? `${C.lanternHi}c0` : `${C.lantern}a0`);
    }
  }
  return c;
}

function sparkle(frame: number): PixelCanvas {
  const c = new PixelCanvas(9, 9);
  const arm = frame + 1;
  for (let i = -arm; i <= arm; i++) {
    c.set(4 + i, 4, i === 0 ? C.white : RAMP.brass[3]);
    c.set(4, 4 + i, i === 0 ? C.white : RAMP.brass[3]);
  }
  if (frame === 2) for (const [x, y] of [[2, 2], [6, 2], [2, 6], [6, 6]]) c.set(x!, y!, C.lanternHi);
  return c;
}

function coin(frame: number): PixelCanvas {
  const c = new PixelCanvas(8, 8);
  const w = [3, 2, 1, 2][frame]!;
  c.fillEllipse(4, 4, w + 0.5, 3.5, RAMP.brass[2]);
  c.fillEllipse(4 - (w > 1 ? 0.5 : 0), 3.6, Math.max(0.5, w - 0.6), 2.6, RAMP.brass[3]);
  if (w > 1) c.set(3, 2, C.white);
  c.outline(C.ink);
  return c;
}

function dust(frame: number): PixelCanvas {
  const c = new PixelCanvas(14, 12);
  const r = 2 + frame * 1.2;
  const col = frame < 2 ? RAMP.sand[3] : RAMP.sand[2];
  for (const [ox, oy] of [[-2, 0], [2, -1], [0, -2]]) c.fillEllipse(7 + ox! * (1 + frame * 0.3), 7 + oy!, r * 0.7, r * 0.6, (x, y) => (frame === 3 && bayer(x, y) < 0.5 ? null : col));
  return c;
}

function smoke(): PixelCanvas {
  const c = new PixelCanvas(10, 10);
  c.fillEllipse(5, 5, 4.2, 4.2, RAMP.stone[3]);
  c.fillEllipse(4.4, 4.4, 3.4, 3.4, RAMP.stone[4]);
  c.fillEllipse(3.6, 3.6, 1.6, 1.6, RAMP.stone[5]);
  return c;
}

function splash(frame: number): PixelCanvas {
  const c = new PixelCanvas(15, 18);
  const cx = 7.5;
  const ring = (rx: number) => {
    for (let x = 0; x < 15; x++) for (let y = 13; y < 18; y++) {
      const d = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - 16) / (rx * 0.4));
      if (d <= 1 && d > 0.7) c.set(x, y, C.foam);
    }
  };
  ring(3 + frame * 1.3);
  if (frame < 3) {
    const h = [5, 10, 6][frame]!;
    for (let y = 16 - h; y < 16; y++) for (let x = 6; x < 9; x++) c.set(x, y, y < 16 - h + 2 ? C.foam : C.spray);
    for (const [x, y] of [[4, 16 - h - 1], [10, 16 - h], [7, 16 - h - 3]]) c.set(x!, y!, C.foam);
  }
  return c;
}

function ripple(frame: number): PixelCanvas {
  const c = new PixelCanvas(27, 13);
  const r = [4.5, 8.5, 12.5][frame]!;
  for (let y = 0; y < 13; y++)
    for (let x = 0; x < 27; x++) {
      const d = Math.hypot(x + 0.5 - 13.5, (y + 0.5 - 6.5) / 0.45);
      if (d <= r && d > r - 1.2 && (frame < 2 || bayer(x, y) < 0.6)) c.set(x, y, frame === 2 ? C.spray : C.foam);
    }
  return c;
}

/** Soft additive glow for lanterns and lit windows at night. */
function glow(size: number): PixelCanvas {
  const c = new PixelCanvas(size, size);
  const r = size / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - r, y + 0.5 - r) / r;
      if (d > 1) continue;
      const a = Math.round((1 - d) ** 2 * 200);
      if (a > 6) c.set(x, y, `${C.lantern}${a.toString(16).padStart(2, "0")}`);
    }
  return c;
}

/** Dashed gold selection ellipse. */
function halo(rx: number, ry: number): PixelCanvas {
  const W = Math.ceil(rx * 2) + 4;
  const H = Math.ceil(ry * 2) + 4;
  const c = new PixelCanvas(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot((x + 0.5 - W / 2) / rx, (y + 0.5 - H / 2) / ry);
      if (d <= 1 && d > 1 - 2.2 / ry) {
        const a = Math.atan2(y - H / 2, x - W / 2);
        if (Math.floor(((a + Math.PI) / (Math.PI * 2)) * 28) % 2 === 0) c.set(x, y, d > 1 - 1.1 / ry ? RAMP.brass[3] : RAMP.brass[1]);
      }
    }
  return c;
}

function wake(): PixelCanvas {
  const c = new PixelCanvas(3, 2);
  c.set(0, 0, C.foam);
  c.set(1, 0, C.foam);
  c.set(2, 0, C.spray);
  c.set(1, 1, C.spray);
  return c;
}

export function renderFx(): FrameIn[] {
  const out: FrameIn[] = [];
  for (let i = 0; i < 6; i++) out.push(f(`chest_${i}`, chest(i), 16, 27));
  for (let i = 0; i < 3; i++) out.push(f(`sparkle_${i}`, sparkle(i), 4, 4));
  for (let i = 0; i < 4; i++) out.push(f(`coin_${i}`, coin(i), 4, 4));
  for (let i = 0; i < 4; i++) out.push(f(`dust_${i}`, dust(i), 7, 9));
  out.push(f("smoke", smoke(), 5, 5));
  for (let i = 0; i < 4; i++) out.push(f(`splash_${i}`, splash(i), 7, 16));
  for (let i = 0; i < 3; i++) out.push(f(`ripple_${i}`, ripple(i), 13, 6));
  out.push(f("glow_s", glow(16), 8, 8));
  out.push(f("glow_m", glow(32), 16, 16));
  out.push(f("halo_s", halo(26, 12), 28, 14));
  out.push(f("halo_l", halo(56, 24), 58, 26));
  out.push(f("wake", wake(), 1, 1));
  return out;
}
