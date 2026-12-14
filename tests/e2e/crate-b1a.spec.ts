// Crate pages, lot B1a (CDC v2 §4): the summary of dependencies and dependents on the README page (C29), the key facts before the README
// on a phone (C6, order 2), the README header that sticks while it scrolls (C19, C20), the release link of the version (C8), and the
// theme note that a browser without JavaScript reads in place of the three-way control. Live index crates of the subpath build (hal).
import { test, expect } from './base';
import { SUB, watch } from './helpers';

const countIn = (text: string) => Number(/\((\d+)\)/.exec(text)?.[1] ?? NaN);

test('C29: the README page lists the first five dependencies and dependents, with an "All N" link to each complete list', async ({ page }) => {
  const w = watch(page, SUB);
  await page.goto(SUB + 'crates/hal.html');
  const deps = page.locator('[data-relations-deps]');
  const n = countIn(await deps.locator('h3').innerText());
  expect(Number.isNaN(n)).toBe(false);
  await expect(deps.locator('ul li')).toHaveCount(Math.min(5, n));
  if (n > 0) await expect(deps.getByRole('link', { name: `All ${n} →` })).toHaveAttribute('href', /\/crates\/hal\/dependencies\.html$/);
  const rdeps = page.locator('[data-relations-rdeps]');
  const m = countIn(await rdeps.locator('h3').innerText());
  expect(Number.isNaN(m)).toBe(false);
  await expect(rdeps.locator('ul li')).toHaveCount(Math.min(5, m));
  if (m > 0) await expect(rdeps.getByRole('link', { name: `All ${m} →` })).toHaveAttribute('href', /\/crates\/hal\/dependents\.html$/);
  w.assertClean();
});

test('C8: the version in the header links to its release page', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  await expect(page.locator('[data-meta-version]')).toHaveAttribute('href', /\/crates\/hal\/[^/]+\.html$/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('C6: the key facts come before the README (install, facts, then the README)', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    const facts = await page.locator('[data-facts]').boundingBox();
    const readme = await page.locator('section[aria-labelledby="readme"]').boundingBox();
    expect(facts, 'facts box').not.toBeNull();
    expect(readme, 'README box').not.toBeNull();
    expect(facts!.y).toBeLessThan(readme!.y);
  });
});

test('C19/C20: the README header (copy and Sections) sticks while the README scrolls', async ({ page }) => {
  await page.goto(SUB + 'crates/hal.html');
  await expect(page.locator('[data-sticky-head]')).toHaveCSS('position', 'sticky');
});

test.describe('theme control without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('the header says the theme follows the system; the three-way control stays hidden', async ({ page }) => {
    await page.goto(SUB + 'crates/hal.html');
    await expect(page.locator('[data-theme-note]')).toBeVisible();
    await expect(page.locator('[data-theme-group]')).toBeHidden();
  });
});
