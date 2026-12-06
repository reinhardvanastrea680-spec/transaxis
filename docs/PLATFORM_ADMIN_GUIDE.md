# Transaxis Platform Admin Guide

## Purpose

The platform admin dashboard is a read-only business-monitoring view for the Transaxis founder and authorised partner. It brings organisations, registered accounts, subscriptions, and warehouse locations into one place.

It is separate from an organisation's normal Owner or Admin role. Organisation roles manage one customer's workspace. Platform admin access monitors every workspace and is granted only through a private server-side allowlist.

## Open the dashboard

1. Add the founder and partner's exact Supabase Auth sign-in emails to `PLATFORM_ADMIN_EMAILS`, separated by commas.
2. Optionally add their Supabase Auth UUIDs to `PLATFORM_ADMIN_USER_IDS`. Either an allowlisted email or UUID grants access.
3. Restart the local server after changing `.env.local`. For production, update the server-only Vercel variables only when a release is approved, then redeploy.
4. Sign in with an allowlisted account and open `/platform-admin`.

Example configuration format, using placeholders only:

```dotenv
PLATFORM_ADMIN_EMAILS=founder-login@example.com,partner-login@example.com
PLATFORM_ADMIN_USER_IDS=
```

An empty allowlist denies everyone. Signed-out visitors are redirected to login. Signed-in users outside the allowlist receive the normal not-found page.

## Overview tab

The overview answers the main business questions at a glance:

- **Organisations:** total registered workspaces and how many had their first member join in the last 30 days.
- **Registered accounts:** total Supabase Auth accounts and new accounts over the last 30 days.
- **Active paid plans:** organisations whose effective plan is Standard, Pro, or Max. It also shows active demos and Free-plan counts.
- **Estimated MRR:** current paid-plan prices normalised to monthly amounts. Quarterly and annual prices are divided by their billing periods. This is an estimate based on plan state, not proof of collected revenue.
- **Current plan distribution:** how many organisations are effectively on Free, Demo, Standard, Pro, or Max after expiry rules are applied.
- **Recent organisations and accounts:** the latest records, with shortcuts to the complete tables.

Refresh the page to fetch the latest records. The displayed update time uses Africa/Lagos time.

## Organisations tab

Each row summarises one customer workspace:

- Organisation name.
- Owner names and contact emails, when recorded.
- Current effective plan and whether a previous paid plan or demo has expired.
- First member join date.
- Current-plan start date.
- Renewal or expiry date.
- Team size.

Use the plan selector to show only one effective plan. Search matches organisation names, owner details, warehouse names, and warehouse locations.

Select a row or its arrow button to expand more detail:

- First successful paid subscription date.
- Most recent successful payment date.
- Billing cycle.
- Demo expiry.
- Every warehouse belonging to the organisation and its recorded location.

### How subscription dates are calculated

**First member joined** is the organisation's creation timestamp when one exists. Some production organisation rows predate that field, so the dashboard otherwise uses the earliest linked member's real account-creation date. The interface labels it as the first member join date rather than presenting it as a guaranteed organisation creation timestamp.

**Plan started** is the first successful payment in the latest uninterrupted run of the current paid plan. Renewing the same plan does not reset this date. Switching to another paid plan starts a new run. For an active demo, the first member join date is used. For Free, the latest recorded downgrade event is used when available.

**First paid subscription** is the earliest successful billing payment found for the organisation.

**Most recent payment** is the latest successful billing payment found for the organisation.

**Expires** is the paid plan's renewal/expiry timestamp or the demo's expiry timestamp. Free has no expiry date.

**Not recorded** means the required historical event does not exist. The dashboard never invents a subscription date.

## People tab

The People table lists every Supabase Auth account, including accounts that have not joined an organisation yet. It shows:

- Display name and email address.
- Organisation name, or **No organisation**.
- Current organisation role.
- Account-creation date.
- Last sign-in date and time.
- Email-confirmation status.

Search matches names, emails, organisations, and roles. This table is read-only; it cannot change roles, remove users, or reset credentials.

## Warehouses tab

The Warehouses table shows:

- Organisation name.
- Warehouse name.
- The free-text location entered in the product.
- Date the warehouse was added.

A blank location is shown as **Not provided**. Locations are displayed as entered; the dashboard does not geocode them or infer an address.

## Search, filters, and CSV exports

Search applies to the active tab. Changing tabs clears the search field. Organisation plan filters can be combined with search.

Each non-overview tab has an **Export CSV** button. The export contains the rows currently visible after search and plan filtering. Dates are exported in their stored ISO format for further analysis.

CSV files contain personal and business information. Store them securely and share them only with the authorised partner.

## Security and privacy

The dashboard uses this sequence on every request:

1. Authenticate the current Supabase session.
2. Check the separate platform email/UUID allowlist.
3. Only after approval, create the server-only service-role client.
4. Read the required cross-organisation records and return the dashboard.

The service-role key is never sent to the browser or exposed through a public chatbot/API. The route is dynamically rendered, marked noindex/nofollow/nocache, and omitted from public navigation and the sitemap. No customer records can be edited or deleted here.

## Data sources

- `organizations`: names, stored plans, billing cycles, demo dates, and renewal dates.
- `profiles`: organisation membership, roles, display names, and profile creation dates.
- Supabase Auth Admin API: emails, account creation, last sign-in, and confirmation status.
- `warehouses`: warehouse names, locations, and creation dates.
- `audit_logs`: successful payments and recorded downgrade events used for subscription history.

Queries paginate beyond the first 1,000 rows instead of silently truncating larger datasets.

## Troubleshooting

- **Redirected to login:** sign in with the founder or partner account.
- **Not-found page after login:** that account's email or UUID is not in the platform allowlist.
- **Configuration message:** the server needs its Supabase service-role configuration.
- **Missing subscription date:** the corresponding historical billing event is unavailable; it remains Not recorded by design.
- **Old information:** refresh the page to run the server queries again.

## Implementation reference

The route is `src/app/platform-admin/page.tsx`. Access rules are in `src/lib/platform-admin.ts`, data aggregation in `src/lib/platform-admin-data.ts`, and server queries in `src/lib/platform-admin-server.ts`. Technical setup notes are in `docs/PLATFORM_ADMIN.md`.
