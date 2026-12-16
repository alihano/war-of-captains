#!/usr/bin/env node
// Renders the War of Captains brand images from the sources in brand/:
//   brand/emblem.svg             the round emblem (tricorn, crossed cutlasses, ship's wheel)
//   brand/wordmark.svg           the "War of Captains" plaque (set in Cinzel, brand/cinzel.woff2)
//   brand/banner-background.jpg  the painted sea and harbour behind the wordmark
// into public/brand (banner, logo, emblem) and src/app (icon, apple-icon, social images).
// Usage: npm run brand
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, "brand", f));
const emblem = read("emblem.svg").toString();
const wordmark = (w) => read("wordmark.svg").toString().replace('width="1000" height="430"', `width="${w}" height="${Math.round(w * 0.43)}"`);
const bg = `data:image/jpeg;base64,${read("banner-background.jpg").toString("base64")}`;
const font = `@font-face{font-family:Cinzel;src:url(data:font/woff2;base64,${read("cinzel.woff2").toString("base64")}) format("woff2");font-weight:400 900}`;
const page = (w, h, body) =>
  `<!doctype html><html><head><style>${font}html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;background:transparent}.a{position:absolute}</style></head><body>${body}</body></html>`;

const shots = {
  banner: [2172, 724, `<div class="a" style="inset:0;background:url(${bg}) 0 0/2172px 724px"></div><div class="a" style="left:566px;top:76px">${wordmark(1040)}</div>`],
  social: [1200, 630, `<div class="a" style="left:-345px;top:0;width:1890px;height:630px;background:url(${bg}) 0 0/1890px 630px"></div><div class="a" style="left:130px;top:68px">${wordmark(940)}</div>`],
  logo: [1024, 1024, `<div class="a" style="left:342px;top:120px;width:340px;height:340px;filter:drop-shadow(0 12px 18px rgba(0,0,0,.55))">${emblem.replace('width="512" height="512"', 'width="340" height="340"')}</div><div class="a" style="left:32px;top:440px">${wordmark(960)}</div>`],
  emblem: [512, 512, emblem],
};

const browser = await chromium.launch();
const png = {};
for (const [name, [w, h, body]] of Object.entries(shots)) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  await p.setContent(page(w, h, body));
  await p.evaluate(() => document.fonts.ready);
  png[name] = await p.screenshot({ omitBackground: true });
  await p.close();
}
await browser.close();

const out = (...p) => path.join(ROOT, ...p);
await sharp(png.banner).png({ compressionLevel: 9 }).toFile(out("public/brand/war-of-captains-banner.png"));
await sharp(png.logo).png({ compressionLevel: 9 }).toFile(out("public/brand/war-of-captains-logo.png"));
await sharp(png.emblem).resize(256, 256).png({ compressionLevel: 9 }).toFile(out("public/brand/war-of-captains-emblem.png"));
await sharp(png.emblem).resize(96, 96).png({ compressionLevel: 9 }).toFile(out("src/app/icon.png"));
await sharp(png.emblem).resize(180, 180).flatten({ background: "#020f1e" }).png({ compressionLevel: 9 }).toFile(out("src/app/apple-icon.png"));
for (const f of ["opengraph-image.jpg", "twitter-image.jpg"]) {
  await sharp(png.social).flatten({ background: "#020f1e" }).jpeg({ quality: 86, mozjpeg: true }).toFile(out("src/app", f));
}
console.log("Brand images written to public/brand and src/app.");
