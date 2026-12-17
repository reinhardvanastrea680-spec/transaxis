# Platform administration

## What it provides

`/platform-admin` is a read-only, cross-organisation dashboard for the Transaxis founder and partner. It includes:

- Total organisations, registered accounts, active paid plans, active demos, new organisations/accounts over 30 days, and warehouse count.
- Estimated MRR normalised from current effective plans and billing cycles. This is not a claim about collected revenue.
- Plan distribution and recent organisation/account activity.
- Every organisation with owner contact details, join date, current plan, current-plan start, first payment, most recent payment, renewal/expiry date, team size, and warehouse locations.
- Every Supabase Auth account with name, email, organisation, role, account creation date, last sign-in, and email-confirmation status.
- Every warehouse and its recorded location.
- Search, plan filtering, expandable organisation details, and CSV export for each table.

No customer records can be edited or deleted from this dashboard.

## Grant access to the founder and partner

Set these server-only variables in the ignored `.env.local` file for local development, and in Vercel only when a production release is approved:

```dotenv
PLATFORM_ADMIN_EMAILS=founder-login@example.com,partner-login@example.com
PLATFORM_ADMIN_USER_IDS=
```

Use the exact Supabase Auth sign-in emails. Matching is case-insensitive. `PLATFORM_ADMIN_USER_IDS` is an optional comma-separated list of stable Supabase Auth UUIDs; either an allowlisted email or an allowlisted UUID grants access. User IDs are useful if an email changes later.

Do not use a `NEXT_PUBLIC_` prefix. Never commit the real allowlist or the service-role key.

An empty allowlist denies everyone. Being an organisation owner or organisation admin does not grant platform access. Unauthenticated visitors are sent to login; authenticated users outside the allowlist receive the normal not-found page.

After setting the variables, restart `npm run dev`, sign in with an allowlisted account, and open:

```text
http://localhost:3000/platform-admin
```

## Security boundary

1. The server page authenticates the current Supabase session.
2. It checks the separate platform email/UUID allowlist.
3. Only after that check does it create the server-only service-role client and run cross-organisation queries.
4. The service-role key is never imported by the client component or returned through a public API.
5. The route is dynamically rendered and marked `noindex`, `nofollow`, and `nocache`. It is not added to public navigation or the sitemap.

No SQL migration or new client-side RLS policy is required.

## Data sources and history rules

| Display | Source |
| --- | --- |
| Organisation name, current/stored plan, cycle, renewal/demo expiry | `organizations` |
| First member join date (fallback when the organisation row has no timestamp) | Earliest linked Supabase Auth/profile creation date |
| Team membership, role, profile display name | `profiles` |
| Email, account creation, last sign-in, confirmation | Supabase Auth Admin API |
| Warehouse name and free-text location | `warehouses` |
| Current-plan start, first payment, last payment | `audit_logs` billing events |

The effective plan uses the same expiry rules as the rest of the application. The current paid-plan start is the first successful payment in the latest uninterrupted run of that plan. Renewals do not reset it; a switch to another plan does.

Historical payment dates that do not exist in `audit_logs` remain **Not recorded**. The dashboard does not infer or fabricate missing subscription dates. Estimated MRR excludes expired plans and is explicitly labelled as a normalised estimate, not collected revenue.

Queries paginate through organisations, profiles, warehouses, billing events, and Auth accounts rather than silently stopping at the first 1,000 rows.

## CSV handling

Exports contain personal and business information and are generated only in the allowlisted administrator's browser. Store them securely and share them only with the authorised partner.

## Deleting an account or an organisation

Deleting from the platform admin **does** remove the rows from the database.
It is not a soft delete and nothing is left behind.

What goes, in this order:

| Step | What happens |
|---|---|
| 1 | The organisation's rows are removed: warehouses, products, stock movements, dispatches, dispatch line items, proof-of-delivery photos, vehicles and audit logs. |
| 2 | The rows that name the deleted person — a dispatch's driver, its creator, an audit log's actor, a stock movement's performer — are set to null. The history stays; it just no longer names somebody who has no account. |
| 3 | The account is deleted, which cascades to its profile row. |

Two details that are easy to get wrong, and were:

- **The order matters.** `dispatch_items` holds its product with `on delete
  restrict`, so the line items must go before the products. And the
  organisation row goes last, because deleting it cascades to everything
  still holding rows.
- **`product_stock` is a view, not a table.** It is a summary over
  `products` and `stock_movements`. Postgres refuses to write to a view, so
  it is not in the delete list — it goes on its own when the tables behind
  it are deleted.

The organisation is removed when the deleted account was its **last owner**.
If other people still belong to it, the organisation and its records stay,
because removing them would leave those people without a workspace.

### Deleting an organisation directly

The Organisations tab has a delete button on every row. It does not delete
the organisation straight away: it first works out **what would happen to
every person in it** and shows that, because the organisation row cascades to
their profile rows. Deleting it without that step would leave accounts that
can still sign in but have no profile, no organisation and no role.

The dialog lists each member and says which of the two things happens to
them:

- **Account deleted** — the account is removed along with the organisation.
- **Account kept** — the member is on the platform-admin allowlist, so
  deleting them would lock everybody out of the panel with no way back in
  (the allowlist is a list of addresses). They are detached from the
  organisation instead: their profile survives, with no organisation.

### Deleting the last owner removes the other members' accounts

The same cascade applies when an owner is deleted: their organisation goes
with them if they are the last owner, and that organisation's row takes the
other members' profile rows with it. So the accounts of everybody else in it
are removed too, rather than being left behind as orphans.

### Checking it against the real database

Two probes, both against the live database:

```bash
npm run probe:delete      # the account delete
npm run probe:org-delete   # the organisation delete, with three members
```

Each creates a throwaway organisation with a row in every table the delete
touches, runs the real delete, and confirms nothing is left. The
organisation probe also proves the platform administrator keeps their profile
and their account. They only ever touch the rows they created, and they
remove them afterwards.

`npm run probe:org-delete-fk` is the probe that established the cascade in
the first place: it deletes an organisation and shows the profile going with
it while the auth account stays.

The unit tests cover the decisions — which accounts go, which are kept, and
the order of the deletes:

```bash
npm run test:organisation-delete
```


## Revenue

The **Revenue** tab reports what the platform has actually been paid, and
where the money came from. It is read from the billing audit trail, which
is the only record of what was paid — there is no subscriptions table.

### What is in the tab

- **Revenue collected** — the total that actually arrived, in kobo, with
  the count of payments and of organisations that paid.
- **New subscriptions** — the first payment from an organisation. A later
  payment from the same organisation is a **renewal**, and a renewal that
  changes the plan is marked as a plan change as well.
- **Estimated MRR** — what the current plans would bring in each month,
  normalised across the billing cycles. This is **not** collected revenue,
  and the panel says so.
- **Subscriptions ended** — a subscription that stopped without renewing.
- **Revenue collected by month** — a column chart of the money that arrived
  in each month, with the new subscriptions and the renewals counted
  separately under each bar.
- **Revenue by plan** — a ring chart of the split between Standard, Pro and
  Max, with the payment count and the number of organisations for each.
- **Accounts and organisations by plan** — a bar chart of the head count on
  each plan, so it can be read against the revenue chart.
- **Payment report** — every payment: the organisation, the date, the plan,
  the cycle, the amount, whether it was a new subscription or a renewal,
  and the Paystack reference. It exports to CSV.

### Where the numbers come from

| Figure | Source |
| --- | --- |
| Revenue collected | `billing.payment_succeeded` rows in `audit_logs` |
| New subscription / renewal | The order of an organisation's payment rows |
| Estimated MRR | The current plan and cycle of each organisation |
| Subscriptions ended | `billing.subscription_ended` rows in `audit_logs` |
| Accounts and organisations | `profiles` and `organizations` |

### The amount of a payment

A payment row carries the plan and the cycle. The amount comes from the
recorded `amount` when the row has one, and from the price table when it
does not — the price table is what the checkout charges, so it is the truth
about what that plan cost rather than a guess. The report says which it
used for each payment: a row with no amount is marked *from the price
table*.

A payment whose amount does not match the price is **shown as it was
received** and flagged, not quietly corrected. A recorded amount of zero
is a real payment that collected nothing — a fully discounted voucher, for
instance — and is not replaced with the list price.

### Test transactions are not revenue

The checks that exercise the checkout write their rows into the same
billing trail, so the trail can hold transactions that were never real
money. A reference carrying the word `test` marks one of them. Those rows
are left out of every total and out of the charts, and the panel says how
many were left out and what they would have been worth.

When this was built there were two such rows in the live trail. They were
worth ₦70,000 between them, and a figure that included them would have
said ₦340,000 when the money that arrived was ₦270,000.

### The charts are plain SVG

There is no charting library. The panel is the only place that needs a
chart, so a dependency would weigh the whole bundle for one page; the
charts read the CSS variables the rest of the app uses, so they follow the
theme without a second palette; and the data is a handful of bars and
slices, which is not what the libraries are for.

### Checking it

```bash
npm run test:revenue     # the rules the report follows
```

The tests cover where the amount came from, what counts as a renewal, that
a payment disagreeing with the price is flagged rather than corrected, and
that a test transaction is left out of the totals and reported.
