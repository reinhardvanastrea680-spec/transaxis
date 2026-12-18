import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BrainCircuit } from "lucide-react";

import { getOperationsIntelligence } from "@/lib/operations-intelligence";
import { OperationsCentre } from "./operations-centre";
import { AgentConsole } from "./agent-console";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Operations intelligence",
  robots: { index: false, follow: false, nocache: true },
};

/**
 * The Operations Intelligence Centre.
 *
 * This is where the hybrid model becomes visible. It does not show a
 * chatbot — it shows what the agents have done, what they are waiting on,
 * and what a person still has to decide.
 *
 * A person who cannot see the approval queue will approve things without
 * reading them. A person who cannot see what the agent did will not trust
 * it. So both are on the first screen.
 */
export default async function OperationsPage() {
  const result = await getOperationsIntelligence();
  if (result.status === "unauthenticated") redirect("/login?next=/operations");
  if (result.status === "forbidden") {
    return (
      <div className="mx-auto max-w-[760px] px-5 py-16 sm:px-8">
        <BrainCircuit className="text-brand" size={28} aria-hidden="true" />
        <h1 className="mt-5 text-2xl font-semibold text-ink">Not available to your account</h1>
        <p className="mt-3 text-sm leading-7 text-ink-muted">
          The operations centre is for owners, admins and warehouse managers.
          Your role does not include it.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1240px] px-5 py-8 sm:px-8">
      <AgentConsole />
      <div className="mt-6">
        <OperationsCentre data={result.data} />
      </div>
    </div>
  );
}
