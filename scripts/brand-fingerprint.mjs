/**
 * The fingerprint of the brand artwork, and the URLs that carry it.
 *
 * The artwork changed and nothing updated on devices that had already cached
 * the old bytes, because every brand asset lived at a fixed URL:
 *
 *   - the service worker is cache-first for static assets, so /logo.svg came
 *     out of the phone's own cache;
 *   - Android caches the installed app's icon bitmap at install time, keyed
 *     by the manifest's icon URL, and reuses it for an unchanged URL;
 *   - iOS caches the home-screen icon the same way;
 *   - social platforms cache an OG image by URL for a long time.
 *
 * None of them re-check the bytes at a URL they already know. So the URL
 * itself has to change when the artwork does.
 *
 * Every brand asset URL now carries `?v=<fingerprint>`, where the fingerprint
 * is a hash of the artwork files themselves. Change the artwork, run
 * `npm run brand`, and every URL changes with it — no cache in the chain can
 * serve the old bytes, because the old bytes are no longer at any URL
 * anything is asking for.
 *
 * The fingerprint is written into `src/lib/brand.ts` (BRAND_ASSET_V) and into
 * `public/manifest.json`. Both are committed, so a fresh clone is consistent
 * without running anything.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Every file whose bytes are part of the fingerprint. If one of them changes,
 * the fingerprint changes, and so does every URL that points at the brand.
 */
const ARTWORK = [
  "public/logo.svg",
  "src/app/icon.svg",
  "src/app/favicon.ico",
  "public/icon-192.png",
  "public/icon-512.png",
  "public/icon-maskable-512.png",
  "public/apple-touch-icon.png",
  "public/og.png",
];

/** The short hash of the current artwork. */
export function brandFingerprint() {
  const hash = crypto.createHash("sha256");
  for (const file of ARTWORK) {
    const full = path.join(ROOT, file);
    // og.png is produced by a separate script and may not exist yet.
    if (!fs.existsSync(full)) continue;
    hash.update(file);
    hash.update(fs.readFileSync(full));
  }
  return hash.digest("hex").slice(0, 8);
}

/** The manifest, with every icon URL carrying the fingerprint. */
function manifest(version) {
  return JSON.stringify(
    {
      name: "Transaxis",
      short_name: "Transaxis",
      description: "Warehouse inventory, dispatch control and staff accountability.",
      start_url: "/dashboard",
      scope: "/",
      display: "standalone",
      background_color: "#FAFAF9",
      theme_color: "#047857",
      orientation: "portrait-primary",
      icons: [
        { src: `/icon-192.png?v=${version}`, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: `/icon-512.png?v=${version}`, sizes: "512x512", type: "image/png", purpose: "any" },
        { src: `/icon-maskable-512.png?v=${version}`, sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    null,
    2,
  ) + "\n";
}

/**
 * Rewrites `public/manifest.json` and the fingerprint in `src/lib/brand.ts`
 * so that the manifest, the components and the service worker all agree.
 *
 * Both are committed files, so this only runs when the developer changes the
 * artwork — a fresh clone already has a consistent pair.
 */
export function writeBrandVersion(version = brandFingerprint()) {
  fs.writeFileSync(path.join(ROOT, "public/manifest.json"), manifest(version));

  const brandPath = path.join(ROOT, "src/lib/brand.ts");
  const source = fs.readFileSync(brandPath, "utf8");
  const pattern = /export const BRAND_ASSET_V = "[0-9a-f]*";/;
  if (!pattern.test(source)) {
    throw new Error(
      "BRAND_ASSET_V was not found in src/lib/brand.ts — the generator and the brand module have drifted apart.",
    );
  }
  fs.writeFileSync(
    brandPath,
    source.replace(pattern, `export const BRAND_ASSET_V = "${version}";`),
  );

  return version;
}
