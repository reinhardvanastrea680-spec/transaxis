import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getPlatformDashboard } from "@/lib/platform-admin-server";
import { PlatformAdminDashboard } from "./platform-admin-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Platform administration",
  robots: { index: false, follow: false, nocache: true },
};

export default async function PlatformAdminPage() {
  const result = await getPlatformDashboard();
  if (result.status === "unauthenticated") redirect("/login?next=/platform-admin");
  if (result.status === "forbidden") notFound();

  if (result.status === "not_configured") {
    return (
      <div className="mx-auto max-w-[760px] px-5 py-16 sm:px-8">
        <ShieldCheck className="text-brand" size={28} aria-hidden="true" />
        <h1 className="mt-5 text-2xl font-semibold text-ink">Platform admin is not configured</h1>
        <p className="mt-3 text-sm leading-7 text-ink-muted">
          The server needs its Supabase service-role configuration before it can read cross-organisation data. No data has been exposed.
        </p>
      </div>
    );
  }

  return (
    <PlatformAdminDashboard
      data={result.data}
      revenue={result.revenue}
      adminEmail={result.adminEmail}
    />
  );
}
