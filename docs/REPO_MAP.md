# Repository map

This is the inner `logitrack-main` Next.js application inside the Downloads folder. Run commands from that inner directory.

## Main layers

- `src/app/` — Next.js App Router pages and HTTP handlers. Public product/pricing pages sit beside sign-in, onboarding, inventory, dispatch, reports, staff, and billing pages. `src/app/operations/` is the Operations Intelligence Centre — the approval queue, the agent activity, the tasks, and the agent console. `src/app/api/` contains auth callbacks, barcode lookup, cron, Paystack webhook, the FAQ chat endpoint, and the agent endpoint.
- `src/components/` — shared navigation, design primitives, marketing sections, cookie consent, barcode/POD capture, and the new FAQ chat widget.
- `src/lib/` — reusable business rules and integrations: Supabase clients, auth/permissions, plans, billing, Paystack, inventory/dispatch logic, SEO, and company facts. The chatbot knowledge and request logic live here. The agent layer lives here too: `agent-policy.ts` (the authority registry), `agent-tools.ts` (the controlled tool layer), `agent-runner.ts` (the agent loop) and `operations-intelligence.ts` (the centre's data).
- `supabase/` — SQL schema, onboarding policy, and ordered migrations for join codes, roles, dispatch/POD, product location, plan limits, and `agent_governance.sql` (the agent runs, actions, approvals, tasks, evidence, notifications and automation rules tables, their triggers and their RLS).
- `scripts/` — regression tests and maintenance/verification scripts. Test files use Node's built-in assertions and run directly with Node.
- `public/` — PWA icons/manifest, service worker, product demo media, and social imagery.
- `docs/` — auth, billing/POD, dispatch, email, OAuth, scanning/location, product-function notes, and `AI_DRIVEN_OPERATIONS.md` (the Level 2 design and implementation plan).

## Stack and execution

- Next.js 16 App Router, React 19, strict TypeScript, Tailwind CSS v4.
- Supabase Auth and PostgreSQL with row-level security; Paystack for payments; Google OAuth routes; Vercel deployment configuration.
- Local app: `npm run dev` (http://localhost:3000).
- Quality commands: `npm run lint`, `npm test`, `npm run build`.

## Security boundaries to preserve

- Keep API keys and service-role credentials server-only. `.env.local` exists in the repository folder but was not opened or copied.
- Tenant data must continue to rely on authenticated server operations and Supabase RLS. The FAQ assistant does not query Supabase or accept account identifiers.
- The assistant uses a bounded list of public product facts. It must not answer questions about a user's actual stock, dispatches, staff, invoices, or payment state.
- Paystack webhook verification, OAuth state handling, role checks, and SQL RLS are separate security boundaries. Changes to the chatbot should not weaken them.
- The agent may never write SQL or hold a database credential. It asks for an operation by name; `src/lib/agent-tools.ts` decides whether it may have it under `src/lib/agent-policy.ts`. The tenant always comes from the session, never from the model's output. An agent may never approve its own action, and no approval can unlock a Level D prohibition.
- `public.audit_logs` is append-only. The trigger in `supabase/agent_governance.sql` refuses any update or delete to it.

## Review notes

- The live route tree, shared libraries, current `package.json`, README, key product docs, and existing route-handler conventions were inspected before integration. The complete existing test suite and production build passed after the change. Lint passes on the changed files; full-repo lint still reports existing errors in unrelated files.
- `docs/TRANSAXIS_FUNCTION.md` still describes an older scaffold and old project path. Prefer current source, `README.md`, migrations, and the focused docs when they disagree.
- The pricing page's free-plan FAQ said 20 products, while `src/lib/plans.ts` sets the free SKU limit to 100 and the dispatch limit to 20. The FAQ is now shared with the chatbot and derives those values from `PLAN_LIMITS`.
- A LOC tool (`pygount`) is not installed here, so this map is architectural rather than a LOC report.
- No GitHub push or remote deployment was performed. This change is intended for local review first.
