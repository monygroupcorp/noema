#!/usr/bin/env node
// =============================================================================
// first-image — the one-tap-first-image walk.
// =============================================================================
//
// A new visitor on a phone, landing page to a first image, taps only: "Get
// started" -> "Enter anonymously" -> "+ Start" -> send a prompt -> "GO". Runs
// against a live fake-mode bot (scripts/run-fake.sh, SERVE_WEB_APP=1) with a
// real headless phone-sized browser — this is a UI walk, not an API probe.
//
//   node scripts/walk/first-image.mjs --base http://localhost:4000
//
// Three checks, each a hard assertion (non-zero exit + a specific message on
// failure):
//   1. landing -> sign up -> prompt -> image, in TAP_BUDGET taps or fewer.
//   2. nothing on that path ever shows `<lora:`, `string · uri`, `impetus`, or
//      a raw internal flow/modus id (e.g. `modus.dalle-iii`).
//   3. the landing page's first phone screen has no empty band taller than
//      EMPTY_BAND_MAX_PCT of the viewport.
//
// Needs a running fake-mode bot with the web app served on the same origin
// (SERVE_WEB_APP=1) AND a configured OPENROUTER_API_KEY — the concierge the
// "+Start" path reaches is the real tool-use agent (colloquiaRouter.ts: "the
// read-only ConciergeAgent", MONEY CODE); there is deliberately no fake/stub
// mode for it (colloquiaRouter.ts's `runConcierge` override is test-injection
// only — "production ALWAYS runs the real loop"). A turn costs real (small)
// OpenRouter tokens; DEV_FAKE_POD only simulates the GPU pod the run after it
// dispatches to.
// =============================================================================

import { chromium } from 'playwright';

const TAP_BUDGET = 5;
const EMPTY_BAND_MAX_PCT = 40;
const VIEWPORT = { width: 390, height: 844 };
const PROMPT_TEXT = 'a small orange cat wearing a tiny astronaut helmet, studio lit';

const BANNED_LITERAL = ['<lora:', 'string · uri', 'impetus'];
// Internal flow/modus ids leak as e.g. `modus.dalle-iii` (src/crystal/seeds/modi.ts) or a
// SCREAMING_SNAKE constant name — never the flow's human `nomen`.
const BANNED_PATTERNS = [
  { name: 'internal flow id (modus.*)', re: /\bmodus\.[a-z0-9][a-z0-9_-]*\b/i },
  { name: 'internal flow id (MODUS_*)', re: /\bMODUS_[A-Z0-9_]+\b/ },
];

function parseArgs(argv) {
  const out = { base: 'http://localhost:4000' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') out.base = argv[++i];
    else if (argv[i] === '--headed') out.headed = true;
  }
  return out;
}

class WalkFailure extends Error {}

function scanForJargon(text, where) {
  const hits = [];
  for (const needle of BANNED_LITERAL) {
    if (text.includes(needle)) hits.push(`literal "${needle}"`);
  }
  for (const { name, re } of BANNED_PATTERNS) {
    const m = text.match(re);
    if (m) hits.push(`${name} ("${m[0]}")`);
  }
  if (hits.length > 0) {
    throw new WalkFailure(`jargon leak on ${where}: ${hits.join(', ')}`);
  }
}

async function scanPage(page, where) {
  const text = await page.evaluate(() => document.body.innerText + ' ' + document.body.innerHTML);
  scanForJargon(text, where);
}

// The largest vertical band of the first screen with no visible, content-bearing element in
// it. Walks every element, keeps only "leaf-ish" ones (a replaced element, or one with its own
// non-whitespace text) that are actually visible, and finds the biggest uncovered gap between
// 0 and viewportHeight. A wrapping <div> that merely spans the gap for layout purposes is not
// "content" and must not hide an empty band behind it.
async function measureEmptyBand(page) {
  return page.evaluate((viewportHeight) => {
    const REPLACED = new Set(['IMG', 'SVG', 'VIDEO', 'CANVAS', 'INPUT']);
    const intervals = [];
    for (const el of document.querySelectorAll('body *')) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) continue;
      const hasOwnText = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && n.textContent.trim().length > 0,
      );
      if (!REPLACED.has(el.tagName) && !hasOwnText) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.bottom <= 0 || r.top >= viewportHeight) continue;
      intervals.push([Math.max(0, r.top), Math.min(viewportHeight, r.bottom)]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [s, e] of intervals) {
      const last = merged[merged.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else merged.push([s, e]);
    }
    let maxGap = 0;
    let cursor = 0;
    for (const [s, e] of merged) {
      maxGap = Math.max(maxGap, s - cursor);
      cursor = Math.max(cursor, e);
    }
    maxGap = Math.max(maxGap, viewportHeight - cursor);
    return { maxGapPx: maxGap, viewportHeight };
  }, VIEWPORT.height);
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const browser = await chromium.launch({ headless: !args.headed });
  const context = await browser.newContext({
    viewport: VIEWPORT,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  let taps = 0;

  try {
    // ── Landing: load + measure the empty band on the first screen, before any tap. ──────
    await page.goto(args.base, { waitUntil: 'networkidle' });
    await scanPage(page, 'landing');

    const band = await measureEmptyBand(page);
    const bandPct = (band.maxGapPx / band.viewportHeight) * 100;
    console.log(`[walk] landing empty band: ${band.maxGapPx.toFixed(0)}px of ${band.viewportHeight}px (${bandPct.toFixed(1)}%)`);
    if (bandPct > EMPTY_BAND_MAX_PCT) {
      throw new WalkFailure(
        `landing's first screen has a ${bandPct.toFixed(1)}% empty band (max ${EMPTY_BAND_MAX_PCT}%): ${band.maxGapPx.toFixed(0)}px of ${band.viewportHeight}px`,
      );
    }

    // ── Tap 1: "Get started" -> /onboard ───────────────────────────────────────────────
    await page.getByRole('link', { name: /get started/i }).first().click();
    taps++;
    await page.waitForURL(/\/onboard/, { timeout: 15_000 });
    await scanPage(page, 'onboard');

    // ── Tap 2: "Enter anonymously" -> /app ─────────────────────────────────────────────
    await page.getByRole('button', { name: /enter anonymously/i }).click();
    taps++;
    await page.waitForURL(/\/app/, { timeout: 15_000 });
    await scanPage(page, 'dashboard');

    // ── Tap 3: the topbar "+ Start" pill -> /chat ──────────────────────────────────────
    await page.locator('.pc-start').click();
    taps++;
    await page.waitForURL(/\/chat/, { timeout: 15_000 });
    await scanPage(page, 'chat (empty)');

    // ── Tap 4: type the prompt + send ──────────────────────────────────────────────────
    const composer = page.locator('textarea[placeholder="Describe what you want to make…"]');
    await composer.waitFor({ state: 'visible', timeout: 15_000 });
    await composer.fill(PROMPT_TEXT);
    await page.locator('button.send').click();
    taps++;

    // The concierge turn is a real OpenRouter call — give it real latency room.
    const proposal = page.locator('.proposal-card').first();
    await proposal.waitFor({ state: 'visible', timeout: 60_000 });
    await scanPage(page, 'concierge proposal');

    // ── Tap 5: GO — dispatches the run ─────────────────────────────────────────────────
    await proposal.locator('.pc-go').click();
    taps++;

    if (taps > TAP_BUDGET) {
      throw new WalkFailure(`landing -> first image took ${taps} taps, over the ${TAP_BUDGET}-tap budget`);
    }

    // ── Wait for the image. DEV_FAKE_POD simulates the pod lifecycle, not instantly. ───
    const image = proposal.locator('.pc-run img.rimg-clickable');
    await image.waitFor({ state: 'visible', timeout: 120_000 });
    const src = await image.getAttribute('src');
    if (!src) throw new WalkFailure('image element appeared with no src');
    await scanPage(page, 'image shown');

    console.log(`[walk] first-image walk: ${taps} taps, landing -> image. OK.`);
    await browser.close();
    process.exit(0);
  } catch (err) {
    console.error(`[walk] FAILED after ${taps} tap(s): ${err instanceof Error ? err.message : String(err)}`);
    try {
      await page.screenshot({ path: 'walk-runs/first-image-failure.png' }).catch(() => {});
    } catch { /* best-effort only */ }
    await browser.close();
    process.exit(1);
  }
}

run();
