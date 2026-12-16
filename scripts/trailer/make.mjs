// The War of Captains trailer: a 1080p, 30 fps promo rendered from the game's own 3D island —
// cinematic shots (director.ts), a sea battle (battle.ts), Clash-of-Clans-style captions, a loot pop and an original
// synthesised score with the battle's cannon fire (music.py). Renders on the GPU through headless Chromium with
// Playwright's fake clock, frame by frame. Needs a full ffmpeg with libx264 and aac (FFMPEG=…/ffmpeg.exe) and Python 3.
//   FFMPEG=… node scripts/trailer/make.mjs <out.mp4>              → the finished trailer (X-friendly, ~60 MB)
//   node scripts/trailer/make.mjs --stills 4.5,13,21.3 [out dir]   → PNG stills at those seconds (framing checks)
//   --cut classic (anywhere)                                       → the original 32 s cut, without the battle (38 s)
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const HERE = path.join(ROOT, "scripts/trailer");
const WORK = path.join(ROOT, "node_modules/.cache/woc-trailer");
const require = createRequire(path.join(ROOT, "package.json"));
const esbuild = require("esbuild");
const sharp = require("sharp");
const { chromium } = require("@playwright/test");

const args = process.argv.slice(2);
const cutFlag = args.indexOf("--cut");
const cut = cutFlag >= 0 ? args.splice(cutFlag, 2)[1] : "battle";
if (cut !== "battle" && cut !== "classic" && cut !== "action") throw new Error(`Unknown cut: ${cut}`);
const stillsAt = args[0] === "--stills" ? args[1].split(",").map(Number) : null;
const out = path.resolve(stillsAt ? (args[2] ?? path.join(WORK, "stills")) : (args[0] ?? "war-of-captains-trailer.mp4"));
const FFMPEG = process.env.FFMPEG;
if (!stillsAt && !FFMPEG) throw new Error("Set FFMPEG to a full ffmpeg build (libx264 + aac).");
fs.mkdirSync(WORK, { recursive: true });

// ---- the page: captions and cards, the logo with its dark backdrop cut away, the director bundle
fs.copyFileSync(path.join(HERE, "page.html"), path.join(WORK, "index.html"));
{
  const { data, info } = await sharp(path.join(ROOT, "public/brand/war-of-captains-logo.png")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const bg = [data[0], data[1], data[2]];
  const far = (k) => Math.hypot(data[k * 3] - bg[0], data[k * 3 + 1] - bg[1], data[k * 3 + 2] - bg[2]) > 14;
  const mask = new Uint8Array(w * h); // 1 = backdrop, flood-filled from the edges
  const stack = [];
  for (let x = 0; x < w; x++) stack.push(x, 0, x, h - 1);
  for (let y = 0; y < h; y++) stack.push(0, y, w - 1, y);
  while (stack.length) {
    const y = stack.pop();
    const x = stack.pop();
    if (x < 0 || y < 0 || x >= w || y >= h || mask[y * w + x] || far(y * w + x)) continue;
    mask[y * w + x] = 1;
    stack.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  const a0 = Buffer.alloc(w * h);
  for (let k = 0; k < w * h; k++) a0[k] = mask[k] ? 0 : 255;
  const alpha = await sharp(a0, { raw: { width: w, height: h, channels: 1 } }).blur(1.2).extractChannel(0).raw().toBuffer();
  const rgba = Buffer.alloc(w * h * 4);
  for (let k = 0; k < w * h; k++) rgba.set([data[k * 3], data[k * 3 + 1], data[k * 3 + 2], alpha[k]], k * 4);
  await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toFile(path.join(WORK, "logo-cut.png"));
}
await esbuild.build({
  entryPoints: [path.join(HERE, "director.ts")],
  bundle: true,
  format: "esm",
  outfile: path.join(WORK, "bundle.js"),
  absWorkingDir: ROOT,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
  target: "es2022",
});

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const name = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/$/, "/index.html").slice(1);
  const file = path.join(WORK, name);
  if (!file.startsWith(WORK) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, r));

// ---- frames: 2× supersampled, screenshotted at 1080p, encoded on 6 threads (x264 would take 1.5 per core — and the RAM)
const silent = path.join(WORK, "video.mp4");
const cuesFile = path.join(WORK, "cues.json");
let duration = 0;
const browser = await chromium.launch({ args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu", "--force_high_performance_gpu"] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: stillsAt ? 1 : 2 })).newPage();
  page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
  await page.clock.install({ time: new Date("2026-12-15T12:00:00Z") });
  await page.goto(`http://localhost:${server.address().port}/index.html?q=high&fixed&cut=${cut}`);
  // the installed clock keeps flowing with real time until paused: from here on only runFor moves it
  await page.clock.pauseAt(new Date("2026-12-15T12:01:00Z"));
  await page.evaluate(() => Promise.all([document.fonts.load('132px "Lilita One"'), document.fonts.load('900 60px "Cinzel"')]));
  for (let i = 0; i < 400 && !(await page.evaluate(() => window.__trailer?.ready)); i++) await page.clock.runFor(50);
  const meta = await page.evaluate(() => ({ duration: window.__trailer.duration, fps: window.__trailer.fps, cues: window.__trailer.cues() }));
  const fps = meta.fps;
  duration = meta.duration;
  fs.writeFileSync(cuesFile, JSON.stringify(meta.cues));
  const total = Math.round(duration * fps);
  const step = async (i) => {
    const pre = await page.evaluate((n) => window.__trailer.prepare(n), i);
    if (pre) await page.clock.runFor(pre);
    await page.evaluate((n) => window.__trailer.frame(n), i);
    await page.clock.runFor(Math.round(((i + 1) * 1000) / fps) - Math.round((i * 1000) / fps));
  };
  const shot = () => page.screenshot({ type: "png", scale: "css" });

  if (stillsAt) {
    fs.mkdirSync(out, { recursive: true });
    const frames = new Set(stillsAt.map((t) => Math.min(total - 1, Math.round(t * fps))));
    for (let i = 0; i <= Math.max(...frames); i++) {
      await step(i);
      if (frames.has(i)) fs.writeFileSync(path.join(out, `still-${(i / fps).toFixed(2).padStart(5, "0")}.png`), await shot());
    }
    console.log("stills:", out);
  } else {
    const ff = spawn(FFMPEG, ["-y", "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "png", "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-threads", "6", "-pix_fmt", "yuv420p", silent], { stdio: ["pipe", "inherit", "inherit"] });
    for (let i = 0; i < total; i++) {
      await step(i);
      const png = await shot();
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once("drain", r));
      if (i % 150 === 0) console.log(`frame ${i}/${total}`);
    }
    ff.stdin.end();
    await new Promise((r) => ff.on("close", r));
  }
} finally {
  await browser.close();
  server.close();
}

if (!stillsAt) {
  // ---- the score, then the finished file: ~13 Mbps H.264 High, AAC 256k, -13 LUFS, faststart
  const wav = path.join(WORK, "music.wav");
  const py = spawnSync(process.platform === "win32" ? "python" : "python3", [path.join(HERE, "music.py"), wav, "--cut", cut === "action" ? "battle" : cut, "--cues", cuesFile], { stdio: "inherit" });
  if (py.status !== 0) throw new Error("music.py failed");
  const mux = spawnSync(FFMPEG, ["-y", "-hide_banner", "-loglevel", "error", "-i", silent, "-i", wav, "-filter:a", `loudnorm=I=-13:TP=-1.0:LRA=11,afade=t=out:st=${duration - 1}:d=1.0`, "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-maxrate", "14M", "-bufsize", "28M", "-profile:v", "high", "-level:v", "4.2", "-pix_fmt", "yuv420p", "-g", "60", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-shortest", "-movflags", "+faststart", out], { stdio: "inherit" });
  if (mux.status !== 0) throw new Error("ffmpeg mux failed");
  console.log("trailer:", out);
}
