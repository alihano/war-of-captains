// Renders the homepage hero's poster: the first shot of the 3D island (src/components/home/voyage),
// shown before the live island loads and on devices that don't get it. Needs a running server and a GPU:
//   node scripts/render-hero-poster.mjs [baseUrl=http://localhost:3000]
// Writes public/brand/hero-island.jpg (1920×1080) and public/brand/hero-island-portrait.jpg (1080×1920).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.argv[2] ?? "http://localhost:3000";
// the 3D story without its words: header, chapters, scrims, the pause button and dev overlays
const HIDE = `header, [data-voyage] > div:nth-child(2), [data-voyage] .sticky > div.pointer-events-none:not([data-stage]), [data-voyage] .sticky > picture, button, nextjs-portal { visibility: hidden !important; }`;

const browser = await chromium.launch({ args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu", "--force_high_performance_gpu"] });
for (const [name, width, height] of [
  ["hero-island.jpg", 1920, 1080],
  ["hero-island-portrait.jpg", 1080, 1920],
]) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto(`${base}/?3d&q=high&still`, { waitUntil: "load", timeout: 120_000 });
  // the story follows the key art and the roadmap, and the island only runs while it is on screen
  await page.evaluate(() => window.scrollTo({ top: document.querySelector("[data-voyage]").getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
  await page.waitForSelector("[data-live]", { timeout: 120_000 });
  await page.addStyleTag({ content: HIDE });
  // the island has faded in; let the sea and the ships settle into the shot
  await page.waitForTimeout(5000);
  const png = await page.screenshot({ type: "png" });
  await sharp(png).jpeg({ quality: 86, mozjpeg: true }).toFile(path.join(root, "public/brand", name));
  console.log("wrote", name);
  await page.close();
}
await browser.close();
