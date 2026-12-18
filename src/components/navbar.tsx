"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { BRAND_TILE_CSS, brandAsset } from "@/lib/brand";

// Drivers get one destination. Everything else in the nav is office work.
const OFFICE_ROLES = ["owner", "admin", "warehouse", "dispatcher", "staff"];

/**
 * The public pages, for a visitor who is not signed in.
 *
 * Without these, an anonymous visitor on /pricing or a comparison article has
 * no way to reach the other public pages except the back button — which means
 * those pages are effectively orphaned from each other. Internal links between
 * indexable pages are how a crawler discovers that they exist and how it
 * understands which is which, so the public pages have to be linked from a
 * shared navigation rather than only from the homepage footer.
 *
 * The landing page has its own full navigation and footer, so it does not
 * need this list.
 */
const PUBLIC_NAV = [
  { href: "/pricing", label: "Pricing" },
  { href: "/inventory-software-nigeria", label: "Inventory" },
  { href: "/fmcg-distribution-software", label: "FMCG" },
  { href: "/dispatch-software-nigeria", label: "Dispatch" },
];

const NAV = [
  { href: "/dashboard", label: "Dashboard", roles: OFFICE_ROLES },
  { href: "/inventory", label: "Inventory", roles: OFFICE_ROLES },
  { href: "/stocktaking", label: "Stocktaking", roles: ["owner", "admin", "warehouse"] },
  { href: "/dispatch", label: "Dispatch" },
  { href: "/reports", label: "Reports", roles: ["owner", "admin", "warehouse"] },
  { href: "/operations", label: "Operations", roles: ["owner", "admin", "warehouse"] },
  { href: "/staff", label: "Staff", roles: ["owner", "admin", "warehouse"] },
  { href: "/billing", label: "Billing", roles: ["owner", "admin"] },
];

export default function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const [email, setEmail] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/auth/session", {
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = (await response.json()) as {
          authenticated?: boolean;
          email?: string | null;
          role?: string | null;
        };
        if (cancelled) return;
        setEmail(data.email ?? null);
        setRole(data.role ?? null);
      } catch {
        // A failed session read leaves the visitor signed out, which is the
        // safe thing to show.
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();

    // The session can change in another tab (a sign-out there should sign
    // this one out too), and on focus the cookie may have been refreshed.
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/signout", { method: "POST" });
    } catch {
      // Even if the call fails, send them to the login page: the server
      // session is what matters, and it will be gone or rejected anyway.
    }
    router.push("/login");
    router.refresh();
  }, [router]);

  const isAuthPage = pathname === "/login" || pathname.startsWith("/auth");
  const isLanding = pathname === "/";
  const items = NAV.filter(
    (item) => !item.roles || (role && item.roles.includes(role)),
  );

  /**
   * Signed in, the visitor gets the app. Signed out, they get the public
   * pages — but only off the landing page, which already has its own
   * navigation and a full footer.
   */
  const signedIn = Boolean(email);
  const navItems = signedIn ? items : PUBLIC_NAV;
  const showNav = !isAuthPage && (signedIn ? items.length > 0 : !isLanding);

  return (
    <header
      className={`sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur ${
        isLanding ? "" : "shadow-[0_1px_0_0_var(--color-line)]"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-5 sm:px-8">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-medium tracking-[-0.01em] text-ink"
          aria-label="Transaxis home"
        >
          {/* The tile is painted by the logo itself, so the mark is the same
              artwork here as it is on the home screen and in the tab. The
              gradient behind the image is the same one the SVG uses — it is
              only there so the tile is never empty while the image loads. */}
          <span
            className="flex size-8 items-center justify-center overflow-hidden rounded-control"
            style={{ backgroundImage: BRAND_TILE_CSS }}
          >
            <img src={brandAsset("/logo.svg")} alt="" width={32} height={32} className="size-8" />
          </span>
          <span>Transaxis</span>
        </Link>

        {showNav && (
          <nav
            className="hidden items-center gap-1 md:flex"
            aria-label="Main navigation"
          >
            {navItems.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-control px-3 py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-sunken text-ink"
                      : "text-ink-muted hover:bg-sunken hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-2">
          <ThemeToggle />
          {!loading && email ? (
            <>
              <span className="hidden max-w-[180px] truncate text-sm text-ink-muted lg:inline">
                {email}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={signOut}
                className="hidden sm:inline-flex"
              >
                <LogOut size={14} aria-hidden="true" />
                Sign out
              </Button>
            </>
          ) : !loading && !email && !isAuthPage ? (
            <Link href="/login">
              <Button size="sm">Sign in</Button>
            </Link>
          ) : null}

          {!isAuthPage && !isLanding && (
            <button
              className="flex size-11 items-center justify-center rounded-control text-ink transition-colors hover:bg-sunken md:hidden"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
            >
              {menuOpen ? (
                <X size={20} aria-hidden="true" />
              ) : (
                <Menu size={20} aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {menuOpen && !isAuthPage && !isLanding && (
        <nav
          className="border-t border-line bg-surface md:hidden"
          aria-label="Mobile navigation"
        >
          <div className="mx-auto flex max-w-[1200px] flex-col px-5 sm:px-8">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`border-b border-line py-3 text-sm font-medium ${
                  pathname === item.href ? "text-ink" : "text-ink-muted"
                }`}
              >
                {item.label}
              </Link>
            ))}
            {email && (
              <button
                onClick={signOut}
                className="flex items-center gap-2 py-3 text-sm font-medium text-ink-muted"
              >
                <LogOut size={14} aria-hidden="true" />
                Sign out
              </button>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
