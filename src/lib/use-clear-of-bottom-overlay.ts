"use client";

/**
 * Keeping a widget clear of a fixed overlay.
 *
 * The cookie banner is a fixed bar at the bottom of the viewport. The
 * captcha is the last thing before the submit button, so on a short screen
 * — a laptop with the developer tools open is 560px tall — the banner sits
 * exactly on top of it. The widget is there and working; the visitor just
 * cannot see it, and concludes there is no captcha.
 *
 * Reserving space for the banner (see `body { padding-bottom }` in
 * globals.css) makes the page tall enough to scroll the captcha clear, but
 * the visitor still has to know to scroll. This brings it into view by
 * itself.
 *
 * It is written as a hook rather than as a rule in the stylesheet because
 * the overlap depends on where the widget happens to land on the page, and
 * only the browser knows that.
 */

import { useCallback, useEffect } from "react";

/** The height of a fixed overlay that reaches the bottom of the viewport. */
function bottomOverlayHeight(): number {
  let tallest = 0;

  const candidates = document.querySelectorAll<HTMLElement>("body *");
  for (const element of candidates) {
    const style = getComputedStyle(element);
    if (style.position !== "fixed") continue;

    const rect = element.getBoundingClientRect();
    if (rect.height < 20) continue;
    // It has to be anchored to the bottom to be in the way.
    if (rect.bottom < window.innerHeight - 2) continue;

    tallest = Math.max(tallest, rect.height);
  }

  return tallest;
}

/**
 * Scrolls `ref` clear of a fixed overlay at the bottom of the viewport, if
 * one is in the way.
 *
 * Nothing happens when the widget is already visible, or when the page has
 * not been scrolled at all — a visitor who has read the top of the page is
 * not interrupted. The scroll is instant rather than smooth: the widget
 * appears where it belongs rather than sliding there, and a smooth scroll
 * would move the page under the visitor's mouse.
 */
export function useClearOfBottomOverlay(ref: React.RefObject<HTMLElement | null>) {
  const reveal = useCallback(() => {
    const element = ref.current;
    if (!element) return;

    // Only act if the page is scrolled to the top. A visitor who has
    // already scrolled has found what they came for.
    if (window.scrollY > 8) return;

    const overlay = bottomOverlayHeight();
    if (overlay <= 0) return;

    const rect = element.getBoundingClientRect();

    // The widget is the last thing before the submit button, so the button
    // is lower still and is the thing the visitor has to press. The whole
    // form has to clear the overlay, so the button's position is measured
    // too and the LOWER of the two is what has to be brought into view.
    //
    // Both are measured before the coverage is decided. Deciding on the
    // widget alone would stop short: the widget can be clear while the
    // button underneath it is still under the banner, and the visitor is
    // left with a captcha they can see and a button they cannot press.
    const form = element.closest("form");
    const submit = form?.querySelector<HTMLElement>('button[type="submit"]');
    const submitRect = submit?.getBoundingClientRect();
    const lowest = submitRect ? Math.max(rect.bottom, submitRect.bottom) : rect.bottom;

    const limit = window.innerHeight - overlay;
    if (lowest <= limit) return;

    window.scrollBy({ top: lowest - limit + 8, behavior: "instant" as ScrollBehavior });
  }, [ref]);

  useEffect(() => {
    // The widget is drawn into the container by Cloudflare's script, and
    // the cookie banner measures itself after the page has settled, so this
    // runs a few times over the first second.
    const timers = [
      window.setTimeout(reveal, 250),
      window.setTimeout(reveal, 800),
      window.setTimeout(reveal, 1800),
    ];

    window.addEventListener("resize", reveal);

    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("resize", reveal);
    };
  }, [reveal]);
}
