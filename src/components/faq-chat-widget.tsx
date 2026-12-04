"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, Send, X } from "lucide-react";
import { MAX_CHAT_HISTORY_TURNS, MAX_CHAT_MESSAGE_LENGTH, type ChatRole } from "@/lib/chatbot-shared";

type ChatMessage = {
  role: ChatRole;
  content: string;
  sources?: Array<{ title: string; href: string }>;
};

type ApiReply = {
  answer?: string;
  sources?: Array<{ title: string; href: string }>;
  error?: string;
};

const STARTERS = [
  "What does the free plan include?",
  "How do I initiate a dispatch?",
  "How much does Pro cost?",
];

export function FaqChatWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: "Ask me about Transaxis plans, inventory, dispatch, or getting started.",
    },
  ]);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, open, busy]);

  if (pathname === "/login" || pathname.startsWith("/auth")) return null;

  async function sendMessage(event?: FormEvent<HTMLFormElement>, preset?: string) {
    event?.preventDefault();
    const message = (preset ?? draft).trim();
    if (!message || busy || message.length > MAX_CHAT_MESSAGE_LENGTH) return;

    const history = messages
      .slice(1)
      .slice(-MAX_CHAT_HISTORY_TURNS)
      .map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }]);
    setDraft("");
    setBusy(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history }),
      });
      const payload = (await response.json()) as ApiReply;
      if (!response.ok || !payload.answer) {
        throw new Error(payload.error || "The assistant could not answer just now.");
      }
      setMessages((current) => [
        ...current,
        { role: "assistant", content: payload.answer!, sources: payload.sources ?? [] },
      ]);
    } catch (error) {
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: error instanceof Error ? error.message : "The assistant could not answer just now.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-[60] flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
      {open && (
        <section
          aria-label="Transaxis FAQ assistant"
          className="flex h-[min(36rem,calc(100dvh-7rem))] w-[min(25rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-card border border-line bg-surface shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-line px-4 py-3.5">
            <div>
              <p className="text-sm font-semibold text-ink">Transaxis AI chatbot</p>
              <p className="mt-0.5 text-xs text-ink-muted">Product guidance and technical how-to</p>
            </div>
            <button
              type="button"
              aria-label="Close assistant"
              onClick={() => setOpen(false)}
              className="flex size-9 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="border-b border-line bg-sunken/50 px-4 py-2 text-[11px] leading-4 text-ink-muted">
            Answers use approved product information, not account records. If AI is enabled, your question is sent to the configured AI provider. Don’t share passwords, payment details, or customer data.
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4" role="log" aria-live="polite" aria-relevant="additions text">
            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={message.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 ${
                    message.role === "user"
                      ? "rounded-br-md bg-brand text-white"
                      : "rounded-bl-md border border-line bg-surface text-ink"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{message.content}</p>
                  {message.sources && message.sources.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-line/70 pt-2 text-xs">
                      {message.sources.slice(0, 3).map((source) => (
                        <Link key={`${source.href}-${source.title}`} href={source.href} className="text-brand underline-offset-2 hover:underline">
                          {source.title}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {messages.length === 1 && (
              <div className="flex flex-wrap gap-2">
                {STARTERS.map((starter) => (
                  <button
                    type="button"
                    key={starter}
                    disabled={busy}
                    onClick={() => void sendMessage(undefined, starter)}
                    className="rounded-full border border-line px-3 py-1.5 text-left text-xs text-ink-muted transition-colors hover:border-brand/50 hover:text-ink disabled:opacity-50"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            )}
            {busy && (
              <p className="text-xs text-ink-muted" role="status">Checking the help information…</p>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={(event) => void sendMessage(event)} className="flex items-center gap-2 border-t border-line p-3">
            <label className="sr-only" htmlFor="transaxis-chat-message">Ask a question</label>
            <input
              id="transaxis-chat-message"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={MAX_CHAT_MESSAGE_LENGTH}
              placeholder="Ask a question…"
              className="h-11 min-w-0 flex-1 rounded-control border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-brand"
            />
            <button
              type="submit"
              aria-label="Send message"
              disabled={!draft.trim() || busy}
              className="flex size-11 shrink-0 items-center justify-center rounded-control bg-brand text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send size={16} aria-hidden="true" />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        aria-label={open ? "Close AI chatbot" : "Open AI chatbot"}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-white shadow-lg transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      >
        {open ? <X size={18} aria-hidden="true" /> : <MessageCircle size={19} aria-hidden="true" />}
        {open ? "Close" : "AI chatbot"}
      </button>
    </div>
  );
}
