// Criterion 5 + F1/F4: the HTML carries only the deterministic index commit date ("Index at <ISO> (<sha>)").
// assets/site.js fetches api/v1/meta.json (page-relative, via <body data-root>) and appends "· synced <rel> · built <rel>"
// and the staleness banner (36 h amber, 7 d red, measured from built_at: doc 11:347). No JS, or no usable meta.json:
// absolute commit date only, no banner, no console error.
import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { SUB, watch } from './helpers';

const H = 3600_000;
const D = 24 * H;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const META = SUB + 'api/v1/meta.json';
const BUILT = '2026-12-05T12:00:00Z';
const SYNCED = '2026-12-05T11:00:00Z'; // 1 h before the build
const ABSOLUTE = /^Index at \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \([0-9a-f]{7}\)$/;

const footer = (page: Page) => page.locator('footer [data-freshness]');
const banner = (page: Page) => page.locator('#freshness-banner');

/** Serves the real meta.json with built_at / index_synced_at overridden; records every meta.json request URL. */
async function serveMeta(page: Page, patch: Record<string, unknown>): Promise<string[]> {
  const seen: string[] = [];
  await page.route('**/api/v1/meta.json', async (route: Route) => {
    seen.push(route.request().url());
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), ...patch } });
  });
  return seen;
}
/** Opens `path` with "now" = BUILT + ageMs and meta.json built_at = BUILT. */
async function openAged(page: Page, ageMs: number, path = '') {
  const seen = await serveMeta(page, { built_at: BUILT, index_synced_at: SYNCED });
  await page.clock.setFixedTime(new Date(Date.parse(BUILT) + ageMs));
  await page.goto(SUB + path);
  return seen;
}

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('footer shows the absolute index commit date and short sha only; no build/sync time; no banner', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await expect(footer(page)).toHaveText(ABSOLUTE);
    await expect(footer(page).locator('time')).toHaveCount(1);
    await expect(banner(page)).toBeHidden();
  });
});

test('served meta.json (no interception): footer gains synced/built relative times from it', async ({ page }) => {
  const w = watch(page, SUB);
  const meta = await (await page.request.get(META)).json();
  await page.clock.setFixedTime(new Date(Date.parse(meta.built_at) + 2 * H));
  await page.goto(SUB);
  await expect(footer(page)).toContainText(/^Index at \S+ \([0-9a-f]{7}\) · synced .+ ago · built 2 h ago$/);
  await expect(footer(page).locator('time[datetime]')).toHaveCount(3);
  await expect(footer(page).locator('time').nth(1)).toHaveAttribute('datetime', meta.index_synced_at);
  await expect(footer(page).locator('time').nth(2)).toHaveAttribute('datetime', meta.built_at);
  await expect(banner(page)).toBeHidden();
  w.assertClean();
});

test('fresh build: exact footer text, absolute times kept in title, no banner; meta.json fetched page-relatively', async ({ page }) => {
  const w = watch(page, SUB);
  const seen = await openAged(page, 2 * H, 'crates/hal.html');
  await expect(footer(page)).toHaveText(/^Index at \S+ \([0-9a-f]{7}\) · synced 3 h ago · built 2 h ago$/);
  await expect(footer(page).locator('time').nth(1)).toHaveAttribute('title', SYNCED);
  await expect(footer(page).locator('time').nth(2)).toHaveAttribute('title', BUILT);
  await expect(banner(page)).toBeHidden();
  expect(seen).toEqual([META]); // ../api/v1/meta.json from crates/hal.html resolves inside the subpath
  w.assertClean();
});

for (const [label, age, level] of [
  ['35 h 59 min: below the threshold', 36 * H - 60_000, null],
  ['36 h: amber', 36 * H, 'amber'],
  ['40 h: amber (criterion 5)', 40 * H, 'amber'],
  ['6 d 23 h: still amber', 7 * D - H, 'amber'],
  ['7 d: red', 7 * D, 'red'],
  ['8 d: red (criterion 5)', 8 * D, 'red'],
] as const) {
  test(`banner at ${label}`, async ({ page }) => {
    const w = watch(page, SUB);
    await openAged(page, age, 'crates/hal.html');
    await expect(footer(page)).toContainText(' · built ');
    if (level === null) await expect(banner(page)).toBeHidden();
    else {
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toHaveAttribute('data-level', level);
      await expect(banner(page)).toContainText(/last rebuilt \d+ (h|d) ago/);
      if (level === 'red') await expect(banner(page)).toContainText('stale');
    }
    w.assertClean();
  });
}

test('banner reference is built_at, not index_synced_at: old sync + fresh build -> no banner', async ({ page }) => {
  await serveMeta(page, { built_at: BUILT, index_synced_at: '2026-11-01T00:00:00Z' });
  await page.clock.setFixedTime(new Date(Date.parse(BUILT) + H));
  await page.goto(SUB);
  await expect(footer(page)).toHaveText(/ · synced 35 d ago · built 1 h ago$/);
  await expect(banner(page)).toBeHidden();
});

// Failure paths: no banner, the absolute footer is untouched, no page error, no console error from the script.
for (const [label, handler, expected404] of [
  ['HTTP 404', (r: Route) => r.fulfill({ status: 404, body: 'nope' }), true],
  ['network error', (r: Route) => r.abort('failed'), true],
  ['invalid JSON', (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: '{not json' }), false],
  ['JSON null', (r: Route) => r.fulfill({ status: 200, json: null }), false],
  ['bad timestamps', (r: Route) => r.fulfill({ status: 200, json: { built_at: '2020-01-01', index_synced_at: 42 } }), false],
] as const) {
  test(`meta.json failure (${label}): no banner, absolute footer kept, clean console`, async ({ page }) => {
    const w = watch(page, SUB, expected404 ? [META] : []);
    let hits = 0;
    await page.route('**/api/v1/meta.json', (r) => { hits++; return handler(r); });
    await page.clock.setFixedTime(new Date('2030-01-01T00:00:00Z')); // would be "red" with any real built_at
    await page.goto(SUB);
    await expect.poll(() => hits).toBe(1);
    await page.waitForLoadState('networkidle');
    await expect(footer(page)).toHaveText(ABSOLUTE);
    await expect(banner(page)).toBeHidden();
    w.assertClean();
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const [label, age] of [['amber', 40 * H], ['red', 8 * D]] as const) {
    test(`axe: ${label} banner, ${theme} theme`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('alire-theme', t), theme);
      await openAged(page, age);
      await expect(banner(page)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const res = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = res.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(' ;; ')}`);
      expect(summary, summary.join('\n')).toEqual([]);
    });
  }
}
