"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Navbar from "@/components/navbar";
import { CookieConsent } from "@/components/cookie-consent";
import { FaqChatWidget } from "@/components/faq-chat-widget";

/**
 * Routes that are their own product surface.
 *
 * The organisation navbar links to Dashboard, Inventory, Stocktaking, Dispatch,
 * Reports, Staff, and Billing. Every one of those belongs to a single
 * customer's workspace, so rendering it above the platform admin would give an
 * administrator a row of links that lead out of the admin area into somebody
 * else's organisation. The platform admin therefore renders on its own, with
 * no organisation chrome, no cookie banner, and no public chatbot.
 */
const STANDALONE_ROUTES = ["/platform-admin"];

function isStandalone(pathname: string | null): boolean {
  if (!pathname) return false;
  return STANDALONE_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (isStandalone(pathname)) {
    return <>{children}</>;
  }

  return (
    <>
      <Navbar />
      <main className="min-w-0 flex-1 overflow-x-hidden">{children}</main>
      <CookieConsent />
      <FaqChatWidget />
    </>
  );
}
