/**
 * The Transaxis mark, in one file.
 *
 * Everything that draws the logo reads from here: the navbar tile, the hero
 * lockup, the PWA icons, the favicon and the social card. That is deliberate.
 * The mark used to live in three places at once — public/logo.svg,
 * scripts/generate-icons.mjs and scripts/generate-og.mjs — each with its own
 * colour treatment. They drifted: the SVG painted a cyan→green gradient, the
 * PWA icons painted white at 92% opacity, the social card painted a near-black
 * mark on a cyan tile, and favicon.ico was still the stock Next.js logo.
 *
 * On the emerald tile the gradient's green end had almost the same luminance
 * as the background, so the lower-right of the mark dissolved into it. The
 * symbol was never actually white — it measured rgb(41, 209, 190) with a peak
 * channel of 217. It looked like a white mark that had been half-drowned.
 *
 * The fix is structural, not cosmetic: one artwork, painted once.
 *
 *   - the tile is a fixed deep emerald, not a theme colour, so the mark has
 *     the same contrast on a light page and a dark page;
 *   - the strokes are #FFFFFF at full opacity, so "white" means white;
 *   - the deepest green is #065F46 and the lightest is #059669 — pure white on
 *     the lightest of those is 3.8:1 and on the deepest 6.6:1, which is why
 *     #10B981 is deliberately absent: white on #10B981 is only 2.5:1, which is
 *     exactly the blend the mark suffered from.
 */

/** The emerald tile, from its lightest corner to its deepest. */
export const BRAND_TILE_FROM = "#059669";
export const BRAND_TILE_VIA = "#047857";
export const BRAND_TILE_TO = "#065F46";

/**
 * The fingerprint of the current artwork, as a short hash of the brand files.
 *
 * Every brand asset URL carries it: `/logo.svg?v=1a2b3c4d`. The artwork can
 * change without the URL changing, and then every cache in the chain — the
 * service worker (cache-first for static assets), Android's launcher icon
 * cache, iOS's home screen cache, a social platform's OG image cache — keeps
 * serving the old bytes, because none of them re-check a URL they already
 * know. Making the URL change is what actually gets the new artwork onto a
 * device that already has the old one.
 *
 * It is rewritten by `npm run brand` (see `scripts/brand-fingerprint.mjs`).
 * Never edit it by hand.
 */
export const BRAND_ASSET_V = "131dd85b";

/**
 * A brand asset URL, carrying the fingerprint.
 *
 * Use it for anything under `/logo.svg`, `/icon-*.png`,
 * `/apple-touch-icon.png`, `/icon.svg`, `/favicon.ico` or `/og.png` that a
 * browser, a launcher or a crawler might have cached.
 */
export function brandAsset(path: string): string {
  return `${path}?v=${BRAND_ASSET_V}`;
}

/**
 * The tile as CSS, matching the SVG's own 135° gradient exactly so a
 * component can paint the tile behind the image and get a seamless first
 * frame instead of a flash of a different green.
 */
export const BRAND_TILE_CSS = `linear-gradient(135deg, ${BRAND_TILE_FROM} 0%, ${BRAND_TILE_VIA} 55%, ${BRAND_TILE_TO} 100%)`;

/**
 * How much of the tile the mark fills.
 *
 * The mark's own artwork spans 95% of the box (the axis line's round caps
 * reach 2.75 and 37.25 of 40). Painting it edge to edge makes it read as a
 * rule that got clipped rather than as a symbol, so it is scaled about the
 * centre and left with a margin on every side.
 */
export const BRAND_MARK_INSET = 0.78;

/**
 * The inset for the maskable icon, which Android crops into whatever shape
 * the launcher uses — a circle, a squircle, a rounded rectangle.
 *
 * The safe zone is the central 80% circle (radius 16 of the 40-unit box). The
 * mark's widest point is the axis line's round cap, which reaches 17.25 units
 * from the centre before scaling; at 0.78 that is 13.46 units, only 67% of
 * the radius, and the arrow tip sits visibly close to the circle edge once
 * masked. 0.66 pulls it back to 11.38 units, which clears every mask with
 * room to spare while still reading as a bold symbol rather than a speck.
 */
export const BRAND_MARKABLE_INSET = 0.66;

/**
 * The mark itself: the T-crossbar and stem, the axis line running through
 * them, the arrowhead on the right, and the node at the crossing.
 *
 * The geometry is unchanged from the original logo — only the paint is
 * different. The strokes are pure white at full opacity.
 */
export function brandMark(inset: number = BRAND_MARK_INSET): string {
  return `<g transform="translate(20 20) scale(${inset}) translate(-20 -20)">
    <line x1="4" y1="20" x2="36" y2="20" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" />
    <path d="M30 14 L36 20 L30 26" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    <line x1="20" y1="8" x2="20" y2="32" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" />
    <line x1="12" y1="8" x2="28" y2="8" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" />
    <circle cx="20" cy="20" r="2.5" fill="#FFFFFF" />
  </g>`;
}

/** The mark at the standard inset. */
export const BRAND_MARK = brandMark();

/**
 * The whole artwork as a standalone SVG document: the tile, then the mark.
 *
 * `radius` is in the 40-unit viewBox. Zero gives the square tile the PWA
 * icons need (Android masks it itself and a full-bleed square is the only
 * shape that survives every mask); a non-zero radius gives the rounded tile
 * for surfaces that are not masked — the browser tab, the social card, the
 * navbar, which clips its own corners in CSS.
 *
 * `markInset` scales the mark about the centre of the tile. The maskable
 * icon uses a smaller one so the symbol survives a circular launcher mask.
 */
export function brandLogoSvg(
  opts: { radius?: number; markInset?: number } = {},
): string {
  const radius = opts.radius ?? 0;
  const rx = radius > 0 ? ` rx="${radius}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="40" height="40" fill="none" role="img" aria-label="Transaxis">
  <defs>
    <linearGradient id="txTile" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${BRAND_TILE_FROM}" />
      <stop offset="55%" stop-color="${BRAND_TILE_VIA}" />
      <stop offset="100%" stop-color="${BRAND_TILE_TO}" />
    </linearGradient>
  </defs>
  <rect width="40" height="40"${rx} fill="url(#txTile)" />
  ${brandMark(opts.markInset)}
</svg>
`;
}
