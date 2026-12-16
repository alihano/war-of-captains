/**
 * Battle damage on a wooden hull, drawn once on canvases.
 *
 * A round shot breaks the planks, and each plank (a band along the hull) snaps at its own point, so the hole is stepped
 * along the grain. Its broken ends are torn into splinters of fresh pale wood, the paint has flaked off round them, the
 * seams have sprung and splits run away along the planks. Grapeshot leaves a scatter of small splintered punctures.
 * Fire shot chars the planks and crazes them into small irregular scales with ash on their edges, blisters the paint
 * round them and leaves a soot plume rising in a V; the deeper cracks glow on a canvas of their own, so they can cool.
 *
 * Everything outside the damage is transparent, so the ship's own paint shows through, darkened where the planks are
 * pushed in. Every colour canvas comes with a height canvas (for a bump map) drawn from the same shapes. Canvas y runs
 * down: the top of a canvas is up on the hull. Seeded, so the same seed always draws the same mark.
 */

export const ART_W = 512;
export const ART_H = 384;
/** The size of the decal plane the art is drawn for (model units). */
export const PLANE_W = 1.5;
export const PLANE_H = 1.1;

/** A broken plank end in plane units, and the way into the hole from it (along the planks). */
export interface Rim {
  x: number;
  y: number;
  dir: 1 | -1;
}
export interface BreachArt {
  color: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  rims: Rim[];
}
export interface BurnArt {
  color: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  glow: HTMLCanvasElement;
}

type Ctx = CanvasRenderingContext2D;

/** mulberry32: a small seeded random in [0, 1). */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const canvas = (fill?: string) => {
  const c = document.createElement("canvas");
  c.width = ART_W;
  c.height = ART_H;
  const g = c.getContext("2d")!;
  if (fill) {
    g.fillStyle = fill;
    g.fillRect(0, 0, ART_W, ART_H);
  }
  return [c, g] as const;
};

/** A height for the bump map, 0 (deep) … 255 (raised); 128 is the hull's face. */
const grey = (v: number, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;
const toPlane = (px: number, py: number) => ({ x: (px / ART_W - 0.5) * PLANE_W, y: (0.5 - py / ART_H) * PLANE_H });

/** Wood: weathered under the paint, or fresh where it has just broken (`fresh`), a little different every time. */
const woodColour = (R: () => number, fresh: boolean, dim = 1) => {
  const hue = 28 + R() * 8;
  const sat = fresh ? 24 + R() * 12 : 26 + R() * 12;
  const light = (fresh ? 42 + R() * 14 : 22 + R() * 11) * dim;
  return `hsl(${hue.toFixed(1)},${sat.toFixed(1)}%,${light.toFixed(1)}%)`;
};

/** A ragged closed outline round (cx, cy), radii rx × ry, `jag` its roughness. */
const raggedPath = (R: () => number, cx: number, cy: number, rx: number, ry: number, points: number, jag: number) => {
  const p = new Path2D();
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const k = 1 - jag + R() * jag * 2;
    const x = cx + Math.cos(a) * rx * k;
    const y = cy + Math.sin(a) * ry * k;
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
};

/** A soft elliptical blot (radial gradient), `from` at the centre fading to nothing. */
const blot = (g: Ctx, cx: number, cy: number, rx: number, ry: number, from: string, to: string, inner = 0) => {
  g.save();
  g.translate(cx, cy);
  g.scale(1, ry / rx);
  const gr = g.createRadialGradient(0, 0, rx * inner, 0, 0, rx);
  gr.addColorStop(0, from);
  gr.addColorStop(1, to);
  g.fillStyle = gr;
  g.fillRect(-rx, -rx, rx * 2, rx * 2);
  g.restore();
};

/** A split running along the grain: a wavering line that tapers and fades. */
const split = (g: Ctx, R: () => number, x: number, y: number, dir: number, length: number, width: number, colour: (a: number) => string) => {
  const steps = Math.max(3, Math.round(length / 7));
  let px = x;
  let py = y;
  for (let i = 0; i < steps; i++) {
    const f = i / steps;
    const nx = Math.max(10, Math.min(ART_W - 10, px + dir * (length / steps)));
    const ny = py + (R() - 0.5) * 2.4;
    g.strokeStyle = colour(1 - f * 0.85);
    g.lineWidth = Math.max(0.4, width * (1 - f));
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(nx, ny);
    g.stroke();
    px = nx;
    py = ny;
  }
};

type Pt = [number, number];

/** A tooth of a torn plank end: the splinter between two valleys (a, b) pointing into the hole at `tip`. */
interface Tooth {
  a: Pt;
  tip: Pt;
  b: Pt;
  /** From the hole towards the sound plank, along the grain. */
  out: 1 | -1;
}

/** Where one plank is broken open: its outline, the splinters of its torn ends, its top and bottom. */
interface Opening {
  pts: Pt[];
  teeth: Tooth[];
  yT: number;
  yB: number;
  /** The deepest points of the tear into the plank, left and right (splits run on from there). */
  ends: { x: number; y: number; out: 1 | -1 }[];
}

/**
 * A plank's end torn along the grain, from (xa, ya) to (xb, yb): a zigzag of long, narrow splinters pointing into the
 * hole (against `out`), valleys between them running back into the plank. `depth` caps how far a splinter reaches.
 */
const zigzag = (R: () => number, xa: number, ya: number, xb: number, yb: number, out: 1 | -1, k: number, depth: number) => {
  const pts: Pt[] = [];
  const teeth: Tooth[] = [];
  // many splinters of very different lengths, unevenly spaced: mostly short and ragged, now and then a long one
  const n = 6 + Math.floor(R() * 5);
  const cuts = Array.from({ length: n - 1 }, () => R()).sort((p, q) => p - q);
  cuts.push(1);
  let prev: Pt = [xa, ya];
  let deepest: Pt = [xa, ya];
  let f0 = 0;
  for (let i = 0; i < n; i++) {
    const fv = cuts[i]!;
    const ft = f0 + (fv - f0) * (0.3 + R() * 0.4);
    f0 = fv;
    const reach = Math.min(depth, (R() < 0.55 ? 2 + R() * 6 : 8 + R() * R() * 34) * k);
    const tip: Pt = [xa + (xb - xa) * ft - out * reach, ya + (yb - ya) * ft + (R() - 0.5) * 1.5 * k];
    const v: Pt = i === n - 1 ? [xb, yb] : [xa + (xb - xa) * fv + out * (1 + R() * 9) * k, ya + (yb - ya) * fv];
    pts.push(tip, v);
    teeth.push({ a: prev, tip, b: v, out });
    if ((v[0] - deepest[0]) * out > 0) deepest = v;
    prev = v;
  }
  return { pts, teeth, deepest };
};

/**
 * One plank broken open between yT and yB: the top and bottom are the plank's seams (straight) or, where only part of
 * its width broke away, a rough tear; the two ends are torn into splinters.
 */
const opening = (R: () => number, yT: number, yB: number, xlT: number, xlB: number, xrT: number, xrB: number, roughTop: boolean, roughBot: boolean, k: number): Opening => {
  const pts: Pt[] = [];
  const teeth: Tooth[] = [];
  const depth = Math.max(4, Math.min(xrT - xlT, xrB - xlB) * 0.36);
  const edge = (xa: number, xb: number, y: number, rough: boolean, into: number) => {
    const n = Math.max(1, Math.round(Math.abs(xb - xa) / (5 + 7 * k)));
    for (let i = 0; i <= n; i++) {
      let yy = y;
      if (rough && i > 0 && i < n) yy += (R() - 0.5) * 5 * k + (R() < 0.35 ? into * (2 + R() * 7) * k : 0);
      pts.push([xa + ((xb - xa) * i) / n, yy]);
    }
  };
  edge(xlT, xrT, yT, roughTop, 1);
  const right = zigzag(R, xrT, yT, xrB, yB, 1, k, depth);
  pts.push(...right.pts);
  edge(xrB, xlB, yB, roughBot, -1);
  const left = zigzag(R, xlB, yB, xlT, yT, -1, k, depth);
  pts.push(...left.pts);
  teeth.push(...right.teeth, ...left.teeth);
  return { pts, teeth, yT, yB, ends: [{ x: right.deepest[0], y: right.deepest[1], out: 1 }, { x: left.deepest[0], y: left.deepest[1], out: -1 }] };
};

const pathOf = (pts: Pt[]) => {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
  return p;
};

/** The splinters of a torn end: fresh wood, paler at the root and darker towards the point, with fibres and a shadowed underside. */
const drawTeeth = (g: Ctx, h: Ctx, R: () => number, teeth: Tooth[], k: number, dim: number) => {
  for (const t of teeth) {
    const [ax, ay] = t.a;
    const [bx, by] = t.b;
    const [tx, ty] = t.tip;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const tri = pathOf([t.a, t.tip, t.b]);
    const fill = g.createLinearGradient(mx, my, tx, ty);
    fill.addColorStop(0, woodColour(R, true, dim));
    fill.addColorStop(1, woodColour(R, true, dim * 0.66));
    g.fillStyle = fill;
    g.fill(tri);
    // fibres along the splinter
    g.save();
    g.clip(tri);
    for (let i = 0; i < 4; i++) {
      const f = R();
      g.strokeStyle = R() < 0.5 ? `rgba(60,34,14,${0.3 + R() * 0.3})` : `rgba(245,220,180,${0.15 + R() * 0.2})`;
      g.lineWidth = 0.5 + R() * 0.7;
      g.beginPath();
      g.moveTo(ax + (bx - ax) * f, ay + (by - ay) * f);
      g.lineTo(tx + (R() - 0.5) * 3, ty + (R() - 0.5) * 2);
      g.stroke();
    }
    g.restore();
    // the shadow under the splinter's lower edge
    const lower: [Pt, Pt] = ay > by ? [t.a, t.tip] : [t.tip, t.b];
    g.strokeStyle = "rgba(18,9,3,0.6)";
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(lower[0][0], lower[0][1]);
    g.lineTo(lower[1][0], lower[1][1]);
    g.stroke();
    const hb = h.createLinearGradient(mx, my, tx, ty);
    hb.addColorStop(0, grey(170));
    hb.addColorStop(1, grey(126));
    h.fillStyle = hb;
    h.fill(tri);
    // now and then a loose sliver reaching on past the point
    if (R() < 0.4) {
      const len = (8 + R() * 24) * k;
      const w = (0.8 + R() * 1.4) * Math.max(0.6, k);
      const ex = tx - t.out * len;
      const ey = ty + (R() - 0.5) * 4 * k;
      g.fillStyle = woodColour(R, true, dim * 0.75);
      g.beginPath();
      g.moveTo(tx + t.out * 3, ty - w);
      g.lineTo(ex, ey);
      g.lineTo(tx + t.out * 3, ty + w);
      g.closePath();
      g.fill();
    }
  }
};

/**
 * A round shot's breach (`breach`), or grapeshot's scatter of small punctures (`pock`).
 */
export function drawBreach(seed: number, mode: "breach" | "pock" = "breach"): BreachArt {
  const R = rng(seed);
  const [color, g] = canvas();
  const [bump, h] = canvas(grey(128));
  const pock = mode === "pock";
  const plank = pock ? 34 + R() * 6 : 44 + R() * 8;
  const cx = 256 + (R() - 0.5) * 24;
  const cy = 192 + (R() - 0.5) * 16;
  const rx = pock ? 150 : 94 + R() * 20;
  const ry = pock ? 105 : 84 + R() * 14;
  const seam0 = -R() * plank;
  const k = pock ? 0.38 : 1;

  // ---- where the planks are broken open
  const opens: Opening[] = [];
  if (pock) {
    // grapeshot: small punctures, each through the middle of one plank, scattered over the patch
    const n = 6 + Math.floor(R() * 3);
    const boxes: [number, number, number, number][] = [];
    for (let i = 0; i < n * 5 && opens.length < n; i++) {
      const a = R() * Math.PI * 2;
      const d = Math.sqrt(R());
      const x = cx + Math.cos(a) * rx * d * 0.85;
      const y = cy + Math.sin(a) * ry * d * 0.85;
      const top = seam0 + Math.floor((y - seam0) / plank) * plank;
      const yT = top + plank * (0.14 + R() * 0.16);
      const yB = top + plank * (0.7 + R() * 0.16);
      const w = 13 + R() * 14;
      const box: [number, number, number, number] = [x - w / 2 - 12, yT - 8, x + w / 2 + 12, yB + 8];
      if (boxes.some((o) => o[0] < box[2] && box[0] < o[2] && o[1] < box[3] && box[1] < o[3])) continue;
      boxes.push(box);
      const sk = (R() - 0.5) * 6;
      opens.push(opening(R, yT, yB, x - w / 2 + sk, x - w / 2 - sk, x + w / 2 - sk, x + w / 2 + sk, true, true, k));
    }
  } else {
    // round shot: the planks across the hole each snap at their own points; the top and bottom ones only partly
    const bands: number[] = [];
    for (let y0 = seam0; y0 < ART_H; y0 += plank) {
      const t = (y0 + plank / 2 - cy) / ry;
      if (Math.abs(t) < 0.97) bands.push(y0);
    }
    const halfAt = (y: number) => rx * Math.sqrt(Math.max(0.05, 1 - ((y - cy) / ry) ** 2));
    bands.forEach((y0, i) => {
      const first = i === 0;
      const last = i === bands.length - 1;
      const yT = first ? y0 + plank * (0.15 + R() * 0.3) : y0;
      const yB = last ? y0 + plank * (0.55 + R() * 0.3) : y0 + plank;
      const hT = halfAt(yT);
      const hB = halfAt(yB);
      const shift = (R() - 0.5) * rx * 0.3;
      opens.push(
        opening(R, yT, yB, cx + shift - hT * (0.55 + R() * 0.55), cx + shift - hB * (0.55 + R() * 0.55), cx + shift + hT * (0.55 + R() * 0.55), cx + shift + hB * (0.55 + R() * 0.55), first, last, k),
      );
    });
  }

  // ---- the planks pushed in round the hole: the paint darkens towards it
  if (pock) {
    for (const o of opens) {
      const mx = (o.ends[0]!.x + o.ends[1]!.x) / 2;
      const my = (o.yT + o.yB) / 2;
      blot(g, mx, my, 26, 18, "rgba(0,0,0,0.32)", "rgba(0,0,0,0)", 0.2);
      blot(h, mx, my, 26, 18, grey(100), grey(128, 0), 0.2);
    }
  } else {
    blot(g, cx, cy, rx * 1.5, ry * 1.45, "rgba(0,0,0,0.4)", "rgba(0,0,0,0)", 0.45);
    blot(h, cx, cy, rx * 1.5, ry * 1.45, grey(88), grey(128, 0), 0.45);
  }

  // ---- seams sprung by the blow: the gaps between the planks open up near the hole
  if (!pock) {
    for (let y = seam0; y < ART_H; y += plank) {
      if (Math.abs(y - cy) > ry * 1.5) continue;
      const reach = rx * (1.25 + R() * 0.6) * Math.sqrt(Math.max(0.15, 1 - ((y - cy) / (ry * 1.6)) ** 2));
      const x0 = Math.max(12, cx - reach);
      const x1 = Math.min(ART_W - 12, cx + reach);
      for (const [ctx, col] of [
        [g, (a: number) => `rgba(8,5,3,${a})`],
        [h, (a: number) => grey(60, a)],
      ] as const) {
        const gr = ctx.createLinearGradient(x0, 0, x1, 0);
        gr.addColorStop(0, col(0));
        gr.addColorStop(0.5, col(0.6));
        gr.addColorStop(1, col(0));
        ctx.strokeStyle = gr;
        ctx.lineWidth = 1.3 + R() * 1.1;
        ctx.beginPath();
        ctx.moveTo(x0, y + (R() - 0.5));
        ctx.lineTo(x1, y + (R() - 0.5));
        ctx.stroke();
      }
    }
  }

  // ---- paint flaked off round the break: irregular flakes along the edge, longer ones along the grain at the ends
  const flake = (x: number, y: number, rxf: number, ryf: number) => {
    const p = raggedPath(R, x, y, rxf, ryf, 9, 0.45);
    g.fillStyle = woodColour(R, false);
    g.fill(p);
    // a little grain in it
    g.save();
    g.clip(p);
    for (let yy = y - ryf; yy < y + ryf; yy += 1.5 + R() * 2.5) {
      g.strokeStyle = `rgba(36,20,9,${0.2 + R() * 0.3})`;
      g.lineWidth = 0.5 + R() * 0.6;
      g.beginPath();
      g.moveTo(x - rxf, yy);
      g.lineTo(x + rxf, yy + (R() - 0.5));
      g.stroke();
    }
    g.restore();
    h.fillStyle = grey(112);
    h.fill(p);
  };
  for (const o of opens) {
    for (let i = 0; i < o.pts.length; i++) {
      const [x0, y0] = o.pts[i]!;
      const [x1, y1] = o.pts[(i + 1) % o.pts.length]!;
      const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / (7 * Math.max(0.6, k))));
      for (let s = 0; s < steps; s++) {
        if (R() > 0.7) continue;
        const f = s / steps;
        const r = (2.5 + R() * 6) * Math.max(0.5, k);
        flake(x0 + (x1 - x0) * f + (R() - 0.5) * 4 * k, y0 + (y1 - y0) * f + (R() - 0.5) * 3 * k, r * 1.7, r);
      }
    }
    for (const e of o.ends) {
      if (R() < 0.75) flake(e.x + e.out * (8 + R() * 14) * k, e.y + (R() - 0.5) * 8 * k, (8 + R() * 16) * k, (2.5 + R() * 4) * Math.max(0.6, k));
    }
  }
  if (!pock) {
    for (let i = 0; i < 4; i++) {
      const a = R() * Math.PI * 2;
      const d = 1.05 + R() * 0.3;
      const r = 2 + R() * 4;
      flake(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, r * 1.8, r);
    }
  }

  // ---- the hole: dark inside, a frame of the ship faint in the gloom, the plank above shadowing it
  const holePath = new Path2D();
  for (const o of opens) holePath.addPath(pathOf(o.pts));
  {
    const inside = g.createRadialGradient(cx, cy, 4, cx, cy, rx);
    inside.addColorStop(0, "#040201");
    inside.addColorStop(1, "#170e08");
    g.fillStyle = inside;
    for (const o of opens) g.fill(pathOf(o.pts));
    h.fillStyle = grey(8);
    for (const o of opens) h.fill(pathOf(o.pts));
    g.save();
    g.clip(holePath);
    for (const o of opens) {
      const sh = g.createLinearGradient(0, o.yT - 2, 0, o.yT + 14 * Math.max(0.5, k));
      sh.addColorStop(0, "rgba(0,0,0,0.85)");
      sh.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sh;
      g.fillRect(0, o.yT - 2, ART_W, 18);
    }
    g.restore();
  }

  // ---- the torn ends' splinters of fresh wood
  const rims: Rim[] = [];
  for (const o of opens) {
    drawTeeth(g, h, R, o.teeth, k, 0.88);
    for (const t of o.teeth) if (Math.abs(t.tip[0] - (t.a[0] + t.b[0]) / 2) > 16) rims.push({ ...toPlane(t.tip[0], t.tip[1]), dir: t.out > 0 ? -1 : 1 });
  }

  // ---- splits running on from the tears along the planks, and in the sound planks just above and below
  const crack = (a: number) => `rgba(12,7,3,${0.75 * a})`;
  const crackH = (a: number) => grey(56, a);
  const both = (x: number, y: number, dir: number, len: number, w: number) => {
    const s = Math.floor(R() * 1e9);
    split(g, rng(s), x, y, dir, len, w, crack);
    split(h, rng(s), x, y, dir, len, w, crackH);
  };
  for (const o of opens) {
    for (const e of o.ends) {
      if (R() > (pock ? 0.4 : 0.7)) continue;
      both(e.x, e.y, e.out, (35 + R() * 95) * (pock ? 0.4 : 1), pock ? 1.3 : 2.1);
    }
  }
  if (!pock && opens.length) {
    for (const o of [opens[0]!, opens[opens.length - 1]!]) {
      const up = o === opens[0];
      const y = up ? o.yT - plank * (0.3 + R() * 0.3) : o.yB + plank * (0.3 + R() * 0.3);
      const x = o.ends[1]!.x + (o.ends[0]!.x - o.ends[1]!.x) * (0.2 + R() * 0.6);
      both(x, y, R() < 0.5 ? 1 : -1, 30 + R() * 70, 1.7);
    }
  }

  // ---- fine wood dust round the hole, a little dirt smeared above it
  for (let i = 0; i < (pock ? 40 : 90); i++) {
    const a = R() * Math.PI * 2;
    const d = 0.95 + R() * R() * 0.6;
    g.fillStyle = `rgba(215,185,145,${0.1 + R() * 0.2})`;
    g.fillRect(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 1 + R() * 1.6, 1 + R() * 1.2);
  }
  if (!pock) {
    for (let i = 0; i < 4; i++) {
      blot(g, cx + (R() - 0.5) * rx * 1.4, cy - ry * (0.6 + R() * 0.6), 22 + R() * 30, 8 + R() * 10, "rgba(20,13,8,0.14)", "rgba(20,13,8,0)");
    }
  }
  return { color, bump, rims };
}

/**
 * Fire shot's mark: the planks charred and crazed into small irregular scales (long cracks along the grain, short ones
 * across, never a regular grid), ash pale on the scales' raised edges, the paint blistered round the char, a soot plume
 * rising in a V, and a hot ball buried in the middle. The deepest cracks near the middle glow, unevenly, on `glow`.
 */
export function drawBurn(seed: number): BurnArt {
  const R = rng(seed);
  const [color, g] = canvas();
  const [bump, h] = canvas(grey(128));
  const [glow, gl] = canvas();
  const cx = 256 + (R() - 0.5) * 20;
  const cy = 222 + (R() - 0.5) * 12;
  const rx = 88 + R() * 20;
  const ry = 58 + R() * 12;

  // ---- the soot plume: flames rise, so the stain widens upwards in a V
  for (let k = 0; k < 7; k++) {
    const r = rx * (1.3 - k * 0.07);
    blot(g, cx + (R() - 0.5) * 14, cy - k * 22, r, r * 0.62, "rgba(14,10,8,0.2)", "rgba(14,10,8,0)", 0.1);
  }
  // ---- the wood scorched brown under the paint, round the char
  blot(g, cx, cy - 10, rx * 1.4, ry * 1.6, "rgba(66,34,14,0.55)", "rgba(66,34,14,0)", 0.5);
  blot(h, cx, cy - 10, rx * 1.4, ry * 1.6, grey(118), grey(128, 0), 0.5);
  // ---- the paint blistered in the heat: small, irregular, most of them above the char where the heat rose
  for (let i = 0; i < 46; i++) {
    const a = -Math.PI * (0.05 + R() * 0.9) * (R() < 0.75 ? 1 : -1);
    const d = 1.04 + R() * 0.28;
    const x = cx + Math.cos(a) * rx * d;
    const y = cy + Math.sin(a) * ry * d - (Math.sin(a) < 0 ? R() * 14 : 0);
    const r = 0.9 + R() * 2.2;
    const p = raggedPath(R, x, y, r * 1.4, r, 7, 0.35);
    g.fillStyle = `rgba(40,22,10,${0.45 + R() * 0.3})`;
    g.fill(p);
    g.fillStyle = "rgba(225,190,150,0.16)";
    g.fillRect(x - r * 0.6, y - r * 0.7, r * 0.8, 0.8);
    h.fillStyle = grey(160);
    h.fill(p);
  }

  // ---- the char: a burnt brown rim, then the black
  const rim = raggedPath(R, cx, cy, rx * 1.08, ry * 1.1, 34, 0.18);
  g.fillStyle = "#2b190e";
  g.fill(rim);
  h.fillStyle = grey(108);
  h.fill(rim);
  const char = raggedPath(R, cx, cy, rx, ry, 34, 0.22);
  g.fillStyle = "#0f0b09";
  g.fill(char);
  h.fillStyle = grey(150);
  h.fill(char);
  g.save();
  g.clip(char);
  h.save();
  h.clip(char);
  // a mottled surface: no two patches burn the same
  for (let i = 0; i < 420; i++) {
    const x = cx + (R() - 0.5) * rx * 2.2;
    const y = cy + (R() - 0.5) * ry * 2.2;
    const v = R();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.2 + R() * 0.4})` : `rgba(70,60,52,${0.08 + R() * 0.14})`;
    g.fillRect(x, y, 2 + R() * 6, 1 + R() * 3);
  }

  // the crazing: long cracks along the grain, broken into pieces, and short ones across between them
  type Line = { pts: Pt[]; w: number; deep: boolean };
  const lines: Line[] = [];
  const wavy = (x0: number, y0: number, x1: number, y1: number, steps: number, wob: number): Pt[] =>
    Array.from({ length: steps + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / steps + (i && i < steps ? (R() - 0.5) * wob : 0), y0 + ((y1 - y0) * i) / steps + (i && i < steps ? (R() - 0.5) * wob : 0)] as Pt);
  const rows: number[] = [];
  for (let y = cy - ry * 1.12; y < cy + ry * 1.12; y += 6 + R() * 9) rows.push(y);
  rows.forEach((y, ri) => {
    // along the grain: pieces with gaps, so the cells run into each other
    let x = cx - rx * 1.15 - R() * 30;
    while (x < cx + rx * 1.15) {
      const len = 18 + R() * 60;
      const yy = y + (R() - 0.5) * 3;
      lines.push({ pts: wavy(x, yy, x + len, yy + (R() - 0.5) * 4, Math.max(2, Math.round(len / 8)), 2.2), w: 0.8 + R() * 1.4, deep: R() < 0.5 });
      x += len + 3 + R() * 14;
    }
    // across, down to the next row: short, slanted and staggered
    const next = rows[ri + 1];
    if (next === undefined) return;
    let cxs = cx - rx * 1.15 + R() * 12;
    while (cxs < cx + rx * 1.15) {
      const slant = (R() - 0.5) * 6;
      lines.push({ pts: wavy(cxs, y, cxs + slant, next, 3, 1.6), w: 0.6 + R() * 1.1, deep: R() < 0.35 });
      cxs += 6 + R() * 18;
    }
  });
  const stroke = (ctx: Ctx, l: Line, style: string, widen = 1, dx = 0, dy = 0) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = l.w * widen;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    l.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
    ctx.stroke();
  };
  // ash catching the light on the raised edge below each crack, then the cracks themselves
  for (const l of lines) stroke(g, l, `rgba(150,140,128,${0.1 + R() * 0.16})`, 0.8, 0, l.w + 0.6);
  for (const l of lines) stroke(g, l, "rgba(0,0,0,0.92)");
  for (const l of lines) stroke(h, l, grey(30), 1.4);

  // a hot ball buried in the middle: a small burnt hollow
  const px = cx + (R() - 0.5) * 20;
  const py = cy + (R() - 0.5) * 10;
  const pit = raggedPath(R, px, py, 20 + R() * 8, 14 + R() * 5, 14, 0.3);
  g.fillStyle = "#030202";
  g.fill(pit);
  h.fillStyle = grey(4);
  h.fill(pit);
  g.restore();
  h.restore();

  // ---- the glow: only the deeper cracks, brightest near the hollow, in uneven patches, and the hollow red-hot
  gl.save();
  gl.clip(char);
  for (const l of lines) if (l.deep) stroke(gl, l, "rgba(255,130,35,1)", 1.15);
  // patchy: some stretches of crack still glow, others have gone dark
  gl.globalCompositeOperation = "destination-in";
  const [mask, m] = canvas();
  for (let i = 0; i < 26; i++) {
    const a = R() * Math.PI * 2;
    const d = Math.sqrt(R()) * 0.8;
    blot(m, cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 16 + R() * 26, 10 + R() * 16, "rgba(0,0,0,1)", "rgba(0,0,0,0)", 0.3);
  }
  m.globalCompositeOperation = "destination-in";
  blot(m, cx, cy, rx * 0.95, ry * 0.95, "rgba(0,0,0,1)", "rgba(0,0,0,0)", 0.15);
  gl.drawImage(mask, 0, 0);
  gl.restore();
  gl.globalCompositeOperation = "lighter";
  blot(gl, px, py, 30, 21, "rgba(255,180,80,0.85)", "rgba(255,80,10,0)", 0.1);
  return { color, bump, glow };
}
