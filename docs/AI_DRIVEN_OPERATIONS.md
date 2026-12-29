# Transaxis Level 2 — AI-Driven Operations

**Status:** Phase 1 (governance foundation) implemented and tested. Phases 2–5 are specified below.

This document is the design and implementation plan for moving Transaxis from a
manual operations platform to an **AI-driven operations platform**, where the
AI handles the routine administrative work and people handle the physical work
and the sensitive decisions.

The authorisation model is **hybrid**. The AI acts on its own for routine
matters, prepares sensitive matters for a named human to approve, and is
refused outright for a small set of things that must never be automated.

---

## 1. What already exists, and what was missing

Transaxis already had the parts that make this possible. The work was not
building an AI layer from nothing; it was building the governance that lets
an AI layer be trusted.

| Foundation | State before this work |
|---|---|
| Multi-tenancy (`organization_id` on every business record) | ✅ Done |
| Row Level Security on every tenant table | ✅ Done — all 9 tables, `org_id = current_org_id()` |
| Role and capability model (`src/lib/permissions.ts`) | ✅ Done — 6 roles, 13 capabilities |
| Immutable audit trail (`public.audit_logs`) | ✅ Table existed; **not** protected against modification |
| Billing and plan history | ✅ Done |
| Grounded assistant (`src/lib/chatbot.ts`) | ✅ Public product FAQ only — no access to business data |
| **Authority policy** (what the AI may do unattended) | ❌ **Missing — built** |
| **Approval engine** (who decides, and the record of the decision) | ❌ **Missing — built** |
| **Agent run and action traceability** | ❌ **Missing — built** |
| **Task accountability** (evidence, deadlines, exceptions) | ❌ **Missing — built** |
| **Operations Intelligence Centre** | ❌ **Missing — built** |
| **AI as an agent** (reads business data, calls controlled tools) | ❌ **Missing — built** |

The shared design brief was explicit about the order: *"Do not delay
multi-tenancy, security and audit records to rush into AI features."* That
order was followed — the governance layer is Phase 1, and the agents that
use it come after it.

---

## 2. The authority model

Everything in the hybrid model reduces to one question asked of every action:
**may the AI do this without a person?**

### The four levels

| Level | Name | What happens | Examples |
|---|---|---|---|
| **A** | Autonomous | The AI acts and reports. | Read stock, read dispatches, generate a report, raise an alert, send a routine reminder, raise a follow-up |
| **B** | Conditional | The AI acts **only if the agreed limits hold**. | Assign a task (not an overdue one), move a dispatch to its next status, notify a member of staff (only if they opted in) |
| **C** | Needs approval | The AI prepares the action; a named person approves or rejects it. | Stock adjustment, purchase order, dispatch release, refund, payment write-off |
| **D** | Not permitted | The AI may not do it, and **no approval can unlock it**. | Erase or change an audit record, grant a permission, record evidence of something that did not happen |

### The rules that are not negotiable

1. **The model chooses the operation. The server decides whether it is
   allowed.** The AI never writes SQL and never holds a database credential.
   It asks for an operation by name; `src/lib/agent-tools.ts` looks it up in
   the policy and decides.

2. **A prohibition is not a request for permission.** Level D is blocked, not
   queued. There is no path from D to C. This is enforced in the policy
   module *and* in the database.

3. **The agent may never approve its own action.** The approval names the
   agent that requested it, and a database trigger refuses a decision by that
   same agent. A bug in a route, a server action or a future integration
   cannot grant the AI authority over its own work.

4. **The tenant comes from the session, never from the model.** A model that
   could choose its own organisation could read another customer's data.

5. **A business may tighten an authority level, but not loosen it past one
   step.** A business may turn a Level A action into Level B or C. It may
   turn a Level B into a Level A. It may **not** turn a Level C into a Level
   A, and it may **not** move anything to or from Level D. Otherwise an
   administrator could turn every stock adjustment into an unattended one, and
   then the audit erasure.

6. **Every decision carries its reason.** A policy that cannot explain itself
   cannot be audited, and an approval queue that cannot say why something is
   in it is a queue people learn to approve without reading.

### Where this lives

| Concern | File |
|---|---|
| The registry, the levels, the conditions, the override limits | `src/lib/agent-policy.ts` |
| The controlled tool layer — auth, tenant, policy, validation, execution, record | `src/lib/agent-tools.ts` |
| The agent loop — model call, tool calls, recording | `src/lib/agent-runner.ts` |
| The database — tables, triggers, RLS | `supabase/agent_governance.sql` |
| The tests that pin the rules down | `scripts/agent-policy.test.ts` |

---

## 3. The data model

Seven agent-governance tables and two purchase-order tables, all tenant-scoped
with RLS. The shape follows the existing `org_id = current_org_id()` pattern.

| Table | What it holds |
|---|---|
| `agent_runs` | One row per agent execution: what woke it, which model, how it ended |
| `agent_actions` | One row per tool call, carrying the authority level **at the time** and the outcome |
| `approvals` | The human decision on an action that needed one |
| `tasks` | The work an agent handed to a person, with its deadline and status |
| `task_evidence` | The proof a task was actually done |
| `notifications` | What the agent told someone |
| `automation_rules` | A business's own answer to "may the AI do this without asking?", per organisation |
| `purchase_orders` | Internally approved replenishment orders, linked to the agent action |
| `purchase_order_receipts` | Physical deliveries, each linked to exactly one stock movement |

### Three invariants, enforced in the database

These are enforced by triggers and unique indexes rather than in application
code, because an application bug must not be able to break them.

1. **An approval must be decided by a person.** The trigger refuses a
   decision with no decider.
2. **An agent may not approve its own action.** The trigger compares the
   decider against the requesting agent.
3. **The audit log is append-only.** `audit_logs` can no longer be updated or
   deleted by anybody. A correction is made by adding a new row, never by
   changing an old one. (Previously nothing prevented this.)

Plus a partial unique index on `(org_id, idempotency_key)`: an agent that
times out and retries does not create a second delivery.

### Applying the migration

Apply the purchase-order workflow after governance is already live:

```bash
SUPABASE_ACCESS_TOKEN=sbp_... npm run db:purchase-orders
```

Then apply the stock-adjustment executor:

```bash
SUPABASE_ACCESS_TOKEN=sbp_... npm run db:stock-adjustments
```

or paste `supabase/014_purchase_orders.sql` and then
`supabase/015_stock_adjustments.sql` into the Supabase SQL editor. Migration
014 backfills approved purchase-order requests without changing stock.
Migration 015 adds the atomic, idempotent stock-adjustment executor and applies
previously approved prepared adjustments once through the stock ledger. Approval
of an adjustment is recorded with a signed `adjustment` movement; it is not a
supplier order.

---

## 4. The Operations Intelligence Centre

`/operations` — for Owner, Admin and Warehouse Manager.

The order of the panels is deliberate:

1. **What needs a person** — the approval queue, first, because it is the
   only part where somebody is blocked on somebody else. Each entry shows what
   the action would do, why it needs approval, and its arguments.
2. **What the agents have been doing** — every action taken, whether it was
   allowed, and by which agent. An agent whose work nobody can see is an
   agent nobody can check.
3. **The work in progress** — the tasks agents have handed to people, with
   owner, deadline, priority and exception status.
4. **The policy itself** — every operation with its authority level and how
   often it has been used.

On top of that, the **agent console**: a person says what they want in their
own words, and the agent reads the business's records, does what it may, and
prepares what it may not. The console always says which of those happened.

---

## 5. The agent, concretely

### The tools it may call

| Tool | Level | What it does |
|---|---|---|
| `read_stock` | A | Reads product balances and reorder levels |
| `read_dispatches` | A | Reads dispatches in progress |
| `list_tasks` | A | Reads open tasks, flagging the overdue ones |
| `raise_alert` | A | Raises an alert about something that looks wrong |
| `raise_followup` | A | Creates a task for a person to act on |
| `assign_task` | B | Assigns a task, if the task is not already overdue |
| `dispatch.status.update` | B | Moves a dispatch to its next status, under the same condition |
| `adjust_stock` | C | Prepares a stock correction; approval applies one signed, audited movement to the ledger |
| `prepare_purchase_order` | C | Prepares an internal order; approval records it, and a human records delivery to add stock |

The model cannot ask for anything else. A tool name it invents is refused.

### How a run works

```
person asks for something
  └─ agent_runs row created (before the model is called, so a failed run
     still leaves a trace)
      └─ the model is given: the business snapshot, the policy table, the
         tool list, and the person's request
          └─ the model asks for a tool
              └─ runAgentAction()
                  ├─ tenant from the actor, never from the model
                  ├─ the business's own rules loaded
                  ├─ decide() → A/B execute · C queue · D refuse
                  ├─ the action row written BEFORE the work runs
                  ├─ the work runs, or the approval is raised
                  └─ the result goes back to the model
          └─ the model summarises what it did and what needs a person
      └─ the run is closed and its outcome recorded
```

The loop is capped at six tool rounds. The model is told plainly when a tool
is refused, and is instructed not to try to work around a refusal.

---

## 6. The event catalogue (Phase 2)

The events below are what the agents will watch for. Each becomes a row in an
`events` table with the business's own immutable `event_log` beside it.

| Event | Trigger | Default agent | Default level |
|---|---|---|---|
| `stock_below_threshold` | Balance falls to the reorder level | Inventory | A — raise a replenishment follow-up |
| `goods_received` | Stock movement of type *receipt* | Inventory | B — propose a put-away task |
| `dispatch_created` | A dispatch is created | Operations | A — start the checklist |
| `delivery_delayed` | No movement for the agreed window | Fleet | A — alert the fleet manager |
| `proof_of_delivery_missing` | A dispatch is past its window without proof | Fleet | A — raise a follow-up |
| `payment_unmatched` | A receipt cannot be matched to a dispatch | Finance | C — prepare a write-off |
| `task_overdue` | A task passes its due time | Operations | A — escalate the priority |
| `task_evidence_submitted` | Evidence arrives for a task | Operations | B — move the task to review |
| `employee_permission_changed` | A role changes | Security | A — record it, and tell the owner |

The rule for every event: the agent's response is itself an action, and it
goes through the same policy. An event cannot bypass the authority levels.

---

## 7. The roadmap

Sixteen weeks, five phases. Each phase ships something usable; none of them
depend on the next being finished first.

### Phase 1 — Foundation and security (weeks 1–3) ✅ implemented

- Multi-tenancy and RLS — *already done before this work*
- Immutable audit trail — *the trigger is now in place*
- The authority policy, the approval engine, the agent traceability tables
- The Operations Intelligence Centre
- The agent loop, with its controlled tools

**Exit criteria:** every action an AI takes is recorded, and every sensitive
action has a named human who can approve or refuse it. ✅

### Phase 2 — Accountability and automation (weeks 4–6)

- The `events` table and the event catalogue above
- The `event_log` — append-only, with reversal entries rather than edits
- Task templates and the completion policy engine: a task closes on its
  evidence, not on somebody saying it is done
- The exception review view — the things that did not follow the normal path

**Exit criteria:** a task cannot be closed without its evidence, and every
change of state has an immutable entry.

### Phase 3 — The agents (weeks 7–9)

- **Inventory Agent** — stock monitoring, replenishment proposals, cycle-count
  planning
- **Operations Agent** — dispatch checklists, delay detection, proof-of-
  delivery chasing
- **Finance Agent** — payment reconciliation, unmatched-payment preparation
- Each agent is a separate `agent` value in `agent_runs`, so its work is
  measured separately

**Exit criteria:** the agents handle the routine work end to end, and a person
only sees what genuinely needs a decision.

### Phase 4 — Communication and field operations (weeks 10–12)

- WhatsApp Business for status requests and dispatch updates
- A PWA field app for scan, photograph and sign-off
- Offline capture with reconciliation on reconnect
- One task surface: WhatsApp, email, web and field app all write to `tasks`
  and `task_evidence`

**Exit criteria:** a driver's update reaches the office in one step, and the
task record is the same record whichever channel it came from.

### Phase 5 — Business intelligence and pilot (weeks 13–16)

- The pilot dashboard, per role: business owner, warehouse manager, finance
  manager, fleet manager, employee
- AI performance and cost per agent, per action
- A/B comparison against the manual baseline

**Exit criteria:** the numbers show the time the business actually saved, and
the pilot has run long enough to trust.

---

## 8. Application security

| Requirement | How it is met |
|---|---|
| The AI never holds a database credential | It calls named tools; the server holds the credential |
| The AI cannot bypass backend permissions | `decide()` runs on the server for every action |
| The AI cannot access another customer's data | The tenant comes from the session, never from the model |
| Outputs are validated before execution | Every tool's arguments are checked before the work runs |
| Sensitive actions require human approval | Level C, with the capability named |
| The AI cannot alter audit records | Level D, and the audit trigger refuses the write at the database |
| External documents are untrusted | Tool arguments are data, never instructions |
| Every action is traceable to an agent run | `agent_actions.run_id` is not nullable in practice |
| A repeated request is the same request | The idempotency key's unique index |
| MFA for privileged accounts | Phase 2, on the platform administrator and the business owner |

---

## 9. The record of what was built

| File | What it is |
|---|---|
| `supabase/agent_governance.sql` | The six tables, the three triggers, the RLS policies |
| `src/lib/agent-policy.ts` | The authority registry, the conditions, the override limits |
| `src/lib/agent-tools.ts` | The controlled tool layer |
| `src/lib/agent-runner.ts` | The agent loop |
| `src/lib/operations-intelligence.ts` | The centre's data |
| `src/app/operations/page.tsx` | The centre |
| `src/app/operations/operations-centre.tsx` | The panels |
| `src/app/operations/agent-console.tsx` | The agent console |
| `src/app/api/agent/route.ts` | The agent's endpoint |
| `scripts/agent-policy.test.ts` | The rules, pinned down |
| `scripts/apply-agent-governance.mjs` | The migration runner |
