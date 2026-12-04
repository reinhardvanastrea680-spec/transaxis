import {
  generateChatReply,
  validateChatPayload,
} from "@/lib/chatbot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WINDOW_MS = 60_000;
const REQUESTS_PER_WINDOW = 12;
const MAX_BODY_CHARS = 16_000;
type RateWindow = { count: number; startedAt: number };
const rateWindows = new Map<string, RateWindow>();

function clientKey(request: Request): string {
  // The platform supplies this header in deployment. It is only a best-effort
  // local guard; production needs a shared rate limiter across server instances.
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded?.slice(0, 120) || "local";
}

function allowed(request: Request): boolean {
  const now = Date.now();
  const key = clientKey(request);
  const current = rateWindows.get(key);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    rateWindows.set(key, { count: 1, startedAt: now });
    return true;
  }
  if (current.count >= REQUESTS_PER_WINDOW) return false;
  current.count += 1;

  if (rateWindows.size > 2_000) {
    for (const [candidate, window] of rateWindows) {
      if (now - window.startedAt >= WINDOW_MS) rateWindows.delete(candidate);
    }
  }
  return true;
}

export async function POST(request: Request) {
  if (!allowed(request)) {
    return Response.json(
      { error: "You’ve sent several questions. Wait a minute and try again." },
      { status: 429, headers: { "retry-after": "60", "cache-control": "no-store" } },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_CHARS) {
    return Response.json(
      { error: "That message is too large. Shorten it and try again." },
      { status: 413, headers: { "cache-control": "no-store" } },
    );
  }

  let input: unknown;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) {
      return Response.json(
        { error: "That message is too large. Shorten it and try again." },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
    input = JSON.parse(raw);
  } catch {
    return Response.json(
      { error: "The message could not be read. Please try again." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const validated = validateChatPayload(input);
  if (!validated.ok) {
    return Response.json(
      { error: validated.error },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const reply = await generateChatReply(validated.message, validated.history, {
      apiKey: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL,
      baseUrl: process.env.OPENAI_BASE_URL,
    });
    return Response.json(reply, { headers: { "cache-control": "no-store" } });
  } catch {
    return Response.json(
      { error: "The assistant is unavailable right now. Please try again shortly." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
