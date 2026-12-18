"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Loader2, SendHorizonal } from "lucide-react";

/**
 * The agent's console.
 *
 * A person says what they want in their own words. The agent reads the
 * business's records, does what it may, and prepares what it may not. The
 * panel says plainly which of those happened — an agent that hides what it
 * did is an agent nobody can check.
 */
export function AgentConsole() {
  const router = useRouter();
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    status: string;
    summary: string;
    actions: Array<{ actionKey: string; outcome: string; reason: string }>;
    pendingApprovals: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (!request.trim() || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ request }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload?.error ?? "The agent could not be started.");
        return;
      }
      setResult(payload);
      setRequest("");
      router.refresh();
    } catch {
      setError("The agent could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-card border border-line bg-surface">
      <div className="flex items-center gap-2.5 border-b border-line px-5 py-4">
        <Bot className="text-brand" size={20} aria-hidden="true" />
        <div>
          <h2 className="font-semibold text-ink">Ask the operations agent</h2>
          <p className="mt-1 text-xs text-ink-muted">
            It does the routine work itself. Anything sensitive waits for a person
            to approve it.
          </p>
        </div>
      </div>

      <div className="px-5 py-4">
        <label htmlFor="agent-request" className="sr-only">
          What should the agent do?
        </label>
        <textarea
          id="agent-request"
          value={request}
          onChange={(event) => setRequest(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void run();
            }
          }}
          rows={3}
          maxLength={4_000}
          placeholder="Check which products are running low, and raise a follow-up for the ones that will not cover next week's dispatches."
          className="w-full resize-y rounded-control border border-line bg-surface px-3.5 py-3 text-sm leading-6 text-ink outline-none placeholder:text-ink-faint focus:border-brand"
        />

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={run}
            disabled={busy || !request.trim()}
            className="inline-flex h-10 items-center gap-2 rounded-control bg-brand px-4 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="animate-spin" size={16} aria-hidden="true" />
            ) : (
              <SendHorizonal size={16} aria-hidden="true" />
            )}
            {busy ? "Working…" : "Run the agent"}
          </button>
          <span className="text-xs text-ink-muted">Ctrl + Enter to run</span>
        </div>

        {error && (
          <p className="mt-4 rounded-control bg-danger/10 px-3.5 py-3 text-sm text-danger">
            {error}
          </p>
        )}

        {result && (
          <div className="mt-5 rounded-control bg-sunken p-4">
            <p className="text-sm leading-6 text-ink">{result.summary}</p>

            {result.actions.length > 0 && (
              <ul className="mt-4 space-y-2">
                {result.actions.map((action, index) => (
                  <li key={`${action.actionKey}-${index}`} className="text-xs leading-5">
                    <span className="font-medium text-ink">{action.actionKey}</span>
                    <span className="ml-2 text-ink-muted">{action.reason}</span>
                  </li>
                ))}
              </ul>
            )}

            {result.pendingApprovals > 0 && (
              <p className="mt-4 text-xs font-medium text-brand">
                {result.pendingApprovals} item(s) are waiting for approval below.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
