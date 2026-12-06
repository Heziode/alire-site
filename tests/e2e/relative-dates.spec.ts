// D-J33: every <time data-relative> shows a relative phrase with JS (absolute UTC kept in the title) and the absolute date
// without. The fixture tombstones have fixed removal dates (tests/fixtures/tombstones.toml), so the exact phrase is asserted
// against a frozen browser clock; no live crate or count is named (D-J14).
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { FIX, watch } from './helpers';

const URL = FIX + 'crates/fixture_removed_crate.html'; // removed_on = 2025-03-14
const DAY = 24 * 3600e3;
const REMOVED = Date.parse('2025-03-14T00:00:00Z');
const time = (page: import('@playwright/test').Page) => page.locator('main time[data-relative]');

for (const [label, offset, phrase] of [
  ['hours', 5 * 3600e3, '5 hours ago'], ['days', 3 * DAY + 12 * 3600e3, '3 days ago'], ['months', 70 * DAY, '2 months ago'], ['years', 400 * DAY, '1 year ago'],
] as const) {
  test(`relative text with a frozen clock (${label}): "${phrase}", title keeps the absolute date`, async ({ page }) => {
    const w = watch(page, FIX);
    await page.clock.setFixedTime(new Date(REMOVED + offset));
    await page.goto(URL);
    await expect(time(page)).toHaveText(phrase);
    await expect(time(page)).toHaveAttribute('datetime', '2025-03-14');
    await expect(time(page)).toHaveAttribute('title', '2025-03-14 (UTC date)');
    w.assertClean();
  });
}

test('relative text of a just-published instant: "just now"', async ({ page }) => {
  await page.clock.setFixedTime(new Date(REMOVED + 20e3));
  await page.goto(URL);
  await expect(time(page)).toHaveText('just now');
});

test('without JS the absolute date stays, with the same title', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto(URL);
  await expect(time(page)).toHaveText('2025-03-14');
  await expect(time(page)).toHaveAttribute('title', '2025-03-14 (UTC date)');
  await ctx.close();
});

test('release-date text that is not a date ("before Sep 2020 (index migration)") is not marked relative', async ({ page }) => {
  await page.goto(FIX);
  expect(await page.locator('time[data-relative]:not([datetime])').count()).toBe(0);
  for (const t of await page.locator('time:not([data-relative])').all()) expect(await t.textContent()).not.toMatch(/\d{4}-\d{2}-\d{2}$/);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: 0 violations on a page with relative dates (${scheme})`, async ({ page }) => {
    await page.addInitScript((s) => localStorage.setItem('alire-theme', s), scheme);
    await page.clock.setFixedTime(new Date(REMOVED + 3 * DAY));
    await page.goto(URL);
    await expect(time(page)).toHaveText('3 days ago');
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(r.violations, JSON.stringify(r.violations.map((v) => v.id))).toEqual([]);
  });
}
