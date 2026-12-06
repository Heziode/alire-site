// Criterion 5 + doc 11:235 + D15: the footer HTML carries the ABSOLUTE sync and build times
// ("Index synced <ISO> (<sha>) · built <ISO>", each in <time datetime data-volatile>); that is what a no-JS reader sees.
// assets/site.js rewrites both to relative text (absolute kept in title) and shows the staleness banner (36 h amber,
// 7 d red) measured from the built time in the page (doc 11:347). No fetch is involved.
import { type Page } from '@playwright/test';
import { test, expect } from './base';
import AxeBuilder from '@axe-core/playwright';
import { SUB, watch } from './helpers';

const H = 3600_000;
const D = 24 * H;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const META = SUB + 'api/v1/meta.json';
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

const footer = (page: Page) => page.locator('footer [data-freshness]');
const banner = (page: Page) => page.locator('#freshness-banner');

interface Meta { built_at: string; index_synced_at: string | null; index_commit: string }
/** The build's own values (meta.json and the footer come from the same data step; the legacy test checks they agree). */
async function meta(page: Page): Promise<Meta> {
  return (await page.request.get(META)).json();
}
/** Serves `path` with its footer <time data-volatile="kind"> datetime/text replaced (or the whole synced element). */
async function patchFooter(page: Page, path: string, edit: (html: string) => string) {
  await page.route(SUB + path, async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, body: edit(await res.text()) });
  });
}
const setTime = (html: string, kind: 'synced' | 'built', iso: string) =>
  html.replace(new RegExp(`<time datetime="[^"]*" data-volatile="${kind}">[^<]*</time>`), `<time datetime="${iso}" data-volatile="${kind}">${iso}</time>`);
/** Opens `path` with "now" = the page's real built_at + ageMs. */
async function openAged(page: Page, ageMs: number, path = '') {
  const m = await meta(page);
  await page.clock.setFixedTime(new Date(Date.parse(m.built_at) + ageMs));
  await page.goto(SUB + path);
  return m;
}

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('footer shows the ABSOLUTE ISO sync and build times and the short sha; no banner', async ({ page }) => {
    const m = await meta(page);
    expect(m.built_at).toMatch(ISO);
    await page.goto(SUB + 'crates/hal.html');
    const sha = m.index_commit.slice(0, 7);
    if (m.index_synced_at) {
      expect(m.index_synced_at).toMatch(ISO);
      await expect(footer(page)).toHaveText(`Index synced ${m.index_synced_at} (${sha}) · built ${m.built_at}`);
      await expect(footer(page).locator('time[data-volatile="synced"]')).toHaveAttribute('datetime', m.index_synced_at);
    } else {
      await expect(footer(page)).toHaveText(`Index sync time unknown (${sha}) · built ${m.built_at}`);
    }
    await expect(footer(page).locator('time[data-volatile="built"]')).toHaveAttribute('datetime', m.built_at);
    await expect(footer(page).locator('time')).toHaveCount(m.index_synced_at ? 2 : 1);
    await expect(banner(page)).toBeHidden();
  });
});

test('JS: footer becomes relative ("built 2 h ago"), absolute kept in title; no meta.json request', async ({ page }) => {
  const w = watch(page, SUB);
  const requested: string[] = [];
  page.on('request', (r) => requested.push(r.url()));
  const m = await openAged(page, 2 * H, 'crates/hal.html');
  const sha = m.index_commit.slice(0, 7);
  await expect(footer(page)).toHaveText(m.index_synced_at
    ? new RegExp(`^Index synced (\\d+ (min|h|d) ago|just now) \\(${sha}\\) · built 2 h ago$`)
    : new RegExp(`^Index sync time unknown \\(${sha}\\) · built 2 h ago$`));
  await expect(footer(page).locator('time[data-volatile="built"]')).toHaveAttribute('title', m.built_at);
  if (m.index_synced_at) await expect(footer(page).locator('time[data-volatile="synced"]')).toHaveAttribute('title', m.index_synced_at);
  await expect(banner(page)).toBeHidden();
  expect(requested.filter((u) => u.includes('meta.json'))).toEqual([]);
  w.assertClean();
});

test('JS: exact relative texts from fixed sync/build times; banner reference is built_at, not the sync time', async ({ page }) => {
  const built = '2026-12-05T12:00:00Z';
  await patchFooter(page, '', (h) => setTime(setTime(h, 'built', built), 'synced', '2026-11-01T00:00:00Z'));
  await page.clock.setFixedTime(new Date(Date.parse(built) + H));
  await page.goto(SUB);
  await expect(footer(page)).toHaveText(/^Index synced 35 d ago \([0-9a-f]{7}\) · built 1 h ago$/);
  await expect(banner(page)).toBeHidden(); // 35-day-old sync, 1-hour-old build: no banner
});

test('JS: sync time unknown -> text kept, built time still relative', async ({ page }) => {
  const built = '2026-12-05T12:00:00Z';
  await patchFooter(page, '', (h) => setTime(h, 'built', built).replace(/Index synced <time [^>]*data-volatile="synced">[^<]*<\/time>/, 'Index sync time unknown'));
  await page.clock.setFixedTime(new Date(Date.parse(built) + 3 * H));
  await page.goto(SUB);
  await expect(footer(page)).toHaveText(/^Index sync time unknown \([0-9a-f]{7}\) · built 3 h ago$/);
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
    await expect(footer(page)).toContainText(/ · built \d+ (h|d) ago$/);
    if (level === null) await expect(banner(page)).toBeHidden();
    else {
      await expect(banner(page)).toBeVisible();
      await expect(banner(page)).toHaveAttribute('data-level', level);
      await expect(banner(page)).toContainText(level === 'amber' ? /last rebuilt \d+ (h|d) ago\. Recent index changes/ : /last rebuilt \d+ d ago\. Its data is stale/);
    }
    w.assertClean();
  });
}

test('invalid built datetime in the page: no banner, absolute text kept, clean console', async ({ page }) => {
  const w = watch(page, SUB);
  await patchFooter(page, '', (h) => h.replace(/<time datetime="[^"]*" data-volatile="built">[^<]*<\/time>/, '<time datetime="2020-01-01" data-volatile="built">2020-01-01</time>'));
  await page.clock.setFixedTime(new Date('2030-01-01T00:00:00Z')); // would be "red" with any real built time
  await page.goto(SUB);
  await expect(footer(page).locator('time[data-volatile="built"]')).toHaveText('2020-01-01');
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
