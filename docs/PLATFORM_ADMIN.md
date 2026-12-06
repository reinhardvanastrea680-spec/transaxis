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
