"use client";

import { useEffect, useRef } from "react";

import { useClearOfBottomOverlay } from "@/lib/use-clear-of-bottom-overlay";

/**
 * Cloudflare Turnstile.
 *
 * The widget proves the visitor is a person before the request is allowed to
 * reach the authentication routes. The token it produces is verified on the
 * server against Cloudflare, so a token solved on one action cannot be
 * replayed against another.
 *
 * The script is loaded from Cloudflare, so it is only requested when a
 * captcha is actually needed. Without a site key configured, nothing renders
 * and the form still works — the server decides whether a challenge is
 * required, and in development it is not.
 */

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          theme?: "light" | "dark" | "auto";
          /**
           * When the widget becomes visible.
           *
           * `always` (the default) shows it from page load, so a visitor can
           * see there is a check to pass before they submit. `execute` shows
           * it only once the challenge begins, and `interaction-only` shows
           * it only when the visitor must click.
           */
          appearance?: "always" | "execute" | "interaction-only";
          /**
           * When the challenge runs.
           *
           * `render` (the default) runs it as soon as the widget is drawn. A
           * widget that never runs never produces a token, and the form then
           * fails with a captcha error that looks like a broken page.
           */
          execution?: "render" | "execute";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

type Props = {
  siteKey: string | null;
  action: string;
  onToken: (token: string | null) => void;
  /**
   * Identifies this widget.
   *
   * The effect below re-creates the widget when its identity changes. Two
   * widgets on one page with the same action — as the signup flow has, one
   * for asking for a code and one for confirming it — would otherwise share
   * one effect, and the second would never render: the effect would not run
   * again, so nothing would draw into the second container.
   */
  id?: string;
};

export function Turnstile({ siteKey, action, onToken, id }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);

  // The cookie banner is a fixed bar at the bottom of the viewport, and on
  // a short screen it lands on top of this widget. The widget is there and
  // working; it is simply hidden. This brings it into view.
  useClearOfBottomOverlay(containerRef);

  useEffect(() => {
    if (!siteKey) return;
    // Narrowed into a local: TypeScript does not carry the null check into a
    // closure over a parameter.
    const key = siteKey;
    let cancelled = false;

    function render() {
      if (cancelled || !containerRef.current || !window.turnstile) return;

      // A re-render (for example after switching between sign-in and
      // sign-up) must not leave the previous widget behind.
      if (widgetIdRef.current) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }

      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: key,
        action,
        theme: "auto",
        // The widget is visible from the moment the page loads, so a visitor
        // can see that there is a check to pass before they submit. Without
        // this, the default for an explicit render can leave the widget
        // hidden until the challenge starts, and a visitor sees an empty
        // box and no sign of anything happening.
        appearance: "always",
        // The challenge runs as soon as the widget is drawn. The default
        // already does this, but it is stated here because a widget that
        // never runs never produces a token, and the form then fails with a
        // captcha error that looks like a broken page.
        execution: "render",
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(null),
        "error-callback": () => onToken(null),
      });
    }

    if (window.turnstile) {
      render();
    } else {
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = render;
      script.onerror = () => onToken(null);
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
    // `onToken` is a fresh closure on every render of the parent, but the
    // widget only needs the one it was created with; re-rendering it would
    // discard the user's solved challenge.
    //
    // `id` is in the list because it identifies WHICH widget this is. The
    // signup flow has two of them, both with the action "signup", and
    // without it the second one would never be drawn into its container.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, action, id]);

  if (!siteKey) return null;

  // The height matters: Turnstile's widget is 65px tall, and a container
  // with no height collapses to nothing, so the visitor sees an empty space
  // where the check should be.
  return <div ref={containerRef} className="min-h-[65px] w-full" />;
}
