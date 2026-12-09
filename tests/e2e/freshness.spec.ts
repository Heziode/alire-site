// Criterion 5 + doc 11:235 + D15 (D-J45): /status.html carries the ABSOLUTE build and index sync times in its "This build"
// section (<section data-freshness>, each in <time datetime data-volatile>); that is what a no-JS reader sees. assets/site.js
// rewrites both to relative text (absolute kept in title) and shows the staleness banner (36 h amber, 7 d red) measured from the
// built time in the page (doc 11:347). No fetch is involved. Every other page has neither: its footer is a static link to the
// status page, and it shows no staleness banner however old the build (the pending page keeps its own input-age banner).
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, watch } from './helpers';

const H = 3600_000;
const D = 24 * H;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const META = SUB + 'api/v1/meta.json';
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
const STATUS = 'status.html';

const build = (page: Page) => page.locator('section[data-freshness]');
const builtTime = (page: Page) => build(page).locator('time[data-volatile="built"]');
const syncedTime = (page: Page) => build(page).locator('time[data-volatile="synced"]');
const banner = (page: Page) => page.locator('#freshness-banner');

interface Meta { built_at: string; index_synced_at: string | null; index_commit: string }
/** The build's own values (meta.json and status.html come from the same data step; the legacy test checks they agree). */
async function meta(page: Page): Promise<Meta> {
  return (await page.request.get(META)).json();
}
/** Serves status.html with its <time data-volatile="kind"> datetime/text replaced (or the whole synced element). */
async function patchStatus(page: Page, edit: (html: string) => string) {
  await page.route(SUB + STATUS, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: edit(await res.text()) });
  });
}
const setTime = (html: string, kind: 'synced' | 'built', iso: string) =>
  html.replace(new RegExp(`<time datetime="[^"]*" data-volatile="${kind}">[^<]*</time>`), `<time datetime="${iso}" data-volatile="${kind}">${iso}</time>`);
/** Opens `path` with "now" = the page's real built_at + ageMs. */
async function openAged(page: Page, ageMs: number, path = STATUS) {
  const m = await meta(page);
  await page.clock.setFixedTime(new Date(Date.parse(m.built_at) + ageMs));
  await page.goto(SUB + path);
  return m;
}

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('status.html shows the ABSOLUTE ISO build and sync times; no banner', async ({ page }) => {
    const m = await meta(page);
    expect(m.built_at).toMatch(ISO);
    await page.goto(SUB + STATUS);
    await expect(builtTime(page)).toHaveText(m.built_at);
    await expect(builtTime(page)).toHaveAttribute('datetime', m.built_at);
    if (m.index_synced_at) {
      expect(m.index_synced_at).toMatch(ISO);
      await expect(syncedTime(page)).toHaveText(m.index_synced_at);
      await expect(syncedTime(page)).toHaveAttribute('datetime', m.index_synced_at);
    } else {
      await expect(build(page).locator('[data-sync-unknown]')).toHaveText('unknown');
    }
    await expect(page.locator('time[data-volatile]')).toHaveCount(m.index_synced_at ? 2 : 1);
    await expect(banner(page)).toBeHidden();
  });
  test('other pages: the footer links to the status page, no clock, no banner', async ({ page }) => {
    for (const path of ['', 'crates/hal.html', 'crates/hal/1.0.0.html', 'tags.html']) {
      await page.goto(SUB + path);
      const footer = page.locator('footer');
      await expect(footer).toContainText('Data freshness and build information: Site status');
      await expect(footer.getByRole('link', { name: 'Site status', exact: true })).toHaveAttribute('href', /(^|\/)status\.html$/);
      await expect(page.locator('time[data-volatile]')).toHaveCount(0);
      await expect(banner(page)).toHaveCount(0);
    }
  });
});

test('JS: the build times become relative ("2 hours ago"), absolute kept in title; no meta.json request', async ({ page }) => {
  const w = watch(page, SUB);
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  const m = await openAged(page, 2 * H);
  await expect(builtTime(page)).toHaveText('2 hours ago');
  await expect(builtTime(page)).toHaveAttribute('title', m.built_at);
  if (m.index_synced_at) {
    await expect(syncedTime(page)).toHaveText(/^(\d+ (minutes?|hours?|days?) ago|just now)$/);
    await expect(syncedTime(page)).toHaveAttribute('title', m.index_synced_at);
  }
  await expect(banner(page)).toBeHidden();
  expect(requested.filter((u) => u.includes('meta.json'))).toEqual([]);
  w.assertClean();
});

test('JS: exact relative texts from fixed sync/build times; banner reference is built_at, not the sync time', async ({ page }) => {
  const built = '2026-12-05T12:00:00Z';
  await patchStatus(page, (h) => setTime(setTime(h, 'built', built), 'synced', '2026-11-01T00:00:00Z'));
  await page.clock.setFixedTime(new Date(Date.parse(built) + H));
  await page.goto(SUB + STATUS);
  await expect(build(page)).toContainText(/Built\s*1 hour ago\s*Index synced\s*35 days ago/);
  await expect(banner(page)).toBeHidden(); // 35-day-old sync, 1-hour-old build: no banner
});

test('JS: sync time unknown -> "unknown" kept, built time still relative', async ({ page }) => {
  const built = '2026-12-05T12:00:00Z';
  await patchStatus(page, (h) => setTime(h, 'built', built).replace(/<time [^>]*data-volatile="synced">[^<]*<\/time>/, '<span data-sync-unknown>unknown</span>'));
  await page.clock.setFixedTime(new Date(Date.parse(built) + 3 * H));
  await page.goto(SUB + STATUS);
  await expect(build(page)).toContainText(/Built\s*3 hours ago\s*Index synced\s*unknown/);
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
    await openAged(page, age);
    await expect(builtTime(page)).toHaveText(/^\d+ (hours?|days?) ago$/);
    if (level === null) await expect(banner(page)).toBeHidden();
    else {
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toHaveAttribute('data-level', level);
      await expect(banner(page)).toContainText(level === 'amber' ? /last rebuilt \d+ (hours?|days?) ago\. Recent index changes/ : /last rebuilt \d+ days? ago\. Its data is stale/);
    }
    w.assertClean();
  });
}

test('banner only on status.html: an 8-day-old build shows none on the home, crate, release and docs pages', async ({ page }) => {
  for (const path of ['', 'crates/hal.html', 'crates/hal/1.0.0.html', 'docs/']) {
    const w = watch(page, SUB);
    await openAged(page, 8 * D, path);
    await expect(page.locator('footer').getByRole('link', { name: 'Site status', exact: true })).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await expect(page.locator('[data-level="red"], [data-level="amber"]')).toHaveCount(0);
    w.assertClean();
  }
});

test('invalid built datetime in the page: no banner, absolute text kept, clean console', async ({ page }) => {
  const w = watch(page, SUB);
  await patchStatus(page, (h) => h.replace(/<time datetime="[^"]*" data-volatile="built">[^<]*<\/time>/, '<time datetime="2020-01-01" data-volatile="built">2020-01-01</time>'));
  await page.clock.setFixedTime(new Date('2030-01-01T00:00:00Z')); // would be "red" with any real built time
  await page.goto(SUB + STATUS);
  await expect(builtTime(page)).toHaveText('2020-01-01');
  await expect(banner(page)).toBeHidden();
  w.assertClean();
});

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
