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

The old `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_SUPABASE_URL` still
work as a fallback, so an existing deployment keeps running. On Vercel the
move is already complete: the server-only names are set for production,
preview and development, and the two public names have been removed — so the
key cannot be inlined into a browser bundle again, even by accident.

The `SUPABASE_ANON_KEY` fallback in `src/lib/supabase/keys.ts` reads the
public name only as a last resort, and no client-reachable module can reach
that file, so the fallback cannot leak.

## Cloudflare Turnstile

1. Create a widget at <https://dash.cloudflare.com/?to=/:account/turnstile>
   (Managed, free).
2. Add the hostnames the widget appears on: `transaxis.com.ng`, plus
   `localhost` for local development.
3. Put the site key in `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the secret key in
   `TURNSTILE_SECRET_KEY`.

### Doing it in one step

Steps 1 to 3 are a dozen clicks and, worse, leave the two keys in two
different places. A script does it in one:

```bash
CLOUDFLARE_API_TOKEN=... node scripts/setup-turnstile.mjs --apply
```

It finds the account from the token, creates the widget with the right
hostnames, reads the secret key back, sets all four variables on Vercel for
production, preview and development, and updates the local `.env.local`.
Without `--apply` it only reports what it would do. Run it twice and it
reuses the widget rather than making a second one.

The API token is a **custom** token — not one of Cloudflare's presets — with
`Turnstile Sites Write` and `Account Settings Read`, scoped to this account
only. Create one at <https://dash.cloudflare.com/profile/api-tokens>. It is
account-level and only used by that script — revoke it once the widget
exists.

The token is verified on the server against Cloudflare before an auth request
does any work. The action is checked as well, so a token solved on the sign-up
widget cannot be replayed against the sign-in endpoint.

### The captcha is always visible

The widget is in **non-interactive** mode, not managed.

Managed mode decides on its own whether a visitor needs to do anything, and
for most of them it decides they do not — so the widget clears itself and
nobody ever sees a check. The complaint that followed was that the captcha
"did not appear".

Non-interactive always shows the widget and always runs the challenge. The
visitor sees the verification happening, and there is nothing to click: no
image puzzles, no friction. The token is still verified on the server before
any authentication request does any work.

The form also carries a line of text above the widget. An unexplained grey
box reads as a broken control rather than a check that is being made.

### The cookie banner was covering the captcha

The widget was rendering correctly all along — it was simply **hidden behind
the cookie banner**.

The banner is a fixed bar at the bottom of the viewport, so it sits on top of
whatever is there. The captcha is the last thing before the submit button,
so it lands exactly where the banner is. Measured on a 1366x560 window — a
laptop with the developer tools open, which is an ordinary size:

| window | captcha under the banner |
| --- | --- |
| 1280 x 900 | 0 px |
| 1280 x 700 | 43 px |
| 1280 x 620 | 71 px (the whole widget) |
| 1366 x 560 | 26 px |

A visitor saw an empty space where the check should have been, and concluded
there was no captcha. The console errors they pasted came from **inside
Cloudflare's own challenge frame** — the WebGPU warnings and the font
warning are Cloudflare's code running in a sandboxed iframe, not ours. The
app never calls `navigator.gpu` at all.

Three things now stop it happening, and all three are needed:

1. **The banner's height is measured and published.** `cookie-consent.tsx`
   measures itself with a `ResizeObserver` and writes the height to
   `--consent-banner-h`. The body is padded by that much, so the page has
   room to scroll the form clear. It is measured rather than guessed because
   the banner is 138 px tall on a wide screen and 270 px on a phone, where
   its buttons stack.

2. **The page centres against the space the banner leaves.** `.page-height`
   subtracts the banner's height from the viewport, and `.page-centre` uses
   `margin: auto` rather than `align-items: center` — the latter spills the
   overflow off **both** ends of a flex container, so the top of the page
   and the bottom of the card both go missing.

3. **The widget brings itself into view.** `useClearOfBottomOverlay`
   measures whether anything is actually under the widget and scrolls if it
   is. It clears the **submit button** too, not just the captcha: a captcha
   the visitor can see but a button they cannot press is still a broken
   form.

Verified in a real browser at 1920x1080, 1366x560, 1280x900, 1280x700,
1280x620, 768x1024 and 390x844 — captcha overlap 0 px and submit overlap
0 px at every one.

`npm run test:captcha-visibility` checks the arrangement in the source, so
the three parts cannot be quietly undone.

### "Unable to connect to website" on 127.0.0.1

That is Cloudflare rejecting the **hostname**, not a fault in the app: the
widget only runs on the hostnames listed against it in the Cloudflare
dashboard. The widget has `localhost`, `transaxis.com.ng` and
`www.transaxis.com.ng` — so `http://localhost:3000` works and
`http://127.0.0.1:3000` does not.

Use `localhost` locally. Adding `127.0.0.1` means editing the widget in the
Cloudflare dashboard (Turnstile → the widget → Hostname management), and it
needs an API token.

### The captcha is checked before the rate limit

The order matters. If the limiter spent its budget first, a bot that could
not solve the challenge would still use up the allowance, and every real
user behind the same address would be locked out. Solving the challenge is
the proof that a request is worth counting.

A consequence for testing: a request without a captcha token is refused by
the captcha and never reaches the limiter, so the limiter cannot be tested
without a valid token.

Without a secret key, no captcha is required in development but sign-in and
sign-up are refused in production — that is deliberate. A missing captcha in
production must fail loudly rather than silently removing the protection. Set
`TURNSTILE_REQUIRED=false` to run production without one (not recommended).

`TURNSTILE_ALLOWED_HOSTNAMES` optionally restricts which hostnames a
challenge may have been solved on. Empty means any hostname is accepted.

### The Content-Security-Policy has to allow Cloudflare

The app sends a strict CSP, and the captcha is a script from Cloudflare that
renders itself in an iframe and calls back to Cloudflare. The policy has to
name `https://challenges.cloudflare.com` in three directives, or the browser
refuses the widget:

| Directive | Why |
| --- | --- |
| `script-src` | the widget's own script |
| `frame-src` | the iframe it renders into |
| `connect-src` | the calls it makes back to Cloudflare |

Missing any one of them is silent: the page still loads, the form still
works, and the captcha simply never appears. The server then refuses every
sign-in and sign-up for want of a token nobody was shown. `next.config.ts`
names Cloudflare in all three, and a test asserts it stays that way.

## One-time code for account creation

Account creation no longer asks for a password. The user enters their email,
gets a code, and types it back. The code proves the address belongs
to the person asking, so there is no password to phish, reuse, or leak from a
breach elsewhere.

For the email to show the code, the Supabase template must carry `{{ .Token }}`.
Both templates in this repo now do:

```bash
npm run email:templates          # regenerate supabase/templates/
npm run email:configure -- --templates-only   # push it to Supabase
```

The second command needs a Supabase personal access token (`sbp_…`), which is
account-level and only used by that script. See `docs/AUTH.md`.

To confirm what Supabase actually stored, without trusting the push:

```bash
npm run email:verify
```

It reads the templates back through the Management API and checks that the
two that must carry the code do carry it, and that every template still
carries its link.

**Both templates need it, not just one.** Supabase picks the template by the
state of the address: an address that has already confirmed its email gets the
"Magic link or OTP" template, while a new or unconfirmed address gets the
"Confirm sign up" template — because the sign-in call also creates the
account. Account creation therefore lands on the confirmation template, so a
code in only the sign-in one would leave new signups with a link and no code.
Both templates keep `{{ .ConfirmationURL }}` as well, so a user who clicks the
link still signs in.

The code length is a project setting, not a constant — this project issues an
eight-digit code, and Supabase allows six to ten. The server accepts that
whole range and the form allows ten digits, so the two cannot disagree about
the width.

## Before deploying

```bash
npm run check:deploy
```

It checks that every variable the hardened auth needs is present, that the
public Supabase names are gone, and it warns when a Cloudflare test key is
still in place. It changes nothing.

This check exists for one specific failure: **the app refuses every sign-in
and sign-up in production when the captcha is not configured.** That is the
correct behaviour — a missing captcha must fail loudly rather than silently
removing the protection — but a deployment without the Cloudflare keys locks
every user out of the app. Set `TURNSTILE_REQUIRED=false` to run production
without a captcha (not recommended, and the check will still pass because the
variable is then explicit).

Two more checks cover the same ground:

```bash
npm run test:turnstile       # exercises the captcha against Cloudflare
npm run test:captcha-visibility   # the captcha cannot be hidden again
npm run build && npm run scan:bundles   # proves the key is not in a browser bundle
```

And one drives the whole account-creation flow against a running server —
both the code and the emailed link, plus the captcha gate:

```bash
npm run test:auth-flow
```

It starts its own server, runs the checks, and deletes the accounts it
created. It needs working Supabase credentials, so it is not in the fast test
chain.

And one checks the live pages signed in, which is the check that would have
caught the staff-page crash:

```bash
npm run verify:pages
```

> **These are shell commands.** Run them in a terminal — PowerShell, Command
> Prompt or Git Bash — not in the browser's developer console. The console
> expects JavaScript, so a shell command pasted into it fails with
> `SyntaxError: Unexpected identifier 'POST'`.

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

The captcha is checked **before** a budget is spent. A budget spent on a
request that was going to be refused anyway is a budget an attacker can burn
for free: a bot that cannot solve the challenge would still use up the
allowance, and every real user behind the same address would be locked out.
Solving the challenge is the proof that the request is worth counting.

The code-verification route is captcha-gated for the same reason it matters
most there: that is where a one-time code would be brute-forced.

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

Fifteen checks covering the limiter's behaviour, the Turnstile rules, and the
structural guarantees: no source file references the public anon key, no
browser Supabase client exists, every auth route rate limits, the browser only
ever calls our own routes, the code length the form accepts matches the one
the server accepts, every template that can carry the code does, and the
Content-Security-Policy allows the captcha to load.

There is also a test for the Turnstile verification itself, which calls
Cloudflare with their published test keys:

```bash
npm run test:turnstile
```

And a scan of the built output, which is what proves the key is not in a
browser bundle:

```bash
npm run build && npm run scan:bundles
```

The scan reports the anon key absent from every client file and present in
the server files, where it belongs.
