# Authentication hardening

How sign-in, account creation and session handling work now, and what has to
be configured for each piece to work.

## What changed

The Supabase anon key used to be a `NEXT_PUBLIC_` variable. Next.js inlines
those into every client bundle at build time, so the key shipped to every
visitor whether they needed it or not.

The browser no longer talks to Supabase at all. Every operation that used to
run in the browser now runs on the server:

| Before (in the browser) | Now (on the server) |
| --- | --- |
| `supabase.auth.signInWithPassword` | `POST /api/auth/signin` |
| `supabase.auth.signUp` | `POST /api/auth/otp` then `POST /api/auth/verify-otp` |
| `supabase.auth.getUser` | `GET /api/auth/session` |
| `supabase.auth.signOut` | `POST /api/auth/signout` |
| `supabase.auth.setSession` (recovery link) | `POST /api/auth/recover` |
| `supabase.storage.upload` (delivery photo) | `POST /api/pods/upload` |

Two things follow from that:

- The key stays on the server, so `src/lib/supabase/keys.ts` reads a
  server-only variable and carries an `import "server-only"` guard. If a client
  component ever imports it, the build fails rather than leaking the key.
- The session cookie can be `HttpOnly`, because no script needs to read it.
  An injected script can no longer steal the session.

## Environment

```bash
# Supabase — server-only. The anon key is no longer a NEXT_PUBLIC_ variable.
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=your-anon-key

# Cloudflare Turnstile — the captcha on sign-in and sign-up.
NEXT_PUBLIC_TURNSTILE_SITE_KEY=0x...      # public, safe in the browser
TURNSTILE_SECRET_KEY=0x...                # server-only
```

The old `NEXT_PUBLIC_SUPABASE_ANON_KEY` still works as a fallback, so an
existing deployment keeps running. To finish the move: set `SUPABASE_ANON_KEY`
on Vercel, then delete `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## Cloudflare Turnstile

1. Create a widget at <https://dash.cloudflare.com/?to=/:account/turnstile>
   (Managed, free).
2. Add the hostnames the widget appears on: `transaxis.com.ng`, plus
   `localhost` for local development.
3. Put the site key in `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the secret key in
   `TURNSTILE_SECRET_KEY`.

The token is verified on the server against Cloudflare before an auth request
does any work. The action is checked as well, so a token solved on the sign-up
widget cannot be replayed against the sign-in endpoint.

Without a secret key, no captcha is required in development but sign-in and
sign-up are refused in production — that is deliberate. A missing captcha in
production must fail loudly rather than silently removing the protection. Set
`TURNSTILE_REQUIRED=false` to run production without one (not recommended).

`TURNSTILE_ALLOWED_HOSTNAMES` optionally restricts which hostnames a
challenge may have been solved on. Empty means any hostname is accepted.

## One-time code for account creation

Account creation no longer asks for a password. The user enters their email,
gets a six-digit code, and types it back. The code proves the address belongs
to the person asking, so there is no password to phish, reuse, or leak from a
breach elsewhere.

For the email to show the code, the Supabase "Magic link" template must carry
`{{ .Token }}`. The template in this repo now does:

```bash
npm run email:templates          # regenerate supabase/templates/
npm run email:configure -- --templates-only   # push it to Supabase
```

The second command needs a Supabase personal access token (`sbp_…`), which is
account-level and only used by that script. See `docs/AUTH.md`.

## Rate limiting

`src/lib/rate-limit.ts` holds the budgets. They are per-process, so on Vercel
each instance keeps its own counters. That is enough to blunt credential
stuffing and OTP hammering from a single source; Turnstile is the layer that
works across instances, because the challenge must be solved before the request
reaches the limiter at all.

| Surface | Per IP | Per account |
| --- | --- | --- |
| Sign-in | 20 / 15 min | 8 failures / 15 min |
| Code request | 6 / hour | 3 / hour |
| Code verification | 30 / 15 min | 10 / 15 min |
| Link recovery | 10 / hour | — |

The sign-in account budget counts **failures only**, so a legitimate user who
mistypes their password a few times is not locked out by their own typos,
while a credential-stuffing run still burns through the budget quickly. A
successful sign-in clears it.

Failed sign-in returns "Incorrect email or password." whether or not the
address exists. Telling the difference would turn the form into an
account-enumeration oracle.

## Tests

```bash
npm run test:auth-hardening
```

Twelve checks covering the limiter's behaviour, the Turnstile rules, and the
structural guarantees: no source file references the public anon key, no
browser Supabase client exists, every auth route rate limits, and the browser
only ever calls our own routes.
