/** Pixel UI kit: 9-slice frames (CSS border-image at integer scale), brass buttons, slots and 16 × 16 icons. */
import { bayer, PixelCanvas, ramp, type Color } from "./lib/canvas";
import { C, RAMP } from "./palette";

const INK = C.ink;

/** Parchment panel, 24 × 24, slice 8, with brass corner rivets. */
export function parchmentFrame(): PixelCanvas {
  const S = 24;
  const c = new PixelCanvas(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
      if ((x === 0 || x === S - 1) && (y === 0 || y === S - 1)) continue;
      if (edge === 0) c.set(x, y, INK);
      else if (edge === 1) c.set(x, y, RAMP.wood[2]);
      else if (edge === 2) c.set(x, y, x < S / 2 && y < S / 2 ? RAMP.parchment[3] : RAMP.parchment[0]);
      else if (edge <= 4) c.set(x, y, ramp(RAMP.parchment, 0.45 + edge * 0.08, x, y, 0.6));
      else c.set(x, y, RAMP.parchment[2]);
    }
  for (const [x, y] of [[1, 1], [S - 2, 1], [1, S - 2], [S - 2, S - 2]]) c.set(x!, y!, INK);
  for (const [x, y] of [[3, 3], [S - 5, 3], [3, S - 5], [S - 5, S - 5]]) {
    c.set(x!, y!, RAMP.brass[3]);
    c.set(x! + 1, y!, RAMP.brass[2]);
    c.set(x!, y! + 1, RAMP.brass[2]);
    c.set(x! + 1, y! + 1, RAMP.brass[0]);
  }
  return c;
}

/** Dark timber frame with brass corner plates, 24 × 24, slice 8; the centre is deep navy. */
export function woodFrame(): PixelCanvas {
  const S = 24;
  const c = new PixelCanvas(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      if ((x === 0 || x === S - 1) && (y === 0 || y === S - 1)) continue;
      const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
      if (edge === 0) c.set(x, y, INK);
      else if (edge <= 4) {
        const lightSide = (y === edge && x >= edge && x <= S - 1 - edge) || (x === edge && y >= edge && y <= S - 1 - edge);
        const along = edge === y || edge === S - 1 - y ? x : y;
        let t = 0.6 - (edge - 1) * 0.07 + (lightSide ? 0.22 : 0);
        if (along % 9 === 0) t -= 0.2;
        c.set(x, y, ramp(RAMP.wood, t, x, y, 0.2));
      } else if (edge === 5) c.set(x, y, INK);
      else c.set(x, y, edge === 6 ? RAMP.navy[2] : RAMP.navy[1]);
    }
  for (const [ox, oy] of [[1, 1], [S - 7, 1], [1, S - 7], [S - 7, S - 7]]) {
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) c.set(ox! + x, oy! + y, ramp(RAMP.brass, 0.9 - (x + y) * 0.06, ox! + x, oy! + y, 0.2));
    c.set(ox! + 2, oy! + 2, RAMP.brass[0]);
    c.set(ox! + 3, oy! + 3, RAMP.brass[3]);
  }
  return c;
}

export type ButtonState = "normal" | "hover" | "pressed" | "disabled";

/** Brass button, 24 × 16, slice 6. */
export function brassButton(state: ButtonState): PixelCanvas {
  const W = 24;
  const H = 16;
  const c = new PixelCanvas(W, H);
  const metal: readonly Color[] = state === "disabled" ? ["#4b4f55", "#62676e", "#7d838a", "#a1a6ab"] : RAMP.brass;
  const lift = state === "hover" ? 0.12 : state === "pressed" ? -0.14 : 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if ((x === 0 || x === W - 1) && (y === 0 || y === H - 1)) continue;
      const edge = Math.min(x, y, W - 1 - x, H - 1 - y);
      if (edge === 0) {
        c.set(x, y, INK);
        continue;
      }
      const pressed = state === "pressed";
      if (y === H - 2 && !pressed) c.set(x, y, metal[0]!);
      else if (y === 1 && !pressed) c.set(x, y, metal[3]!);
      else c.set(x, y, ramp(metal, 0.85 - (y / H) * 0.5 + lift, x, y, 0.35));
    }
  for (const [x, y] of [[1, 1], [W - 2, 1], [1, H - 2], [W - 2, H - 2]]) c.set(x!, y!, INK);
  return c;
}

/** Recessed item slot, 16 × 16, slice 5. */
export function slotFrame(): PixelCanvas {
  const S = 16;
  const c = new PixelCanvas(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
      if (edge === 0) c.set(x, y, RAMP.wood[1]);
      else if (edge === 1) c.set(x, y, x === 1 || y === 1 ? "#050f16" : RAMP.navy[3]);
      else c.set(x, y, RAMP.navy[1]);
    }
  return c;
}

// ---------------------------------------------------------------------------------------------
// icons
// ---------------------------------------------------------------------------------------------

const L: Record<string, Color> = {
  k: INK,
  b: RAMP.brass[2],
  B: RAMP.brass[3],
  d: RAMP.brass[1],
  w: C.white,
  W: RAMP.cloth[2],
  p: RAMP.parchment[2],
  P: RAMP.parchment[0],
  t: RAMP.wood[3],
  T: RAMP.wood[4],
  u: RAMP.wood[1],
  g: RAMP.iron[2],
  G: RAMP.iron[3],
  h: "#9aa3ad",
  r: RAMP.crimson[2],
  R: RAMP.crimson[3],
  a: "#3cc4cf",
  A: "#a6ecf0",
  n: RAMP.navy[1],
  l: RAMP.leaf[2],
  L: RAMP.leaf[4],
  y: C.lantern,
  Y: C.lanternHi,
  s: RAMP.sand[3],
  o: RAMP.roof[2],
};

function grid(rows: string[]): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  rows.forEach((row, y) => [...row].forEach((ch, x) => L[ch] && c.set(x, y, L[ch])));
  return c;
}

function coin(): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  c.fillEllipse(8, 8, 6.5, 6.5, INK);
  c.fillEllipse(8, 8, 5.5, 5.5, (x, y) => (x + y < 14 ? RAMP.brass[3] : RAMP.brass[2]));
  c.fillEllipse(8, 8, 3.4, 3.4, RAMP.brass[1]);
  c.fillEllipse(8, 8, 2.5, 2.5, RAMP.brass[2]);
  c.set(7, 6, RAMP.brass[3]);
  c.set(5, 4, C.white);
  return c;
}

function pearl(): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  c.fillEllipse(8, 9, 5.5, 5.5, INK);
  c.fillEllipse(8, 9, 4.5, 4.5, (x, y) => (x + y < 15 ? "#f6f3ff" : x + y < 19 ? "#d6d2e8" : "#a9a4c4"));
  c.set(6, 7, C.white);
  c.set(6, 6, C.white);
  c.set(7, 6, C.white);
  return c;
}

function sun(): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    c.line(8 + Math.cos(a) * 4.5, 8 + Math.sin(a) * 4.5, 8 + Math.cos(a) * 7, 8 + Math.sin(a) * 7, RAMP.brass[3]);
  }
  c.fillEllipse(8, 8, 4, 4, (x, y) => (x + y < 15 ? C.lanternHi : C.lantern));
  c.outline(INK);
  return c;
}

function moon(): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  c.fillEllipse(8, 8, 5.5, 5.5, (x, y) => (Math.hypot(x + 0.5 - 10.5, y + 0.5 - 6.5) < 4.6 ? null : x < 7 ? "#e7ecf7" : "#b9c3dc"));
  c.set(9, 11, "#9aa6c4");
  c.outline(INK);
  for (const [x, y] of [[12, 3], [13, 9]]) c.set(x!, y!, C.lanternHi);
  return c;
}

function sunset(): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  c.fillEllipse(8, 10, 5, 5, (x, y) => (y > 10 ? null : y < 7 ? C.lanternHi : "#ff982e"));
  for (const x of [1, 3, 13, 15]) c.set(x, 8, RAMP.brass[3]);
  c.outline(INK);
  for (let x = 1; x < 15; x++) c.set(x, 11, x % 3 ? "#39c0cc" : C.foam);
  for (let x = 3; x < 13; x++) c.set(x, 13, x % 2 ? "#22a6bb" : "#39c0cc");
  return c;
}

function compass(): PixelCanvas {
  const c = new PixelCanvas(16, 16);
  c.fillEllipse(8, 8, 7, 7, INK);
  c.fillEllipse(8, 8, 6, 6, RAMP.brass[2]);
  c.fillEllipse(8, 8, 4.8, 4.8, RAMP.parchment[2]);
  c.fillPoly([[8, 3], [9.6, 8], [8, 13], [6.4, 8]], (x, y) => (y < 8 ? RAMP.crimson[2] : RAMP.iron[3]));
  c.set(8, 8, INK);
  return c;
}

const GRIDS: Record<string, string[]> = {
  food: [
    "................",
    "................",
    "................",
    "................",
    ".....kkkkk......",
    "...kkhAAAhkk..kk",
    "..khAAAAAAhhkkhk",
    ".khAkAAAAAhhhhgk",
    ".khAAAAAAhhhhhgk",
    "..khhhhhhhhggkhk",
    "...kkgggggkk..kk",
    ".....kkkkk......",
    "................",
    "................",
    "................",
    "................",
  ],
  swords: [
    "kk............kk",
    "kwk..........kwk",
    ".kwk........kwk.",
    "..kwk......kwk..",
    "...kwk....kwk...",
    "....kwk..kwk....",
    ".....kwkkwk.....",
    "......kwwk......",
    "......kwwk......",
    ".....kwkkwk.....",
    "....kbk..kbk....",
    "...kbbk..kbbk...",
    "..kuk......kuk..",
    ".kuk........kuk.",
    "kuk..........kuk",
    "kk............kk",
  ],
  wood: [
    "................",
    "................",
    "....kkkkkkkkk...",
    "...kTTTTTTTTsk..",
    "..kttttttttksdk.",
    "..kuuuuuuuuksdk.",
    "...kkkkkkkkkkk..",
    ".kkkkkkkkkk.....",
    "kTTTTTTTTTsk....",
    "ktttttttttksk...",
    "kuuuuuuuuukssk..",
    ".kkkkkkkkkkkkk..",
    "......kkkkkkkkk.",
    ".....kTTTTTTTTsk",
    ".....kuuuuuuuuuk",
    "......kkkkkkkkk.",
  ],
  sailcloth: [
    "................",
    "................",
    "...kkkkkkkkkk...",
    "..kwwwwwwwwwwk..",
    "..kWwwwwwwwwWk..",
    "..kWWwwwwwwWWk..",
    "..kwwwwwwwwwwk..",
    "..kWwwwwwwwwWk..",
    "..kkkkkkkkkkkk..",
    "...kWWWWWWWWk...",
    "..kwwwwwwwwwwk..",
    "..kWwwwwwwwwWk..",
    "..kkkkkkkkkkkk..",
    "....kuk...kuk...",
    "................",
    "................",
  ],
  iron: [
    "................",
    "................",
    "................",
    "................",
    ".....kkkkkkk....",
    "....khhhhhhGk...",
    "...khhhhhhGGgk..",
    "..kGGGGGGGGGggk.",
    "..kgggggggggggk.",
    "..kkkkkkkkkkkk..",
    "....kkkkkkkk....",
    "...khhhhhhhGk...",
    "..kGGGGGGGGGgk..",
    "..kggggggggggk..",
    "..kkkkkkkkkkkk..",
    "................",
  ],
  mapFragments: [
    "................",
    "...kkkkkkkk.....",
    "..kppppppppk....",
    "..kpppPppppkk...",
    "..kppPPpppppk...",
    "..kpppprpprpk...",
    "..kppppprrppk...",
    "..kppppprrppk...",
    "..kpppprpprpk...",
    "..kpPpppppppk...",
    "..kppPPppppPk...",
    "..kpppppppPk....",
    "...kppppPPk.....",
    "....kkkkkk......",
    "................",
    "................",
  ],
  relic: [
    "................",
    "......kkkk......",
    ".....kBBBbk.....",
    "....kBkBbkbk....",
    "....kBBbbbbk....",
    "....kbkkkkbk....",
    ".....kbbbbk.....",
    "......kbbk......",
    ".....kBbbdk.....",
    "....kBbbbbdk....",
    "....kbbrbbdk....",
    "....kbrRrbdk....",
    "....kbbrbbdk....",
    "...kkkkkkkkkk...",
    "...kddddddddk...",
    "...kkkkkkkkkk...",
  ],
  blueprint: [
    "................",
    "..kkkkkkkkkkkk..",
    "..knnnnnnnnnnk..",
    "..knaaaaaaaank..",
    "..knannnnnnank..",
    "..knanAnnnnank..",
    "..knanAAnnnank..",
    "..knanAAAnnank..",
    "..knanAAAAnank..",
    "..knaaaaaaaank..",
    "..knnnnnnnnnnk..",
    "..knnnnnnnnnnk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
  ],
  chest: [
    "................",
    "................",
    "...kkkkkkkkkk...",
    "..kTTTTTTTTTTk..",
    "..ktbttttttbtk..",
    "..kkkkkkkkkkkk..",
    "..kdbddBBddbdk..",
    "..kttbttkttbtk..",
    "..ktttbttbtttk..",
    "..kuubuuuubuuk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  ship: [
    "................",
    ".......k........",
    "......kwk.......",
    ".....kwwwk......",
    "....kwwwwwk.....",
    "....kwrrrwk.....",
    "...kwwwwwwwk....",
    "...kkkkkkkkk....",
    ".......k........",
    ".kkkkkkkkkkkkkk.",
    ".kTTTTTTTTTTTTk.",
    "..kttttttttttk..",
    "...kuuuuuuuuk...",
    "..aaaaaaaaaaaa..",
    "...AAaaaaaaAA...",
    "................",
  ],
  anchor: [
    "................",
    ".......kkk......",
    "......khGhk.....",
    "......kk.kk.....",
    ".......kGk......",
    ".....kkkGkkk....",
    ".....khhGhhk....",
    ".......kGk......",
    ".......kGk......",
    "..k....kGk....k.",
    ".kGk...kGk...kGk",
    ".kGGk..kGk..kGGk",
    "..kGGkkkGkkkGGk.",
    "...kkGGGGGGGkk..",
    ".....kkkkkkk....",
    "................",
  ],
  hourglass: [
    "................",
    "...kkkkkkkkkk...",
    "...kBbbbbbbbk...",
    "....kkkkkkkk....",
    "....kssssssk....",
    ".....kssssk.....",
    "......kssk......",
    ".......kk.......",
    "......kAAk......",
    ".....kAAsAk.....",
    "....kAAsssAk....",
    "....kssssssk....",
    "....kkkkkkkk....",
    "...kBbbbbbbbk...",
    "...kkkkkkkkkk...",
    "................",
  ],
  hammer: [
    "................",
    "................",
    ".....kkkkkkk....",
    "....khhhhhhGk...",
    "....kGGGGGGgk...",
    ".....kkkTkkk....",
    "........kTk.....",
    "........kTk.....",
    ".......kTk......",
    ".......kTk......",
    "......kTk.......",
    "......kTk.......",
    ".....kTk........",
    ".....kuk........",
    "......k.........",
    "................",
  ],
  key: [
    "................",
    "................",
    "..kkkk..........",
    ".kBbbbk.........",
    "kBbkkbbk........",
    "kbk..kbk........",
    "kbbkkbbkkkkkkk..",
    ".kbbbbBBBBBBBBk.",
    "..kkkkkkkkkbkbk.",
    "...........kkbk.",
    "............kk..",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  scroll: [
    "................",
    "..kkkkkkkkkkk...",
    ".kPpppppppppPk..",
    ".kkkkkkkkkkkkk..",
    "..kppppppppPk...",
    "..kpuuuuupppk...",
    "..kpppppppppk...",
    "..kpuuuuuuppk...",
    "..kpppppppppk...",
    "..kpuuuupppPk...",
    "..kpppppppPPk...",
    ".kkkkkkkkkkkkk..",
    ".kPpppppppppPk..",
    "..kkkkkkkkkkk...",
    "................",
    "................",
  ],
  lock: [
    "................",
    "......kkkk......",
    ".....kGggGk.....",
    "....kGk..kGk....",
    "....kgk..kgk....",
    "....kgk..kgk....",
    "...kkkkkkkkkk...",
    "...kBBBBBBBbk...",
    "...kBbbkkbbbk...",
    "...kBbbkkbbdk...",
    "...kbbbbkbbdk...",
    "...kbbbbbbddk...",
    "...kkkkkkkkkk...",
    "................",
    "................",
    "................",
  ],
  star: [
    "................",
    ".......kk.......",
    "......kYYk......",
    "......kYyk......",
    ".kkkkkkYykkkkkk.",
    ".kYYYYYYyyyyyyk.",
    "..kkYYYYyyyykk..",
    "....kYYYyyyk....",
    "....kYYyyyyk....",
    "...kYYykkyyyk...",
    "...kYykk.kkyk...",
    "..kYkk....kkyk..",
    "..kk........kk..",
    "................",
    "................",
    "................",
  ],
  storm: [
    "................",
    ".....kkkkk......",
    "...kkWWWWWkk....",
    "..kWWWWWWWWWk...",
    ".kWWWWWWWWWWWk..",
    ".kWWWWWWWWWWWk..",
    "..kkkkkkkkkkk...",
    "......kYk.......",
    ".....kYk........",
    "....kYYYYk......",
    "......kYk.......",
    ".....kYk...a....",
    "....kk....a.....",
    "..a......a......",
    ".a..............",
    "................",
  ],
  skull: [
    "................",
    ".....kkkkkk.....",
    "....kwwwwwwk....",
    "...kwwwwwwwwk...",
    "...kwkkwwkkwk...",
    "...kwkkwwkkwk...",
    "...kwwwkkwwwk...",
    "....kwwwwwwk....",
    ".....kwkwkk.....",
    ".....kkkkkk.....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  close: [
    "................",
    "................",
    "...kk......kk...",
    "..kwwk....kwwk..",
    "...kwwk..kwwk...",
    "....kwwkkwwk....",
    ".....kwwwwk.....",
    "......kwwk......",
    ".....kwwwwk.....",
    "....kwwkkwwk....",
    "...kwwk..kwwk...",
    "..kwwk....kwwk..",
    "...kk......kk...",
    "................",
    "................",
    "................",
  ],
  plus: [
    "................",
    "................",
    "................",
    "......kkkk......",
    "......kwwk......",
    "......kwwk......",
    "...kkkkwwkkkk...",
    "...kwwwwwwwwk...",
    "...kwwwwwwwwk...",
    "...kkkkwwkkkk...",
    "......kwwk......",
    "......kwwk......",
    "......kkkk......",
    "................",
    "................",
    "................",
  ],
  minus: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "...kkkkkkkkkk...",
    "...kwwwwwwwwk...",
    "...kwwwwwwwwk...",
    "...kkkkkkkkkk...",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  check: [
    "................",
    "................",
    "............kk..",
    "...........kLLk.",
    "..........kLLk..",
    "..kk.....kLLk...",
    ".kLLk...kLLk....",
    "..kLLk.kLLk.....",
    "...kLLkLLk......",
    "....kLLLk.......",
    ".....kLk........",
    "......k.........",
    "................",
    "................",
    "................",
    "................",
  ],
  xp: [
    "................",
    "................",
    ".kkk.kkk.kkkkk..",
    ".kAAkkAAkkAAAAk.",
    "..kAAAAk.kAkkAk.",
    "...kAAk..kAAAAk.",
    "..kAAAAk.kAkkk..",
    ".kAAkkAAkkAk....",
    ".kkk.kkk.kkk....",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
  ],
  // the Leaderboard button
  trophy: [
    "................",
    "...kkkkkkkkkk...",
    ".kkkYYYYYYyykkk.",
    "kYkkYYYYYYyykkyk",
    "kYk.kYYYYyyk.kyk",
    ".kYkkYYYYyykkyk.",
    "..kkkYYYYyykkk..",
    "....kYYYYyyk....",
    ".....kYYyyk.....",
    "......kYyk......",
    "......kYyk......",
    ".....kYYyyk.....",
    "....kkkkkkkk....",
    "....kYYYyyyk....",
    "....kkkkkkkk....",
    "................",
  ],
};

export const ICON_NAMES = [
  "gold",
  "wood",
  "sailcloth",
  "iron",
  "pearls",
  "mapFragments",
  "relic",
  "blueprint",
  "chest",
  "ship",
  "anchor",
  "hourglass",
  "hammer",
  "key",
  "scroll",
  "sun",
  "sunset",
  "moon",
  "lock",
  "star",
  "compass",
  "storm",
  "skull",
  "close",
  "plus",
  "minus",
  "check",
  "xp",
  "food",
  "swords",
  "trophy",
] as const;
export type IconName = (typeof ICON_NAMES)[number];

export function icon(name: IconName): PixelCanvas {
  switch (name) {
    case "gold":
      return coin();
    case "pearls":
      return pearl();
    case "sun":
      return sun();
    case "moon":
      return moon();
    case "sunset":
      return sunset();
    case "compass":
      return compass();
    default:
      return grid(GRIDS[name]!);
  }
}

/** All icons in one row (16 px each, order = ICON_NAMES). */
export function iconSheet(): PixelCanvas {
  const sheet = new PixelCanvas(16 * ICON_NAMES.length, 16);
  ICON_NAMES.forEach((n, i) => sheet.draw(icon(n), i * 16, 0));
  void bayer;
  return sheet;
}
