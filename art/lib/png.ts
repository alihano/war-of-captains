import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { PixelCanvas } from "./canvas";

/** Writes a canvas as a lossless PNG (optionally nearest-neighbour upscaled for previews). */
export async function writePng(canvas: PixelCanvas, file: string, scale = 1) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let img = sharp(Buffer.from(canvas.data.buffer, canvas.data.byteOffset, canvas.data.byteLength), {
    raw: { width: canvas.w, height: canvas.h, channels: 4 },
  });
  if (scale !== 1) img = img.resize(canvas.w * scale, canvas.h * scale, { kernel: "nearest" });
  await img.png({ compressionLevel: 9, adaptiveFiltering: true, palette: false }).toFile(file);
}
