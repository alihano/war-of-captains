#!/usr/bin/env node
// DEVELOPMENT helper: opens a page in headless Chromium, prints console errors / failed requests and saves a
// screenshot. Usage:
//   node scripts/dev-shot.mjs <url> <out.png> [--wait 6000] [--width 1440] [--height 900] [--dpr 1] [--click "<css>"]...
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const [url, out] = args;
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const all = (name) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
if (!url || !out) {
  console.error("usage: node scripts/dev-shot.mjs <url> <out.png> [--wait ms] [--click css]");
  process.exit(1);
}

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader"] });
const context = await browser.newContext({
  viewport: { width: Number(opt("width", "1440")), height: Number(opt("height", "900")) },
  deviceScaleFactor: Number(opt("dpr", "1")),
});
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") console.log(`[console.${m.type()}] ${m.text().slice(0, 300)}`);
});
page.on("pageerror", (e) => console.log(`[pageerror] ${e.message}`));
page.on("response", (r) => {
  if (r.status() >= 400) console.log(`[http ${r.status()}] ${r.url()}`);
});
await page.goto(url, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.waitForTimeout(Number(opt("wait", "6000")));
for (const sel of all("click")) {
  await page.click(sel, { timeout: 10000 });
  await page.waitForTimeout(Number(opt("after", "1200")));
}
await page.screenshot({ path: out });
console.log(`saved ${out}`);
await browser.close();
