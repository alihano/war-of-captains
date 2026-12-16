/** Island props and characters drawn directly as pixel art (anchors at the ground contact point). */
import { bayer, PixelCanvas, type Color } from "./lib/canvas";
import type { FrameIn } from "./lib/atlas";
import { pixelNoise } from "./lib/noise";
import { C, RAMP } from "./palette";

const SHADOW = "#0a1f1460";

function frame(name: string, c: PixelCanvas, ax: number, ay: number): FrameIn {
  return { name, canvas: c, ax, ay };
}

/** A leaning palm: segmented trunk, drooping fronds lit from the upper left, coconuts and a soft ground shadow. */
function palm(seed: number, height: number, lean: number): PixelCanvas {
  const W = 44;
  const H = height + 18;
  const c = new PixelCanvas(W, H);
  const bx = 18;
  const by = H - 3;
  // ground shadow (to the south-east)
  c.fillEllipse(bx + 6, by + 1, 9, 2.5, SHADOW);
  // trunk
  const top: [number, number] = [bx + lean, by - height];
  for (let i = 0; i <= height; i++) {
    const t = i / height;
    const x = Math.round(bx + lean * t * t);
    const y = by - i;
    const ring = i % 3 === 0;
    c.set(x - 1, y, ring ? RAMP.wood[1] : RAMP.wood[3]);
    c.set(x, y, ring ? RAMP.wood[2] : RAMP.wood[4]);
    c.set(x + 1, y, ring ? RAMP.wood[1] : RAMP.wood[2]);
  }
  // fronds: quadratic curves drawn as 2-px strips, light on top
  const angles = [-2.9, -2.35, -1.75, -1.2, -0.55, 0.15, 0.75, 2.4, 3.1];
  angles.forEach((a0, k) => {
    const a = a0 + (pixelNoise(k, seed, 7) - 0.5) * 0.25;
    const len = 9 + pixelNoise(k, seed, 9) * 5;
    const ex = top[0] + Math.cos(a) * len;
    const ey = top[1] + Math.sin(a) * len * 0.55 + 4 + Math.abs(Math.cos(a)) * 2;
    const mx = top[0] + Math.cos(a) * len * 0.5;
    const my = top[1] + Math.sin(a) * len * 0.35 - 2.5;
    for (let s = 0; s <= 1; s += 0.04) {
      const x = (1 - s) * (1 - s) * top[0] + 2 * (1 - s) * s * mx + s * s * ex;
      const y = (1 - s) * (1 - s) * top[1] + 2 * (1 - s) * s * my + s * s * ey;
      const w = s < 0.85 ? 1 : 0;
      c.set(x, y, s < 0.2 ? RAMP.leaf[2] : RAMP.leaf[3]);
      c.set(x, y + 1, RAMP.leaf[1]);
      if (w) c.set(x, y - 1, a < -1.2 && a > -2.2 ? RAMP.leaf[4] : RAMP.leaf[3]);
      // leaflets
      if (Math.round(s * 25) % 3 === 0 && s > 0.2) c.set(x, y + 2, RAMP.leaf[1]);
    }
  });
  // coconuts
  c.set(top[0] - 1, top[1] + 2, RAMP.wood[1]);
  c.set(top[0], top[1] + 2, RAMP.wood[2]);
  c.set(top[0] + 1, top[1] + 3, RAMP.wood[1]);
  c.outline(C.ink);
  return c;
}

function bush(seed: number, r: number): PixelCanvas {
  const W = r * 2 + 6;
  const H = Math.round(r * 1.5) + 6;
  const c = new PixelCanvas(W, H);
  const cx = W / 2;
  const cy = H - 3 - r * 0.6;
  c.fillEllipse(cx + 2, H - 3, r, 2, SHADOW);
  for (let k = 0; k < 5; k++) {
    const ox = (pixelNoise(k, seed, 3) - 0.5) * r;
    const oy = (pixelNoise(k, seed, 5) - 0.5) * r * 0.5;
    const rr = r * (0.55 + pixelNoise(k, seed, 11) * 0.35);
    c.fillEllipse(cx + ox, cy + oy, rr, rr * 0.8, (x, y) => {
      const lx = (x - (cx + ox)) / rr;
      const ly = (y - (cy + oy)) / rr;
      const t = 0.55 - lx * 0.3 - ly * 0.45;
      return t > 0.75 ? RAMP.leaf[4] : t > 0.5 ? RAMP.leaf[3] : t > 0.3 ? RAMP.leaf[2] : RAMP.leaf[1];
    });
  }
  // a few flowers
  if (seed % 2 === 0) for (let k = 0; k < 3; k++) c.set(cx - r / 2 + pixelNoise(k, seed, 13) * r, cy - r / 3 + pixelNoise(k, seed, 17) * r * 0.5, C.flower3);
  c.outline(C.ink);
  return c;
}

function rock(seed: number, r: number, inWater: boolean): PixelCanvas {
  const W = r * 2 + 8;
  const H = Math.round(r * 1.4) + 8;
  const c = new PixelCanvas(W, H);
  const cx = W / 2;
  const cy = H - 4 - r * 0.45;
  if (inWater) {
    c.fillEllipse(cx, H - 4, r + 3, 2.6, C.spray);
    c.fillEllipse(cx, H - 4, r + 1.5, 1.8, C.foam);
  } else c.fillEllipse(cx + 2, H - 3, r, 2, SHADOW);
  const pts: [number, number][] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const rr = r * (0.75 + pixelNoise(i, seed, 19) * 0.35);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.7 + (Math.sin(a) > 0 ? 0 : -2)]);
  }
  c.fillPoly(pts, (x, y) => {
    const t = 0.55 - ((x - cx) / r) * 0.35 - ((y - cy) / r) * 0.5 + (bayer(x, y) - 0.5) * 0.15;
    return t > 0.8 ? RAMP.rock[4] : t > 0.55 ? RAMP.rock[3] : t > 0.3 ? RAMP.rock[2] : RAMP.rock[1];
  });
  c.outline(C.ink);
  return c;
}

/** A sailor walking (4 frames, facing right; flip for left). */
function sailor(shirt: Color, hat: Color, f: number): PixelCanvas {
  const c = new PixelCanvas(7, 11);
  const skin = RAMP.skin[2];
  const bob = f % 2;
  const y0 = 1 + bob;
  for (const [x, y, col] of [
    [2, y0, hat],
    [3, y0, hat],
    [4, y0, hat],
    [2, y0 + 1, skin],
    [3, y0 + 1, skin],
    [4, y0 + 1, RAMP.skin[1]],
    [2, y0 + 2, shirt],
    [3, y0 + 2, shirt],
    [4, y0 + 2, shirt],
    [2, y0 + 3, shirt],
    [3, y0 + 3, shirt],
    [4, y0 + 3, shirt],
    [2, y0 + 4, RAMP.wood[1]],
    [3, y0 + 4, RAMP.wood[1]],
    [4, y0 + 4, RAMP.wood[1]],
  ] as const)
    c.set(x, y, col);
  // arms swing
  const arm = [0, 1, 0, -1][f]!;
  c.set(1, y0 + 2 + (arm > 0 ? 1 : 0), skin);
  c.set(5, y0 + 2 + (arm < 0 ? 1 : 0), skin);
  // legs
  const legs = [
    [2, 4],
    [3, 3],
    [2, 4],
    [3, 3],
  ][f]!;
  const ly = y0 + 5;
  c.set(legs[0]!, ly, RAMP.navy[2]);
  c.set(legs[1]!, ly, RAMP.navy[2]);
  c.set(legs[0]!, ly + 1, RAMP.navy[3]);
  c.set(legs[1]!, ly + 1, RAMP.navy[3]);
  c.outline(C.ink);
  return c;
}

/** A shipwright swinging a hammer (2 frames). */
function worker(f: number): PixelCanvas {
  const c = new PixelCanvas(9, 11);
  const skin = RAMP.skin[1];
  const px: [number, number, Color][] = [
    [3, 2, RAMP.crimson[2]],
    [4, 2, RAMP.crimson[2]],
    [3, 3, skin],
    [4, 3, skin],
    [3, 4, C.white],
    [4, 4, C.white],
    [3, 5, C.white],
    [4, 5, C.white],
    [3, 6, RAMP.wood[1]],
    [4, 6, RAMP.wood[1]],
    [3, 7, RAMP.navy[2]],
    [4, 7, RAMP.navy[2]],
    [3, 8, RAMP.navy[3]],
    [4, 8, RAMP.navy[3]],
  ];
  for (const [x, y, col] of px) c.set(x, y, col);
  if (f === 0) {
    c.set(5, 3, skin);
    c.set(6, 2, RAMP.wood[3]);
    c.set(6, 1, RAMP.iron[3]);
    c.set(7, 1, RAMP.iron[3]);
  } else {
    c.set(5, 5, skin);
    c.set(6, 6, RAMP.wood[3]);
    c.set(7, 6, RAMP.iron[3]);
    c.set(7, 7, RAMP.iron[3]);
  }
  c.set(2, 5, skin);
  c.outline(C.ink);
  return c;
}

/** The War of Captains flag waving (4 frames): crimson field, white skull. Attach at the left edge. */
function flag(f: number, small: boolean): PixelCanvas {
  const W = small ? 11 : 15;
  const fh = small ? 5 : 7;
  const c = new PixelCanvas(W, fh + 4);
  for (let x = 1; x < W - 1; x++) {
    const wave = Math.round(Math.sin(x * 0.6 - f * (Math.PI / 2)) * Math.min(1, x / 4));
    for (let y = 0; y < fh; y++) c.set(x, 1 + y + wave, y === 0 ? RAMP.crimson[3] : y === fh - 1 ? RAMP.crimson[1] : RAMP.crimson[2]);
  }
  const mx = small ? 4 : 6;
  const w0 = Math.round(Math.sin(mx * 0.6 - f * (Math.PI / 2)));
  c.set(mx, (small ? 2 : 3) + w0, C.white);
  c.set(mx + 1, (small ? 2 : 3) + w0, C.white);
  if (!small) {
    c.set(mx, 4 + w0, C.white);
    c.set(mx + 1, 4 + w0, C.white);
    c.set(mx - 1, 5 + w0, C.white);
    c.set(mx + 2, 5 + w0, C.white);
  }
  c.outline(C.ink);
  return c;
}

function gull(f: number): PixelCanvas {
  const c = new PixelCanvas(11, 6);
  const W = C.white;
  const G = RAMP.rock[3];
  c.set(5, 3, W);
  c.set(6, 3, W);
  const wing = f === 0 ? [[4, 2], [3, 1], [2, 1], [7, 2], [8, 1], [9, 1]] : [[4, 3], [3, 4], [2, 4], [7, 3], [8, 4], [9, 4]];
  for (const [x, y] of wing) c.set(x!, y!, W);
  c.set(1, f === 0 ? 2 : 4, G);
  c.set(10, f === 0 ? 2 : 4, G);
  c.set(7, 3, C.flower2);
  c.outline("#2a3438");
  return c;
}

function fish(): PixelCanvas {
  const c = new PixelCanvas(9, 4);
  const col = "#0e5a6e90";
  for (const [x, y] of [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [2, 2], [3, 2], [4, 2], [6, 0], [6, 2], [7, 1]]) c.set(x!, y!, col);
  return c;
}

export function renderProps(): FrameIn[] {
  const out: FrameIn[] = [];
  const palms = [
    palm(1, 24, 5),
    palm(2, 20, -4),
    palm(3, 28, 8),
    palm(4, 18, -7),
  ];
  palms.forEach((p, i) => out.push(frame(`palm_${i}`, p, 18, p.h - 3)));
  [bush(2, 6), bush(5, 8), bush(8, 5)].forEach((b, i) => out.push(frame(`bush_${i}`, b, b.w / 2, b.h - 3)));
  [rock(3, 6, false), rock(7, 4, false)].forEach((r, i) => out.push(frame(`rock_${i}`, r, r.w / 2, r.h - 4)));
  [rock(11, 7, true), rock(13, 5, true), rock(17, 9, true)].forEach((r, i) => out.push(frame(`searock_${i}`, r, r.w / 2, r.h - 4)));
  const crews: [string, Color, Color][] = [
    ["a", C.white, RAMP.crimson[2]],
    ["b", RAMP.teal[2], RAMP.navy[1]],
    ["c", RAMP.crimson[2], C.black],
    ["d", RAMP.cloth[2], RAMP.brass[2]],
  ];
  for (const [id, shirt, hat] of crews) for (let f = 0; f < 4; f++) out.push(frame(`sailor_${id}_${f}`, sailor(shirt, hat, f), 3, 10));
  for (let f = 0; f < 2; f++) out.push(frame(`worker_${f}`, worker(f), 4, 10));
  for (let f = 0; f < 4; f++) out.push(frame(`flag_${f}`, flag(f, false), 0, 1));
  for (let f = 0; f < 4; f++) out.push(frame(`pennant_${f}`, flag(f, true), 0, 1));
  for (let f = 0; f < 2; f++) out.push(frame(`gull_${f}`, gull(f), 5, 3));
  out.push(frame("fish", fish(), 4, 2));
  return out;
}
