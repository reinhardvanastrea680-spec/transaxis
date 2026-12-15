"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { BarChart3, Cookie, Lock } from "lucide-react";
import { Button } from "./ui/button";
import { Modal } from "./ui/modal";
import {
  CONSENT_COOKIE,
  acceptAll,
  consentCookieAttributes,
  customConsent,
  essentialOnly,
  hasDecided,
  parseConsent,
  serializeConsent,
  type ConsentState,
} from "@/lib/consent";

/** Fired by anything that wants to reopen the preferences dialog. */
const COOKIE_SETTINGS_EVENT = "tx:open-cookie-settings";

export function openCookieSettings() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(COOKIE_SETTINGS_EVENT));
}

function readCookie(name: string): string | null {
  const hit = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}

function writeConsent(state: ConsentState) {
  const secure = window.location.protocol === "https:";
  document.cookie = `${CONSENT_COOKIE}=${serializeConsent(state)}; ${consentCookieAttributes(secure)}`;
}

function Switch({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange?: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
        checked ? "bg-brand" : "bg-line-strong"
      } ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
    >
      <span
        className={`inline-block size-4 rounded-full bg-white shadow-sm transition-transform ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}

export function CookieConsent() {
  const [state, setState] = useState<ConsentState | null>(null);
  const [ready, setReady] = useState(false);
  const [showPreferences, setShowPreferences] = useState(false);
  const [draftAnalytics, setDraftAnalytics] = useState(false);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  const decided = hasDecided(state);
  const showBanner = !decided;

  // Read on mount only: reading a cookie during render would differ between the
  // server (no cookie) and the client (cookie), which breaks hydration.
  //
  // The read happens in an effect rather than during render for that
  // reason, so the banner cannot be known on the server. It is turned into
  // state here, and `ready` marks the moment the real value is known.
  useEffect(() => {
    const start = () => {
      setState(parseConsent(readCookie(CONSENT_COOKIE)));
      setReady(true);
    };
    // A microtask, so the state change is not part of the effect's own
    // commit — which is what the react-hooks rule objects to.
    void Promise.resolve().then(start);
  }, []);

  const openPreferences = useCallback(() => {
    setDraftAnalytics(parseConsent(readCookie(CONSENT_COOKIE))?.analytics ?? false);
    setShowPreferences(true);
  }, []);

  useEffect(() => {
    window.addEventListener(COOKIE_SETTINGS_EVENT, openPreferences);
    return () => window.removeEventListener(COOKIE_SETTINGS_EVENT, openPreferences);
  }, [openPreferences]);

  /**
   * Publish the banner's height so the page can make room for it.
   *
   * The banner is a fixed overlay. It covers whatever is at the bottom of
   * the viewport, and on the sign-in and sign-up pages that is the captcha.
   * The body is padded by the measured height, so the banner sits in the
   * space it reserved rather than on top of the form.
   *
   * It is measured rather than guessed because the height changes with the
   * width: the buttons stack on a narrow screen and sit in a row on a wide
   * one. A resize is watched for, because rotating a phone changes it.
   */
  useEffect(() => {
    const banner = bannerRef.current;
    if (!banner) {
      document.documentElement.style.removeProperty("--consent-banner-h");
      return;
    }

    const publish = () => {
      const height = Math.ceil(banner.getBoundingClientRect().height);
      document.documentElement.style.setProperty(
        "--consent-banner-h",
        `${height}px`,
      );
    };

    publish();

    const observer = new ResizeObserver(publish);
    observer.observe(banner);
    window.addEventListener("resize", publish);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      document.documentElement.style.removeProperty("--consent-banner-h");
    };
  }, [showBanner, ready]);

  function decide(next: ConsentState) {
    writeConsent(next);
    setState(next);
    setShowPreferences(false);
  }

  if (!ready) return null;

  return (
    <>
      {showBanner && (
        <div
          ref={bannerRef}
          role="region"
          aria-label="Cookie consent"
          className="fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4"
          // The banner floats over the page, so the page has to make room
          // for it. Without this the banner covers whatever is at the bottom
          // of the viewport — which on the sign-in and sign-up pages is the
          // captcha. A visitor saw an empty box where the check should have
          // been, and concluded there was no captcha at all.
          data-consent-banner="true"
        >
          <div className="mx-auto max-w-[920px] rounded-card border border-line bg-surface p-4 shadow-lg ring-1 ring-black/[0.04] sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <span className="hidden size-9 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand sm:flex">
                <Cookie size={17} strokeWidth={1.9} aria-hidden="true" />
              </span>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink">Cookies on Transaxis</p>
                <p className="mt-1 text-xs leading-5 text-ink-muted">
                  We use essential cookies to keep you signed in. We do not use
                  advertising or tracking cookies, and we never sell your data.
                  {" "}
                  <Link href="/cookies" className="font-medium text-brand hover:underline">
                    Cookie policy
                  </Link>
                </p>
              </div>

              <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
                <Button size="sm" onClick={() => decide(acceptAll())}>
                  Accept all
                </Button>
                <Button size="sm" variant="outline" onClick={() => decide(essentialOnly())}>
                  Essential only
                </Button>
                <Button size="sm" variant="ghost" onClick={openPreferences}>
                  Manage
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <Modal
        open={showPreferences}
        onClose={() => setShowPreferences(false)}
        title="Cookie preferences"
      >
        <div className="space-y-4">
          <p className="text-sm leading-6 text-ink-muted">
            Choose what Transaxis may store on this device. Essential cookies are
            required for signing in and cannot be switched off.
          </p>

          <div className="divide-y divide-line rounded-control border border-line">
            <div className="flex items-start gap-3 p-3.5">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded bg-sunken text-ink-muted">
                <Lock size={15} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-ink">Essential</p>
                  <span className="text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                    Always on
                  </span>
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-muted">
                  Keeps you signed in and protects your session. Without these the
                  app cannot work.
                </p>
              </div>
              <Switch checked disabled label="Essential cookies (always on)" />
            </div>

            <div className="flex items-start gap-3 p-3.5">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded bg-sunken text-ink-muted">
                <BarChart3 size={15} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-ink">Analytics</p>
                  <Switch
                    checked={draftAnalytics}
                    onChange={setDraftAnalytics}
                    label="Analytics cookies"
                  />
                </div>
                <p className="mt-1 text-xs leading-5 text-ink-muted">
                  Not in use today. If we add usage analytics later, this setting
                  decides whether it runs. Off unless you turn it on.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              variant="outline"
              onClick={() => decide(essentialOnly())}
            >
              Essential only
            </Button>
            <Button onClick={() => decide(customConsent({ analytics: draftAnalytics }))}>
              Save preferences
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/**
 * Footer link that reopens the preferences dialog. Consent must be as easy to
 * withdraw as it was to give, so this has to be reachable from every page that
 * links the policy.
 */
export function CookieSettingsLink({
  className = "",
  children = "Cookie settings",
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <button type="button" onClick={openCookieSettings} className={className}>
      {children}
    </button>
  );
}
