#!/usr/bin/env node
/**
 * stranger.mjs — what a STRANGER (never signed in, no cookies, no localStorage) sees on the
 * phone-width surface, checked against a running instance.
 *
 * Four invariants, each load-bearing enough to block noema/phone-surface-tells-the-truth's close:
 *
 *   1. Home carries no seeded demo project. `state/project.tsx` used to seed an anonymous
 *      session's project list from a hardcoded mock (Dragon Game, Brand Identity, Music Video)
 *      — a real backend account got an empty placeholder instead, so a stranger alone saw the
 *      demo splash.
 *   2. Examples lists only rows that have actually fired — a real preview, never the
 *      "not generated yet" placeholder — and no two caption text boxes in a tile overlap.
 *   3. The Catalogue's display names are unique (two different flows truncated to the same
 *      base name must not read as one duplicated row).
 *   4. /pricing's page text never spells out the internal ledger unit ("impetus") — credits only.
 *
 * Drives the project's own Playwright (already a dependency for
 * src/platforms/web/app/walk/walk.ts) in a FRESH, unauthenticated context per check — no
 * storageState, no cookies. A stranger is exactly that: nobody this browser has ever seen.
 *
 * `node scripts/walk/stranger.mjs --base http://localhost:4000`
 *
 * Read-only. Never edits anything. Exits 0 silent-ish (one summary line) when every invariant
 * holds; exits 1 with one line per violation otherwise.
 */

import { chromium } from 'playwright';

function baseUrl() {
  const i = process.argv.indexOf('--base');
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : 'http://localhost:4000';
}

const BASE = baseUrl();
// Phone — the surface this goal is named for. A desktop-only overlap or a desktop-only seed
// splash is not what this check is for.
const VIEWPORT = { width: 390, height: 844 };

const QUIET_MS = 500;
const SETTLE_CAP_MS = 10_000;

/** Wait until the DOM stops changing, or give up — same idea as walk.ts's SETTLE_JS, lighter
 *  (no aria-busy probe, no scroller growth: this script only reads text/boxes, never shoots). */
async function settle(page) {
  await page
    .evaluate(`new Promise((resolve) => {
      let timer;
      const done = () => { observer.disconnect(); clearTimeout(hard); resolve(); };
      const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, ${QUIET_MS}); });
      const hard = setTimeout(done, ${SETTLE_CAP_MS});
      timer = setTimeout(done, ${QUIET_MS});
      observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
    })`)
    .catch(() => {});
}

const failures = [];
const fail = (clause, what) => failures.push(`[${clause}] ${what}`);

async function freshPage(browser) {
  // One context per check: a fresh context has no storageState, no cookies, no localStorage —
  // a true first-visit stranger, not a browser that remembers the previous check.
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  return { ctx, page };
}

async function goto(page, path) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.waitForLoadState('load').catch(() => {});
  await settle(page);
}

// ── 1. Home shows no seeded demo project ──────────────────────────────────────────────────
const SEEDED_DEMO_NAMES = ['Dragon Game', 'Brand Identity', 'Music Video'];

async function checkHome(browser) {
  const { ctx, page } = await freshPage(browser);
  try {
    await goto(page, '/app');
    const names = await page.locator('.dbproj-body b').allTextContents();
    for (const seeded of SEEDED_DEMO_NAMES) {
      if (names.includes(seeded)) {
        fail('home', `a fresh session's Home shows the seeded demo project "${seeded}"`);
      }
    }
  } finally {
    await ctx.close();
  }
}

// ── 2. Examples: only fired rows, no overlapping caption text ────────────────────────────
async function checkExamples(browser) {
  const { ctx, page } = await freshPage(browser);
  try {
    await goto(page, '/examples');

    // The unfired placeholder ("not generated yet") lives at .ft-media .empty. A stranger must
    // never see it — an unfinished row is not a thing to list, not a thing to label as pending.
    const unfinished = await page.locator('.feed-tile .ft-media .empty').count();
    if (unfinished > 0) {
      fail('examples', `${unfinished} row(s) render the "not generated yet" placeholder instead of a preview image`);
    }

    const tiles = page.locator('.feed-tile');
    const n = await tiles.count();
    for (let i = 0; i < n; i++) {
      const tile = tiles.nth(i);

      const media = tile.locator('.ft-media img, .ft-media video');
      if ((await media.count()) === 0) {
        fail('examples', `tile ${i} has no <img>/<video> preview at all`);
      } else if (!(await media.first().getAttribute('src'))) {
        fail('examples', `tile ${i}'s preview element has no src`);
      }

      // Every caption text span in the tile's foot (title / blurb / meta) must not visually
      // collide with another span in the SAME tile.
      const boxes = await tile.locator('.ft-foot span').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        }),
      );
      for (let a = 0; a < boxes.length; a++) {
        for (let b = a + 1; b < boxes.length; b++) {
          const A = boxes[a];
          const B = boxes[b];
          const overlaps = A.left < B.right && B.left < A.right && A.top < B.bottom && B.top < A.bottom;
          if (overlaps) fail('examples', `tile ${i}: caption text boxes ${a} and ${b} overlap`);
        }
      }
    }
  } finally {
    await ctx.close();
  }
}

// ── 3. Catalogue display names are unique ────────────────────────────────────────────────
async function checkCatalogue(browser) {
  const { ctx, page } = await freshPage(browser);
  try {
    await goto(page, '/catalog');
    await page.waitForSelector('.reg-row', { timeout: 20_000 }).catch(() => {});
    await settle(page);

    const names = await page.locator('.reg-row .nm').allTextContents();
    if (names.length === 0) {
      fail('catalogue', 'no rows loaded at all — the live catalogue may be unreachable');
    }
    const counts = new Map();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    for (const [name, count] of counts) {
      if (count > 1) fail('catalogue', `display name "${name}" appears ${count} times`);
    }
  } finally {
    await ctx.close();
  }
}

// ── 4. /pricing never spells out the internal ledger unit ────────────────────────────────
async function checkPricing(browser) {
  const { ctx, page } = await freshPage(browser);
  try {
    await goto(page, '/pricing');
    const text = await page.evaluate(() => document.body.innerText);
    if (/impetus/i.test(text)) fail('pricing', '/pricing speaks the internal ledger unit "impetus" instead of credits');
    if (!/credit/i.test(text)) fail('pricing', '/pricing never says "credits" at all');
  } finally {
    await ctx.close();
  }
}

async function main() {
  const browser = await chromium.launch();
  try {
    await checkHome(browser);
    await checkExamples(browser);
    await checkCatalogue(browser);
    await checkPricing(browser);
  } finally {
    await browser.close();
  }

  if (failures.length) {
    console.error(`stranger walk against ${BASE}: ${failures.length} violation(s)\n`);
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log(`stranger walk against ${BASE}: clean.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
