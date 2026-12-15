import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * The sign-in and sign-up pages must not have their captcha hidden.
 *
 * The captcha is the last thing before the submit button, so it sits at the
 * bottom of the card. The cookie banner is a fixed overlay at the bottom of
 * the viewport, so it lands exactly on top of it. A visitor saw an empty
 * space where the check should have been, and concluded the site had no
 * captcha at all.
 *
 * These checks are on the source, because the overlap is a layout fact that
 * only a browser can measure — but the arrangement that causes it can be
 * read.
 */

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${(error as Error).message}`);
  }
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

/** Every source file, so a check cannot be fooled by one directory. */
function sourceFiles(root = "src"): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    if (statSync(path).isDirectory()) {
      out.push(...sourceFiles(path));
    } else if (/\.(ts|tsx|css)$/.test(entry)) {
      out.push(path);
    }
  }
  return out;
}

const consent = read("src/components/cookie-consent.tsx");
const globals = read("src/app/globals.css");

test("the cookie banner is still a fixed overlay", () => {
  // The fix is to make ROOM for it, not to stop it being an overlay. This
  // check pins that, so a future change cannot quietly reintroduce the
  // problem by making the banner static.
  assert.match(consent, /fixed/);
  assert.match(consent, /bottom-0/);
});

test("the banner's height is measured and published", () => {
  // The height has to be measured: the banner stacks its buttons on a narrow
  // screen and lays them out in a row on a wide one, so a fixed guess is
  // wrong on one of them.
  assert.match(consent, /ResizeObserver/);
  assert.match(consent, /--consent-banner-h/);
  assert.match(consent, /getBoundingClientRect/);
});

test("the page reserves room for the banner", () => {
  assert.match(
    globals,
    /padding-bottom:\s*var\(--consent-banner-h/,
    "the body does not make room for the banner",
  );
});

test("the reserved space is released when the banner goes", () => {
  // The property is removed when the banner unmounts, so the padding must
  // fall back to nothing.
  assert.match(globals, /var\(--consent-banner-h,\s*0px\)/);
  assert.match(consent, /removeProperty\("--consent-banner-h"\)/);
});

test("the captcha is labelled, so it does not read as an empty box", () => {
  const form = read("src/app/login/login-form.tsx");
  assert.match(form, /Checking that you are human/);
  assert.match(form, /CaptchaLabel/);
});

test("the widget is drawn with an explicit appearance and execution", () => {
  // Without these, the widget can be hidden until the challenge starts, and
  // a challenge that has not started produces no token — so the form fails
  // with a captcha error and the page looks broken.
  const turnstile = read("src/components/turnstile.tsx");
  assert.match(turnstile, /appearance:\s*"always"/);
  assert.match(turnstile, /execution:\s*"render"/);
});

test("the widget's container has room for it", () => {
  // Turnstile's widget is 65px tall. A container with no height collapses
  // to nothing.
  const turnstile = read("src/components/turnstile.tsx");
  assert.match(turnstile, /min-h-\[65px\]/);
});

test("each widget on the page is told apart from the others", () => {
  // The sign-up flow has two widgets with the same action. Without an
  // identity the effect does not re-run when the step changes, and the
  // second widget is never drawn.
  const form = read("src/app/login/login-form.tsx");
  const ids = [...form.matchAll(/<Turnstile[\s\S]{0,120}?id="([^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.equal(ids.length, 3, "expected three widgets on the sign-in page");
  assert.equal(new Set(ids).size, 3, "the widgets share an id");
});

test("the widget is brought clear of a fixed overlay", () => {
  // The cookie banner is a fixed bar at the bottom of the viewport and the
  // captcha is the last thing before the submit button, so on a short
  // screen the banner lands on top of the captcha. The widget is there and
  // working; it is hidden. The page has to bring it into view by itself —
  // a visitor cannot be expected to know to scroll to find it.
  const hook = read("src/lib/use-clear-of-bottom-overlay.ts");
  assert.match(hook, /bottomOverlayHeight/);
  assert.match(hook, /scrollBy/);
  assert.match(hook, /position !== "fixed"/);
  assert.match(hook, /window\.scrollY > 8/);
  // The submit button has to clear too — a captcha the visitor can see
  // but a button they cannot press is still a broken form.
  assert.match(hook, /button\[type="submit"\]/);

  // The hook has to be used by the widget itself, or it is dead code.
  const turnstile = read("src/components/turnstile.tsx");
  assert.match(turnstile, /useClearOfBottomOverlay/);
});

test("the page reserves room for the banner AND centres against what is left", () => {
  // Two halves. The padding gives the page room to scroll; the centring
  // has to measure against the space the banner leaves, or the content is
  // centred in the viewport and its bottom edge — the captcha — lands under
  // the banner.
  assert.match(globals, /--consent-banner-h/);
  assert.match(globals, /\.page-height\s*\{[\s\S]{0,200}consent-banner-h/);
  assert.match(globals, /\.page-centre/);

  // `align-items: center` spills off both ends when the content is taller
  // than the container. `margin: auto` does not.
  assert.match(globals, /\.page-centre > \*\s*\{[\s\S]{0,120}margin-block:\s*auto/);

  const form = read("src/app/login/login-form.tsx");
  assert.match(form, /page-height page-centre/);
});

test("a short window tightens the space above the form", () => {
  // A laptop with the developer tools open is wide and short — 1366x560 is
  // ordinary. The space above the form is what has to give, because the
  // captcha is below the fold without it. A WIDTH breakpoint cannot do
  // this: the problem is the height.
  assert.match(globals, /@media \(max-height:/);
  assert.match(globals, /\.page-tight/);

  const form = read("src/app/login/login-form.tsx");
  assert.match(form, /page-tight/);
});

test("no other bottom-anchored overlay could cover a form control", () => {
  // The same bug in another place would be the same bug. A modal covers the
  // whole screen on purpose, and the chat button sits in a corner, but
  // anything anchored to the BOTTOM of the viewport can land on top of the
  // captcha — which is the last thing before the submit button.
  const overlays: string[] = [];
  for (const file of sourceFiles()) {
    const src = read(file);
    for (const m of src.matchAll(/className="[^"]*fixed[^"]*"/g)) {
      const classes = m[0];
      const bottomAnchored = /\bbottom-(0|1|2|3|4|5|6)\b/.test(classes);
      const highZ = /z-\[?[3-9]\d/.test(classes);
      // A corner button does not cover a centred form, but a banner that
      // spans the width does.
      const spansWidth = !/\bright-\d|\bleft-\d/.test(classes);
      if (bottomAnchored && highZ && spansWidth) {
        overlays.push(`${file}: ${classes.slice(0, 90)}`);
      }
    }
  }
  assert.deepEqual(
    overlays.filter((o) => !o.includes("cookie-consent")),
    [],
    "another bottom-anchored overlay could cover a form control",
  );
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} captcha visibility test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} captcha visibility tests`);
