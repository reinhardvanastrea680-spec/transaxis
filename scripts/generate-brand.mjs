#!/usr/bin/env node
/**
 * Builds every brand asset from one source of truth: src/lib/brand.ts.
 *
 * The mark used to be drawn three times over — public/logo.svg,
 * scripts/generate-icons.mjs and scripts/generate-og.mjs — each with its own
 * colours, so the logo on the page, the logo on the home screen and the logo
 * in a link preview were three different logos. This script replaces all of
 * them with a single artwork:
 *
 *   public/logo.svg              the tile + mark, as the website shows it
 *   src/app/icon.svg             the rounded tile, for the browser tab
 *   src/app/favicon.ico          16 / 32 / 48, for browsers that ask for /favicon.ico
 *   public/icon-192.png          manifest icon, home screen
 *   public/icon-512.png          manifest icon, splash screen
 *   public/icon-maskable-512.png Android maskable icon
 *   public/apple-touch-icon.png  iOS home screen
 *
 * The PNGs and the favicon are rasterised from the very same SVG the website
 * renders, so "the icon matches the logo" is not a promise, it is a fact.
 *
 *   npm run brand
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { brandLogoSvg, BRAND_MARKABLE_INSET } from "../src/lib/brand.ts";
import { writeBrandVersion } from "./brand-fingerprint.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Writes a file under the repo root and reports what it wrote. */
function write(rel, data) {
  const target = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, data);
  const bytes = Buffer.isBuffer(data) ? data.length : Buffer.byteLength(data);
  console.log(`  ${rel.padEnd(34)} ${String(bytes).padStart(7)} bytes`);
}

/**
 * Chrome, if we can find it. Playwright's bundled Chromium is often missing
 * on a developer machine, and the system Chrome is always there.
 */
function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, "Google/Chrome/Application/chrome.exe"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Assembles a classic .ico: an ICONDIR header, one ICONDIRENTRY per size, and
 * a 32-bit DIB payload for each (a bottom-up BGRA bitmap plus a 1-bit AND
 * mask). PNG-in-ICO would be shorter, but DIB is the format every browser
 * that has ever asked for /favicon.ico understands.
 */
function buildIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);

  const directory = Buffer.alloc(16 * images.length);
  const payloads = [];
  let offset = 6 + 16 * images.length;

  images.forEach((image, index) => {
    const { size, rgba } = image;
    const xorSize = size * size * 4;
    const maskStride = Math.ceil(size / 32) * 4;
    const maskSize = maskStride * size;
    const dibSize = 40 + xorSize + maskSize;

    const dib = Buffer.alloc(dibSize);
    dib.writeUInt32LE(40, 0); // biSize
    dib.writeInt32LE(size, 4); // biWidth
    dib.writeInt32LE(size * 2, 8); // biHeight: bitmap + mask
    dib.writeUInt16LE(1, 12); // biPlanes
    dib.writeUInt16LE(32, 14); // biBitCount
    dib.writeUInt32LE(0, 16); // biCompression: BI_RGB
    dib.writeUInt32LE(xorSize + maskSize, 20); // biSizeImage
    dib.writeInt32LE(0, 24); // biXPelsPerMeter
    dib.writeInt32LE(0, 28); // biYPelsPerMeter
    dib.writeUInt32LE(0, 32); // biClrUsed
    dib.writeUInt32LE(0, 36); // biClrImportant

    // The bitmap is stored bottom-up.
    let p = 40;
    for (let y = size - 1; y >= 0; y--) {
      for (let x = 0; x < size; x++) {
        const s = (y * size + x) * 4;
        dib[p++] = rgba[s + 2]; // B
        dib[p++] = rgba[s + 1]; // G
        dib[p++] = rgba[s + 0]; // R
        dib[p++] = rgba[s + 3]; // A
      }
    }

    // The AND mask marks transparent pixels, bottom-up, one bit per pixel.
    const mask = Buffer.alloc(maskSize);
    let row = 0;
    for (let y = size - 1; y >= 0; y--, row++) {
      for (let x = 0; x < size; x++) {
        const s = (y * size + x) * 4;
        if (rgba[s + 3] < 128) {
          mask[row * maskStride + (x >> 3)] |= 0x80 >> (x & 7);
        }
      }
    }
    mask.copy(dib, 40 + xorSize);

    payloads.push(dib);

    const entry = index * 16;
    directory[entry] = size >= 256 ? 0 : size;
    directory[entry + 1] = size >= 256 ? 0 : size;
    directory[entry + 2] = 0; // palette size
    directory[entry + 3] = 0; // reserved
    directory.writeUInt16LE(1, entry + 4); // colour planes
    directory.writeUInt16LE(32, entry + 6); // bits per pixel
    directory.writeUInt32LE(dibSize, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += dibSize;
  });

  return Buffer.concat([header, directory, ...payloads]);
}

const square = brandLogoSvg();
const rounded = brandLogoSvg({ radius: 8 });
// The maskable icon is the same tile with the mark pulled back, so it still
// reads once Android has cropped it into a circle or a squircle.
const maskable = brandLogoSvg({ markInset: BRAND_MARKABLE_INSET });

console.log("Brand assets");

write("public/logo.svg", square);
write("src/app/icon.svg", rounded);

const executablePath = chromePath();
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
const page = await browser.newPage();
await page.setContent("<!doctype html><meta charset='utf-8'><body></body>");

const rendered = await page.evaluate(
  async ({ square, rounded, maskable, pngs, icoSizes }) => {
    async function load(svg) {
      const image = new Image();
      image.src = `data:image/svg+xml;base64,${svg}`;
      await image.decode();
      return image;
    }

    function paint(image, size) {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(image, 0, 0, size, size);
      return canvas;
    }

    const sources = {
      square: await load(square),
      maskable: await load(maskable),
    };
    const out = pngs.map(({ size, source }) => ({
      size,
      dataUrl: paint(sources[source], size).toDataURL("image/png"),
    }));

    const roundedImage = await load(rounded);
    const ico = [];
    for (const size of icoSizes) {
      const ctx = paint(roundedImage, size).getContext("2d");
      ico.push({ size, rgba: Array.from(ctx.getImageData(0, 0, size, size).data) });
    }

    return { pngs: out, ico };
  },
  {
    square: Buffer.from(square).toString("base64"),
    rounded: Buffer.from(rounded).toString("base64"),
    maskable: Buffer.from(maskable).toString("base64"),
    pngs: [
      { size: 192, source: "square" },
      { size: 512, source: "square" },
      // The maskable icon is a different artwork, not a copy of icon-512.
      { size: 512, source: "maskable" },
      { size: 180, source: "square" },
    ],
    icoSizes: [16, 32, 48],
  },
);

await browser.close();

const pngFiles = [
  "public/icon-192.png",
  "public/icon-512.png",
  "public/icon-maskable-512.png",
  "public/apple-touch-icon.png",
];
rendered.pngs.forEach((png, index) => {
  write(pngFiles[index], Buffer.from(png.dataUrl.split(",")[1], "base64"));
});

write(
  "src/app/favicon.ico",
  buildIco(rendered.ico.map((image) => ({ size: image.size, rgba: Uint8Array.from(image.rgba) }))),
);

// The fingerprint of the artwork goes into public/manifest.json and into
// BRAND_ASSET_V, so every URL that points at the brand changes with it.
const version = writeBrandVersion();
console.log(`  brand fingerprint               ${version}`);

console.log("\nDone. The website, the home screen, the tab and the link preview now share one artwork.");
