import { NextResponse } from "next/server";

import { currentActor } from "@/lib/agent-tools";
import { runAgent } from "@/lib/agent-runner";
import { can } from "@/lib/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The agent's endpoint.
 *
 * A person asks for something, the agent does what it is allowed to do and
 * prepares what it is not. The endpoint is not the safety boundary — the
 * policy in `agent-tools` is — but it does check that the caller is somebody
 * who may run the agent at all.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The request could not be read." }, { status: 400 });
  }

  const requestText =
    typeof body === "object" && body !== null && "request" in body
      ? String((body as { request: unknown }).request ?? "")
      : "";

  if (!requestText.trim()) {
    return NextResponse.json({ error: "Tell the agent what to do." }, { status: 400 });
  }
  if (requestText.length > 4_000) {
    return NextResponse.json({ error: "That request is too long." }, { status: 413 });
  }

  const actor = await currentActor();
  if (!actor || actor.kind !== "user") {
    return NextResponse.json(
      { error: "Sign in to use the operations agent." },
      { status: 401 },
    );
  }
  if (!actor.orgId) {
    return NextResponse.json(
      { error: "Your account is not attached to an organisation." },
      { status: 403 },
    );
  }
  if (!can(actor.role, "audit.view") && !can(actor.role, "inventory.manage")) {
    return NextResponse.json(
      { error: "Your role may not run the operations agent." },
      { status: 403 },
    );
  }

  try {
    const result = await runAgent({ actor, request: requestText, trigger: "manual" });
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json(
      { error: "The agent could not be started." },
      { status: 503 },
    );
  }
}
