# FAQ chatbot integration

## What is in this version

- A floating chat widget is available across the app except sign-in/OAuth pages.
- `POST /api/chat` validates and bounds requests, then answers from product help content only.
- The knowledge set covers pricing/plan limits, account setup/recovery, detailed inventory/CSV/barcode workflows, dispatch creation through delivery, staff invitations/roles, privacy, and support contact.
- The pricing page and chatbot share the same FAQ array. Plan limits/prices come from `src/lib/plans.ts` rather than a second copy.
- With no model key, the API returns the best matching verified FAQ answer or an explicit “not verified” fallback.
- With a server-side OpenAI-compatible key, the API sends the question, a short conversation history, and up to five matching help entries to the configured model. The prompt asks it to stay within those sources and never claim access to tenant data.
- Replies include links to the relevant public pages.

## Local use

The launcher is labelled **AI chatbot**. The dispatch, inventory, staff, and password-recovery guides give step-by-step answers from the current UI. Model-generated how-to answers are instructed to include prerequisites, role limits, ordered steps, and relevant side effects.

The chatbot can be inspected without an AI key; in that mode it uses the local FAQ matching fallback. To enable model-generated responses, add these values to the inner app's ignored `.env.local` file and restart `npm run dev`:

```dotenv
OPENAI_API_KEY=your-provider-key
OPENAI_MODEL=gpt-4o-mini
OPENAI_BASE_URL=https://api.openai.com/v1
```

`OPENAI_BASE_URL` supports OpenAI-compatible chat-completions endpoints. Keep all three variables server-only. Never use a `NEXT_PUBLIC_` prefix. Do not paste API keys into chat or commit them.

## Request and privacy limits

- Maximum user message: 1,000 characters.
- Maximum prior conversation: eight user/assistant messages.
- Request body cap: 16 KB.
- The route has a small in-process rate limit for local/manual inspection. It is not distributed and is not enough to protect a public production endpoint from deliberate abuse.
- The assistant has no Supabase client and does not read account records. If model mode is enabled, the question and selected public help text are sent to that configured AI provider. The widget tells users not to send passwords, payment details, or customer data.
- Conversation history is held in browser memory only. This implementation does not save chat transcripts.

## Before a public release

1. Choose the production AI provider/model and confirm its data retention and regional processing terms.
2. Add a shared rate limiter and abuse controls that work across Vercel instances; decide whether anonymous public access needs a CAPTCHA or signed-in access.
3. Review every FAQ fact with product/support owners and add regression tests whenever pricing or plan limits change.
4. Add an evaluation set for common questions, paraphrases, unsupported questions, prompt injection, and incorrect model responses.
5. Decide whether to add streaming, feedback capture, analytics, or human handoff. Do not add access to tenant data without a separate permission design and security review.

## Current retrieval scope

This is a small curated FAQ corpus with lexical ranking, not an embeddings/vector database. That keeps the local first slice dependency-free and makes every answer traceable to current product facts. For a larger knowledge base, move to hybrid search/embeddings and versioned documents, then evaluate the retrieved sources before widening model access.
