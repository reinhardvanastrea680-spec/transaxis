"use client";

import { useEffect, useRef } from "react";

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
};

export function Turnstile({ siteKey, action, onToken }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, action]);

  if (!siteKey) return null;

  return <div ref={containerRef} className="min-h-[65px]" />;
}
