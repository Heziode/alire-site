// Criterion 5: footer "Index synced <time> (<sha>) · built <time>" and the staleness banner (36 h amber, 7 d red),
// computed client-side from the absolute timestamps; no JS => absolute ISO times only.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { SUB, watch } from './helpers';

const H = 3600_000;
const D = 24 * H;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function builtAt(page: Page): Promise<number> {
  const meta = await (await page.request.get(SUB + 'api/v1/meta.json')).json();
  return Date.parse(meta.built_at);
}
/** Opens `path` as if "now" were built_at + ageMs (Date only; timers keep running). */
async function openAged(page: Page, ageMs: number, path = '') {
  await page.clock.setFixedTime(new Date((await builtAt(page)) + ageMs));
  await page.goto(SUB + path);
}
const banner = (page: Page) => page.locator('#freshness-banner');

test.describe('no JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('footer shows absolute ISO times and the short sha; no banner', async ({ page }) => {
    await page.goto(SUB);
    const p = page.locator('footer [data-freshness]');
    await expect(p).toHaveText(/^Index synced \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \([0-9a-f]{7}\) · built \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    await expect(banner(page)).toBeHidden();
  });
});

test('fresh build: relative footer text, absolute time kept in title, no banner', async ({ page }) => {
  const w = watch(page, SUB);
  await openAged(page, 2 * H);
  const p = page.locator('footer [data-freshness]');
  await expect(p).toContainText(/^Index synced .* ago \([0-9a-f]{7}\) · built 2 h ago$/);
  await expect(p.locator('time').last()).toHaveAttribute('title', /^\d{4}-\d\d-\d\dT/);
  await expect(banner(page)).toBeHidden();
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

test('the banner follows the data-built-at attribute (rewritten before load)', async ({ page }) => {
  await page.route(SUB + 'index.html', async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).replace(/data-built-at="[^"]*"/, 'data-built-at="2020-01-01T00:00:00Z"');
    await route.fulfill({ response: res, body });
  });
  await page.goto(SUB + 'index.html');
  await expect(banner(page)).toHaveAttribute('data-level', 'red');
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
