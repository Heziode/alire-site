// Visual proof for reviewers. Writes tests/artifacts/*.png (gitignored); asserts only that pages rendered.
import { test, expect } from '@playwright/test';
import { SUB, hydrated } from './helpers';

test.use({ viewport: { width: 1280, height: 900 } });
const out = (n: string) => ({ path: `tests/artifacts/${n}.png`, fullPage: false });

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('alire-theme', t), theme);
    });
    test(`home-${theme}`, async ({ page }) => {
      await page.goto(SUB, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await page.screenshot(out(`home-${theme}`));
    });
    test(`hal-${theme}`, async ({ page }) => {
      await page.goto(SUB + 'crates/hal.html', { waitUntil: 'networkidle' });
      await page.screenshot(out(`hal-${theme}`));
    });
  });
}

test('crates-search-spark-embedded-light', async ({ page }) => {
  await page.goto(SUB + 'crates.html?q=%23spark%20%23embedded', { waitUntil: 'networkidle' });
  await hydrated(page);
  await page.screenshot(out('crates-search-spark-embedded-light'));
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('home-reduced-motion', async ({ page }) => {
    await page.goto(SUB, { waitUntil: 'networkidle' });
    await page.screenshot(out('home-reduced-motion'));
  });
});
